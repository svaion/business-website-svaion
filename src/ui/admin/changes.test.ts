import { beforeEach, describe, expect, it, vi } from "vitest";
import { admin, type Project } from "@/application/admin/admin";
import type { Listing } from "./api";
import { Changes, type Note } from "./changes";

const project = (id: string, over: Partial<Project> = {}): Project => ({ id, title: id, summary: "", tags: [], link: "", photo: "", status: "draft", updatedAt: "2026-01-01", ...over });
const listing = (...projects: Project[]): Listing => ({ projects, deleted: [] });
const [a, b, c] = [project("A"), project("B"), project("C")];

/** Requests the page has sent and the server hasn't answered yet, oldest first. */
let waiting: { readonly route: string; readonly body: Record<string, unknown>; readonly settle: (response: Response | Error) => void }[];
let screen: { order: string; note: Note | undefined; loggedOut: boolean };
let changes: Changes;

beforeEach(() => {
  waiting = [];
  vi.stubGlobal("fetch", (path: string, { method, body }: { method: string; body?: string }) => new Promise((resolve, reject) => {
    waiting.push({
      route: `${method} ${path.replace("/api/admin/", "")}`,
      body: JSON.parse(body ?? "{}"),
      settle: (response) => (response instanceof Error ? reject(response) : resolve(response)),
    });
  }));
  screen = { order: "ABC", note: undefined, loggedOut: false };
  changes = new Changes(listing(a, b, c), {
    list: ({ projects }) => { screen.order = projects.map((p) => p.title + (p.status === "published" ? "*" : "")).join(""); screen.loggedOut = false; },
    note: (note) => { screen.note = note; },
    loggedOut: () => { screen.loggedOut = true; },
  });
});

const settled = () => new Promise((resolve) => setTimeout(resolve));
async function answer(route: string, response: Listing | number | "unreachable") {
  await settled();
  const request = waiting.shift();
  expect(request?.route).toBe(route);
  request?.settle(response === "unreachable" ? new TypeError("offline") : typeof response === "number" ? Response.json({ error: "" }, { status: response }) : Response.json(response));
  await settled();
  return request?.body;
}
const unreachable = { text: admin.errors.unreachable, failed: true };

describe("Changes in the admin list", () => {
  it("sends every click, one at a time, and shows the newest answer", async () => {
    changes.toggle(a);
    changes.toggle(b);
    await settled();
    expect(waiting).toHaveLength(1);
    const live = project("A", { status: "published" });
    await answer("PATCH projects/A", listing(live, b, c));
    await answer("PATCH projects/B", listing(live, project("B", { status: "published" }), c));
    expect(screen).toMatchObject({ order: "A*B*C", note: { text: admin.notes.live("B") } });
  });

  it("keeps a second quick move on screen when the first one is answered", async () => {
    changes.move([a, c, b]);
    changes.move([c, a, b]);
    await answer("PUT order", listing(a, c, b));
    expect(screen.order).toBe("CAB");
    await answer("PUT order", listing(c, a, b));
    expect(screen.order).toBe("CAB");
  });

  it("goes back to the saved order when a move fails and the server can't be reached", async () => {
    changes.move([b, a, c]);
    expect(screen.order).toBe("BAC");
    await answer("PUT order", "unreachable");
    await answer("GET projects", "unreachable");
    expect(screen).toMatchObject({ order: "ABC", note: unreachable });
  });

  it("keeps a move made while the list reloads after a failure", async () => {
    changes.toggle(a);
    await answer("PATCH projects/A", "unreachable");
    changes.move([b, a, c]);
    await answer("GET projects", "unreachable");
    expect(screen.order).toBe("BAC");
  });

  it("keeps a failure on screen when a change clicked before it showed succeeds", async () => {
    changes.toggle(a);
    changes.move([b, a, c]);
    await answer("PATCH projects/A", "unreachable");
    await answer("PUT order", listing(b, a, c));
    expect(screen).toMatchObject({ order: "BAC", note: unreachable });
  });

  it("says so when a retry works, even one clicked before the failed change has reloaded the list", async () => {
    changes.toggle(a);
    await answer("PATCH projects/A", "unreachable");
    changes.toggle(a);
    await answer("GET projects", listing(a, b, c));
    await answer("PATCH projects/A", listing(project("A", { status: "published" }), b, c));
    expect(screen).toMatchObject({ order: "A*BC", note: { text: admin.notes.live("A") } });
  });

  it("switches a project from the version on screen, not a colleague's that arrived since", async () => {
    changes.move([a, c, b]);
    changes.toggle(b);
    await answer("PUT order", listing(a, c, project("B", { updatedAt: "2026-01-02" })));
    expect(await answer("PATCH projects/B", 409)).toMatchObject({ basedOn: "2026-01-01" });
    expect(screen.note).toEqual({ text: admin.notes.changed, failed: true });
  });

  it("switches a project again from this page's own last switch", async () => {
    changes.toggle(b);
    changes.toggle(b);
    await answer("PATCH projects/B", listing(a, project("B", { status: "published", updatedAt: "2026-01-02" }), c));
    expect(await answer("PATCH projects/B", listing(a, b, c))).toMatchObject({ basedOn: "2026-01-02" });
  });

  it("shows the login form when the reload after a failure finds the login expired", async () => {
    changes.toggle(a);
    await answer("PATCH projects/A", "unreachable");
    await answer("GET projects", 401);
    expect(screen.loggedOut).toBe(true);
  });

  it("stays on the login form when an answer arrives after logging out", async () => {
    changes.toggle(a);
    await settled();
    changes.leave();
    await answer("PATCH projects/A", listing(a, b, c));
    expect(screen.loggedOut).toBe(true);
  });

  it("sends nothing more after logging out", async () => {
    changes.toggle(a);
    changes.toggle(b);
    await settled();
    changes.leave();
    await answer("PATCH projects/A", listing(a, b, c));
    expect(waiting).toHaveLength(0);
  });
});
