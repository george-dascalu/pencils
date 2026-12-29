import http from "node:http";

// A proxy in front of the server, so the test can take the origin away during the offline
// phase. (WebKit's setOffline(true) rejects even service-worker responses:
// microsoft/playwright#42775.) `rule` changes single answers, a service worker's requests too, which
// page.route does not see: given a method and a path it returns "refuse", "hang", "slow" (the server's
// answer, later than the worker waits for a start), a status, or an object for a JSON answer. `asked`
// lists the requests, `dropped` those that the browser ended while they hung.
export async function startGateway(base) {
  const upstreamPort = Number(new URL(base).port);
  const gateway = http.createServer((req, res) => {
    handle.asked.push(`${req.method} ${req.url}`);
    const rule = handle.rule?.(req.method, req.url);
    if (rule === "hang") return void res.on("close", () => handle.dropped.push(`${req.method} ${req.url}`));
    if (rule === "refuse") return req.socket.destroy();
    if (rule === "slow") return void setTimeout(forward, 3500);
    if (rule) {
      const status = typeof rule === "number" ? rule : 200;
      res.writeHead(status, { "Content-Type": "application/json" });
      return res.end(JSON.stringify(status === 200 ? rule : { error: `Test ${status}` }));
    }
    forward();
    function forward() {
      const upstream = http.request({ host: "127.0.0.1", port: upstreamPort, method: req.method, path: req.url, headers: req.headers }, (answer) => {
        res.writeHead(answer.statusCode, answer.rawHeaders);
        answer.on("error", () => res.destroy());
        answer.pipe(res);
      });
      upstream.on("error", () => res.destroy());
      res.on("close", () => upstream.destroy());
      req.pipe(upstream);
    }
  });
  const listen = (port) => new Promise((resolve) => gateway.listen(port, "127.0.0.1", resolve));
  await listen(0);
  const { port } = gateway.address();
  const handle = {
    base: `http://127.0.0.1:${port}`,
    rule: null,
    asked: [],
    dropped: [],
    async stop() {
      const closed = gateway.listening && new Promise((resolve) => gateway.close(resolve));
      gateway.closeAllConnections();
      await closed;
    },
    restart: () => listen(port),
  };
  return handle;
}
