// The projects service: stores what the team publishes from /admin/ and serves it to /projects/ (docs/adr/0004).
// Plain Node.js with no packages. DATA_DIR holds everything it keeps.
import { createServer } from "node:http";
import { createApp } from "./app.ts";
import { Auth } from "./auth.ts";
import { Store } from "./store.ts";

const dir = process.env.DATA_DIR ?? ".projects-data";
const host = process.env.HOST ?? "127.0.0.1";
const port = Number(process.env.PORT ?? 8081);

const store = new Store(dir);
const maintain = () => {
  try {
    store.maintain();
  } catch (error) {
    console.error("projects: upkeep failed", error);
  }
};
maintain();
setInterval(maintain, 60 * 60_000).unref();

// Includes the time a photo takes to upload on a slow connection.
const server = createServer({ requestTimeout: 5 * 60_000 }, createApp({ store, auth: new Auth(dir) }));
server.listen(port, host, () => console.log(`projects: http://${host}:${port}, data in ${dir}`));
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    server.close(() => process.exit());
    server.closeIdleConnections();
  });
}
