import { createServer, type Server } from "node:http";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "./app";
import { Auth } from "./auth";
import { replaceFile } from "./files";
import { BACKUP_DAYS, DAY, RESTORE_DAYS, Store } from "./store";

const PASSWORD = "correct horse battery";
const CLOUDFLARE = "172.70.1.1";
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

let dir: string;
let clock: number;
let server: Server;
let store: Store;
let base: string;
let cookie: string;

const now = () => clock;

async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  const response = await fetch(base + path, {
    method,
    headers: { ...(cookie && { Cookie: cookie }), ...headers },
    body: body === undefined ? undefined : Buffer.isBuffer(body) ? new Uint8Array(body) : JSON.stringify(body),
  });
  const text = await response.text();
  return { status: response.status, headers: response.headers, body: text && response.headers.get("content-type")?.includes("json") ? JSON.parse(text) : text };
}

async function logIn(password = PASSWORD, address = "203.0.113.1") {
  const response = await call("POST", "/api/admin/login", { password }, { "CF-Connecting-IP": address, "X-Forwarded-For": CLOUDFLARE });
  if (response.status === 200) cookie = response.headers.get("set-cookie")!.split(";")[0];
  return response;
}

async function publish(title: string) {
  const { body } = await call("POST", "/api/admin/photos", PNG);
  const created = await call("POST", "/api/admin/projects", { title, summary: "What it does.", tags: ["Web"], photo: body.photo, status: "published" });
  return created.body.projects[0];
}

const publicTitles = async () => (await call("GET", "/api/projects")).body.map((project: { title: string }) => project.title);

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "projects-"));
  clock = Date.now();
  cookie = "";
  const auth = new Auth(dir, now);
  await auth.setPassword(PASSWORD);
  store = new Store(dir, now);
  server = createServer(createApp({ store, auth }));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  rmSync(dir, { recursive: true });
});

describe("Logging in", () => {
  it("refuses every admin call without a session", async () => {
    const id = "00000000-0000-4000-8000-000000000000";
    for (const [method, path] of [["GET", "projects"], ["POST", "projects"], ["PUT", "order"], ["POST", "photos"], ["PATCH", `projects/${id}`], ["DELETE", `projects/${id}`], ["POST", `projects/${id}/restore`]]) {
      expect((await call(method, `/api/admin/${path}`, method === "GET" ? undefined : {})).status, `${method} ${path}`).toBe(401);
    }
  });

  it("opens a session in a cookie scripts can't read", async () => {
    const response = await logIn();
    expect(response.headers.get("set-cookie")).toMatch(/^__Host-svaion-admin=[\w-]{43}; Path=\/; Max-Age=604800; HttpOnly; Secure; SameSite=Strict$/);
    expect((await call("GET", "/api/admin/session")).body).toEqual({ loggedIn: true });
  });

  it("stores neither the password nor the session token", async () => {
    await logIn();
    const stored = readFileSync(join(dir, "auth.json"), "utf8");
    expect(stored).not.toContain(PASSWORD);
    expect(stored).not.toContain(cookie.split("=")[1]);
  });

  it("blocks an address after five wrong passwords, even sent at once, then lets it try again", async () => {
    const statuses = (await Promise.all(Array.from({ length: 8 }, () => logIn("wrong password")))).map((r) => r.status).sort();
    expect(statuses).toEqual([401, 401, 401, 401, 401, 429, 429, 429]);
    expect((await logIn()).status).toBe(429);
    expect((await logIn(PASSWORD, "203.0.113.2")).status).toBe(200);
    clock += 16 * 60_000;
    expect((await logIn()).status).toBe(200);
  });

  it("can't be dodged with faked addresses by someone who goes around Cloudflare", async () => {
    const guess = (n: number, forwarded: string) =>
      call("POST", "/api/admin/login", { password: "wrong password" }, { "CF-Connecting-IP": `203.0.113.${n}`, "X-Forwarded-For": forwarded });
    for (let n = 1; n <= 5; n++) expect((await guess(n, `203.0.113.${n}, 198.51.100.7`)).status).toBe(401);
    expect((await guess(6, `${CLOUDFLARE}, 198.51.100.7`)).status).toBe(429);
    expect((await logIn()).status).toBe(200);
  });

  it("counts one IPv6 network as one address, and doesn't keep the team out because of it", async () => {
    for (let n = 1; n <= 5; n++) expect((await logIn("wrong password", `2001:db8:1:${n}::1`)).status).toBe(401);
    expect((await logIn(PASSWORD, "2001:0DB8:1::9")).status).toBe(429);
    expect((await logIn(PASSWORD, "2001:db8:2::1")).status).toBe(200);
  });

  it("ends sessions on logout, after seven days, and when the password changes", async () => {
    const loggedIn = async () => (await call("GET", "/api/admin/session")).body.loggedIn;
    await logIn();
    await call("POST", "/api/admin/logout");
    expect(await loggedIn()).toBe(false);
    await logIn();
    clock += 7 * DAY + 1;
    expect(await loggedIn()).toBe(false);
    await logIn();
    expect(await loggedIn()).toBe(true);
    await new Auth(dir).setPassword("a different password");
    expect(await loggedIn()).toBe(false);
    expect((await logIn()).status).toBe(401);
  });

  it("refuses short passwords, and logins before one is set", async () => {
    await expect(new Auth(dir).setPassword("short")).rejects.toThrow("at least 12");
    rmSync(join(dir, "auth.json"));
    expect((await logIn()).status).toBe(503);
  });

  it("refuses changes sent from another site", async () => {
    await logIn();
    expect((await call("POST", "/api/admin/projects", { title: "Planted" }, { "Sec-Fetch-Site": "cross-site" })).status).toBe(403);
  });
});

