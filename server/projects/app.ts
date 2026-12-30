import { createHash } from "node:crypto";
import type { IncomingMessage, RequestListener, ServerResponse } from "node:http";
import { pipeline } from "node:stream";
import { PHOTO_PATH } from "../../src/contexts/portfolio/model.ts";
import { DomainError } from "../../src/contexts/shared/invariant.ts";
import { visitorAddress } from "./address.ts";
import { SESSION_DAYS, type Auth } from "./auth.ts";
import { StoreError, type Store } from "./store.ts";

const COOKIE = "__Host-svaion-admin";
const MAX_JSON = 20_000;
const MAX_PHOTO = 5_000_000;
const PHOTO_TYPES: Record<string, string> = { webp: "image/webp", jpg: "image/jpeg", png: "image/png" };

const SECURITY = {
  "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Strict-Transport-Security": "max-age=31536000",
};

function send(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void {
  res.writeHead(status, { ...SECURITY, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers });
  res.end(JSON.stringify(body));
}

async function readBody(req: IncomingMessage, limit: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new StoreError(413, "That's too large to save.");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  const text = (await readBody(req, MAX_JSON)).toString("utf8");
  try {
    const value: unknown = JSON.parse(text);
    if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
  } catch {
    // Reported below, like any other body that isn't an object.
  }
  throw new StoreError(400, "The request wasn't understood.");
}

const cookie = (value: string, seconds: number) => `${COOKIE}=${value}; Path=/; Max-Age=${seconds}; HttpOnly; Secure; SameSite=Strict`;

function tokenOf(req: IncomingMessage): string | undefined {
  return (req.headers.cookie ?? "").split(/;\s*/).find((part) => part.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
}

export function createApp({ store, auth }: { store: Store; auth: Auth }): RequestListener {
  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const path = (req.url ?? "/").split("?")[0];
    const method = req.method === "HEAD" ? "GET" : req.method;
    const route = `${method} ${path}`;

    if (route === "GET /api/health") return send(res, 200, { ok: true });

    if (route === "GET /api/projects") {
      const projects = store.published();
      const etag = `"${createHash("sha256").update(JSON.stringify(projects)).digest("base64url")}"`;
      const headers = { "Cache-Control": "no-cache", ETag: etag };
      // Cloudflare may mark the tag weak (W/) when it compresses the reply.
      if (req.headers["if-none-match"]?.replace(/^W\//, "") === etag) {
        res.writeHead(304, { ...SECURITY, ...headers });
        res.end();
        return;
      }
      return send(res, 200, projects, headers);
    }

    if (method === "GET" && PHOTO_PATH.test(path)) {
      const photo = store.photo(path);
      if (!photo) return send(res, 404, { error: "Not found." });
      res.writeHead(200, { ...SECURITY, "Content-Type": PHOTO_TYPES[path.split(".")[1]], "Content-Length": photo.size, "Cache-Control": "public, max-age=31536000, immutable" });
      // Closes the file even when the visitor leaves partway, which isn't worth logging.
      pipeline(photo.bytes, res, (error) => {
        if (error && error.code !== "ERR_STREAM_PREMATURE_CLOSE") console.error(error);
      });
      return;
    }

    if (!path.startsWith("/api/admin/")) return send(res, 404, { error: "Not found." });

    // SameSite=Strict already keeps the cookie off other sites' requests; this also refuses them outright.
    const from = req.headers["sec-fetch-site"];
    if (method !== "GET" && from && from !== "same-origin") return send(res, 403, { error: "Use the admin page to make changes." });

    const token = tokenOf(req);
    if (route === "GET /api/admin/session") return send(res, 200, { loggedIn: auth.isLoggedIn(token) });

    if (route === "POST /api/admin/login") {
      const { password } = await readJson(req);
      const result = await auth.logIn(typeof password === "string" ? password : "", visitorAddress(req.headers, req.socket.remoteAddress));
      if (result.ok) return send(res, 200, { loggedIn: true }, { "Set-Cookie": cookie(result.token, SESSION_DAYS * 86_400) });
      if (result.reason === "wrong") return send(res, 401, { error: "That password isn't right." });
      if (result.reason === "blocked") return send(res, 429, { error: "Too many wrong passwords. Try again in 15 minutes." });
      return send(res, 503, { error: "No password has been set yet. The README explains how to set one on the server." });
    }

    if (!auth.isLoggedIn(token)) return send(res, 401, { error: "You've been logged out. Log in again in a new tab, then come back and save." });

    if (route === "POST /api/admin/logout") {
      auth.logOut(token);
      return send(res, 200, { loggedIn: false }, { "Set-Cookie": cookie("", 0) });
    }
    if (route === "POST /api/admin/photos") return send(res, 201, { photo: store.addPhoto(await readBody(req, MAX_PHOTO)) });

    // Every other admin call answers with the whole list, so the page always shows what is stored.
    const [, id, action] = /^\/api\/admin\/projects\/([0-9a-f-]{36})(\/restore)?$/.exec(path) ?? [];
    if (route === "GET /api/admin/projects") {
      // The list below is the answer.
    } else if (route === "POST /api/admin/projects") {
      store.create(await readJson(req));
    } else if (route === "PUT /api/admin/order") {
      const { ids } = await readJson(req);
      if (!Array.isArray(ids)) throw new StoreError(400, "The request wasn't understood.");
      store.reorder(ids);
    } else if (id && !action && method === "PATCH") {
      const { basedOn, ...changes } = await readJson(req);
      store.update(id, changes, basedOn);
    } else if (id && !action && method === "DELETE") {
      store.remove(id);
    } else if (id && action && method === "POST") {
      store.restore(id);
    } else {
      return send(res, 404, { error: "Not found." });
    }
    send(res, 200, { projects: store.current(), deleted: store.deleted() });
  }

  return (req, res) => {
    handle(req, res).catch((error: unknown) => {
      if (error instanceof StoreError) return send(res, error.status, { error: error.message }, error.status === 413 ? { Connection: "close" } : {});
      if (error instanceof DomainError) return send(res, 400, { error: error.message });
      console.error(error);
      if (!res.headersSent) send(res, 500, { error: "Something went wrong on the server. Nothing was saved." });
    });
  };
}
