// A small Jira Cloud for the tests: one query with two issues, and the workflow of the first one (F0.24-65).
import http from "node:http";

export const EMAIL = "ada@example.test", TOKEN = "private-7781", STATUS = { 1: ["To Do", "new"], 2: ["In Review", "indeterminate"], 3: ["Done", "done"], 4: ["Won't do", "done"] };
const named = (id) => ({ id, name: STATUS[id][0], statusCategory: { key: STATUS[id][1] } });
export async function fakeJira() {
  const jira = { status: "2", steps: ["1", "3", "4"], tick: 0, writes: [], searches: 0 };
  const issue = (id) => ({ id, key: `OPS-${id}`, fields: { summary: id === "1" ? "Robot stops" : "Order belts", status: named(id === "1" ? jira.status : "1"), issuetype: { name: "Bug" }, duedate: jira.bare ? null : "2027-01-08", created: "2027-01-01T08:00:00.000+0000", updated: `2027-01-01T09:00:0${jira.tick}.000+0000` } });
  const server = http.createServer(async (req, res) => {
    const { pathname } = new URL(req.url, "http://jira"), say = (status, data) => res.writeHead(status, { "Content-Type": "application/json" }).end(data && JSON.stringify(data));
    let text = "";
    for await (const part of req) text += part;
    if (pathname === "/rest/api/3/serverInfo") return say(200, { baseUrl: jira.site });
    if (req.headers.authorization !== `Basic ${btoa(`${EMAIL}:${TOKEN}`)}`) return say(401, {});
    if (jira.slow) await new Promise((done) => setTimeout(done, jira.slow));
    if (req.method !== "GET") {
      // As Jira does with the request of a browser.
      if (/Mozilla/.test(req.headers["user-agent"]) || req.headers["x-atlassian-token"] !== "no-check") return say(403, "XSRF check failed");
      jira.writes.push([req.method, pathname, JSON.parse(text)]);
      if (jira.refuse) return say(400, { errorMessages: [], errors: { resolution: "Resolution is required." } });
      jira.status = JSON.parse(text).transition.id.slice(1);
      jira.tick++;
      if (jira.silent) jira.gone = 500;
      return say(204);
    }
    if (pathname === "/rest/api/3/myself") return say(200, { accountId: "1" });
    if (pathname === "/rest/api/3/search/jql") { jira.searches++; return say(200, { issues: ["1", "2"].map(issue), isLast: true }); }
    const [, id, more] = /^\/rest\/api\/3\/issue\/(\d+)(\/transitions)?$/.exec(pathname) || [];
    if (id && jira.gone) return say(jira.gone, {});
    return id ? say(200, more ? { transitions: [...jira.steps.map((to) => ({ id: `3${to}`, name: `Go to ${STATUS[to][0]}`, to: named(to) })), ...(jira.reject ? [{ id: "93", name: "Reject", to: named("3") }] : [])] } : issue(id)) : say(404, {});
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  const close = () => new Promise((done) => { server.closeAllConnections(); server.close(done); });
  return Object.assign(jira, { close, site: `http://127.0.0.1:${server.address().port}` });
}