describe("Managing projects", () => {
  beforeEach(async () => void (await logIn()));

  it("shows a published project to visitors at once, without its edit history", async () => {
    const project = await publish("Ordering system");
    const [shown] = (await call("GET", "/api/projects")).body;
    expect(shown).toEqual({ id: project.id, title: "Ordering system", summary: "What it does.", tags: ["Web"], link: "", photo: project.photo });
  });

  it("keeps drafts from visitors, and won't publish an unfinished one", async () => {
    const { body } = await call("POST", "/api/admin/projects", { title: "Idea" });
    expect(await publicTitles()).toEqual([]);
    const refused = await call("PATCH", `/api/admin/projects/${body.projects[0].id}`, { status: "published" });
    expect([refused.status, refused.body.error]).toEqual([400, "Add a description before publishing."]);
  });

  it("changes only the fields it is sent", async () => {
    const project = await publish("Portal");
    await call("PATCH", `/api/admin/projects/${project.id}`, { status: "draft" });
    const [after] = (await call("GET", "/api/admin/projects")).body.projects;
    expect(after).toMatchObject({ title: "Portal", summary: "What it does.", status: "draft" });
  });

  it("won't overwrite a colleague's edit unseen", async () => {
    const project = await publish("Portal");
    const edit = (title: string) => call("PATCH", `/api/admin/projects/${project.id}`, { title, basedOn: project.updatedAt });
    expect((await edit("Portal one")).status).toBe(200);
    expect((await edit("Portal two")).status).toBe(409);
    expect(await publicTitles()).toEqual(["Portal one"]);
  });

  it("keeps the order it is given, and projects the sender didn't know about", async () => {
    const [a, b, c] = [await publish("A"), await publish("B"), await publish("C")];
    await call("PUT", "/api/admin/order", { ids: [b.id, a.id] });
    expect(await publicTitles()).toEqual(["B", "A", "C"]);
    expect(c.title).toBe("C");
  });

  it("restores a deleted project as a draft within 30 days, and not after", async () => {
    const project = await publish("Portal");
    const { body } = await call("DELETE", `/api/admin/projects/${project.id}`);
    expect([body.projects.length, body.deleted.length, await publicTitles()]).toEqual([0, 1, []]);
    clock += (RESTORE_DAYS - 1) * DAY;
    store.maintain();
    await logIn();
    const restored = await call("POST", `/api/admin/projects/${project.id}/restore`);
    expect(restored.body.projects[0]).toMatchObject({ title: "Portal", status: "draft" });
    await call("DELETE", `/api/admin/projects/${project.id}`);
    clock += (RESTORE_DAYS + 1) * DAY;
    store.maintain();
    expect(store.deleted()).toEqual([]);
    expect(readdirSync(join(dir, "photos"))).toEqual([]);
  });

  it("survives a restart", async () => {
    await publish("Portal");
    expect(new Store(dir).published().map((project) => project.title)).toEqual(["Portal"]);
  });

  it("answers 304 when nothing changed", async () => {
    const { headers } = await call("GET", "/api/projects");
    expect((await call("GET", "/api/projects", undefined, { "If-None-Match": `W/${headers.get("etag")}` })).status).toBe(304);
    await publish("Portal");
    expect((await call("GET", "/api/projects", undefined, { "If-None-Match": headers.get("etag")! })).status).toBe(200);
  });

  it("reports malformed requests without breaking", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await call("POST", "/api/admin/projects", Buffer.from("{nope"))).status).toBe(400);
    expect((await call("PUT", "/api/admin/order", { ids: "all" })).status).toBe(400);
    expect((await call("GET", "/api/projects")).status).toBe(200);
    expect(console.error).not.toHaveBeenCalled();
  });
});

