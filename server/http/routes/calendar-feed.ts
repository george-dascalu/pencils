import { Problem } from "../../problem.js";
import type { RequestContext } from "../contracts.js";

// A project's calendar feed (server/calendar-feed.js): /api/calendar/<token>.ics takes the link's token
// instead of a session; /api/projects/:project/calendar-feed shows, makes and cancels the link.
export async function calendarFeedRoutes(ctx: RequestContext): Promise<unknown> {
  const { calendarFeeds, req, method, resource, project, parts, user, json, bytes, mutate } = ctx;
  if (resource === "calendar") {
    if (method !== "GET") throw new Problem(404, "Not found.");
    return bytes(await calendarFeeds.feed(parts.slice(2).join("/"), req.socket.remoteAddress), "text/calendar; charset=utf-8", { "X-Robots-Tag": "noindex" });
  }
  if (method === "GET") return json(200, await calendarFeeds.status(project));
  if (method === "POST") return json(200, await mutate(() => calendarFeeds.create(user, project)));
  if (method === "DELETE") return json(200, await mutate(() => calendarFeeds.cancel(project)));
  throw new Problem(405, "The server does not accept this method.");
}