describe("Photos", () => {
  beforeEach(async () => void (await logIn()));

  it("serves an uploaded photo as the image it really is", async () => {
    const { body } = await call("POST", "/api/admin/photos", PNG, { "Content-Type": "text/html" });
    const response = await fetch(base + body.photo);
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(Buffer.from(await response.arrayBuffer()).equals(PNG)).toBe(true);
  });

  it("refuses files that aren't photos, or are too large", async () => {
    expect((await call("POST", "/api/admin/photos", Buffer.from("<svg onload=alert(1)>"))).status).toBe(400);
    const large = await call("POST", "/api/admin/photos", Buffer.concat([PNG, Buffer.alloc(5_000_001)])).catch(() => ({ status: 413 }));
    expect(large.status).toBe(413);
    expect(readdirSync(join(dir, "photos"))).toEqual([]);
  });

  it("never serves anything but photos", async () => {
    for (const path of ["/photos/auth.json", "/photos/..%2Fauth.json", "/photos/../auth.json"]) expect((await call("GET", path)).status).toBe(404);
  });

  it("clears photos nobody used, after a day", async () => {
    const { body } = await call("POST", "/api/admin/photos", PNG);
    const file = join(dir, "photos", basename(body.photo));
    store.maintain();
    expect(existsSync(file)).toBe(true);
    utimesSync(file, new Date(clock - 2 * DAY), new Date(clock - 2 * DAY));
    store.maintain();
    expect(existsSync(file)).toBe(false);
  });

  it("logs a photo the disk can't read, and keeps serving", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const name = "00000000-0000-4000-8000-000000000000.png";
    mkdirSync(join(dir, "photos", name));
    await expect(fetch(`${base}/photos/${name}`).then((response) => response.arrayBuffer())).rejects.toThrow();
    expect(logged).toHaveBeenCalledWith(expect.objectContaining({ code: "EISDIR" }));
    logged.mockRestore();
    expect((await fetch(`${base}/api/health`)).status).toBe(200);
  });
});

describe("Backups", () => {
  it("backs up what the service holds, even if the file on disk was damaged since", () => {
    store.create({ title: "Portal", status: "draft" });
    writeFileSync(join(dir, "projects.json"), "[{");
    store.maintain();
    const [day] = readdirSync(join(dir, "backups"));
    expect(JSON.parse(readFileSync(join(dir, "backups", day, "projects.json"), "utf8"))).toMatchObject([{ title: "Portal" }]);
  });

  it("keeps the last 14 days, each complete with its photos", async () => {
    await logIn();
    const project = await publish("Portal");
    for (let day = 0; day < BACKUP_DAYS + 3; day++) {
      store.maintain();
      store.maintain();
      clock += DAY;
    }
    const days = readdirSync(join(dir, "backups")).sort();
    expect(days.length).toBe(BACKUP_DAYS);
    const latest = join(dir, "backups", days.at(-1)!);
    expect(JSON.parse(readFileSync(join(latest, "projects.json"), "utf8"))[0].title).toBe("Portal");
    expect(existsSync(join(latest, "photos", basename(project.photo)))).toBe(true);
  });
});

describe("Replacing a file", () => {
  it.skipIf(!existsSync("/dev/full"))("keeps the old version when the disk is full", () => {
    const file = join(dir, "kept.json");
    replaceFile(file, "old");
    symlinkSync("/dev/full", `${file}.next`); // every write to it fails as if the disk were full
    expect(() => replaceFile(file, "new")).toThrow(/ENOSPC/);
    expect(readFileSync(file, "utf8")).toBe("old");
    expect(readdirSync(dir)).not.toContain("kept.json.next");
  });
});
