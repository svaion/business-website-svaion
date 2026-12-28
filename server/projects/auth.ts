import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { replaceFile } from "./files.ts";

export const SESSION_DAYS = 7;
export const MIN_PASSWORD = 12;
const WINDOW = 15 * 60_000;
const TRIES_PER_ADDRESS = 5;
// Addresses can be faked by someone who reaches the server around Cloudflare, so all of them share a ceiling too.
const TRIES_IN_TOTAL = 100;

interface AuthFile {
  readonly salt: string;
  readonly hash: string;
  /** SHA-256 of each session's token, and when it ends. The tokens themselves are never stored. */
  readonly sessions: Readonly<Record<string, number>>;
}

export type LoginResult = { readonly ok: true; readonly token: string } | { readonly ok: false; readonly reason: "wrong" | "blocked" | "unset" };

const digest = (token: string) => createHash("sha256").update(token).digest("hex");

function hashPassword(password: string, salt: string): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scrypt(password.normalize("NFKC"), Buffer.from(salt, "hex"), 64, { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (error, key) => (error ? reject(error) : resolve(key))),
  );
}

/** One shared password and the sessions it opened, in auth.json. Read on every check, so a new password applies at once. */
export class Auth {
  readonly #file: string;
  readonly #now: () => number;
  #tries: { readonly address: string; readonly at: number }[] = [];

  constructor(dir: string, now: () => number = Date.now) {
    this.#file = join(dir, "auth.json");
    this.#now = now;
  }

  #read(): AuthFile | null {
    return existsSync(this.#file) ? JSON.parse(readFileSync(this.#file, "utf8")) : null;
  }

  /** Sets the password and ends every session. */
  async setPassword(password: string): Promise<void> {
    if (password.length < MIN_PASSWORD) throw new Error(`Use at least ${MIN_PASSWORD} characters.`);
    const salt = randomBytes(16).toString("hex");
    const hash = (await hashPassword(password, salt)).toString("hex");
    replaceFile(this.#file, JSON.stringify({ salt, hash, sessions: {} } satisfies AuthFile));
  }

  async logIn(password: string, address: string): Promise<LoginResult> {
    const before = this.#read();
    if (!before) return { ok: false, reason: "unset" };

    const now = this.#now();
    this.#tries = this.#tries.filter((attempt) => attempt.at > now - WINDOW);
    if (this.#tries.length >= TRIES_IN_TOTAL || this.#tries.filter((attempt) => attempt.address === address).length >= TRIES_PER_ADDRESS) {
      return { ok: false, reason: "blocked" };
    }
    // Counted before the slow hash, so guesses sent all at once are counted too.
    const attempt = { address, at: now };
    this.#tries.push(attempt);
    if (!timingSafeEqual(await hashPassword(password, before.salt), Buffer.from(before.hash, "hex"))) return { ok: false, reason: "wrong" };

    // The password may have changed, or someone else logged in, while the hash was running.
    const auth = this.#read();
    if (auth?.hash !== before.hash) return { ok: false, reason: "wrong" };
    this.#tries = this.#tries.filter((other) => other !== attempt);
    const token = randomBytes(32).toString("base64url");
    const live = Object.entries(auth.sessions).filter(([, ends]) => ends > now);
    this.#write({ ...auth, sessions: { ...Object.fromEntries(live), [digest(token)]: now + SESSION_DAYS * 86_400_000 } });
    return { ok: true, token };
  }

  #write(auth: AuthFile): void {
    replaceFile(this.#file, JSON.stringify(auth));
  }

  isLoggedIn(token: string | undefined): boolean {
    if (!token) return false;
    const sessions = this.#read()?.sessions ?? {};
    const key = digest(token);
    return Object.hasOwn(sessions, key) && sessions[key] > this.#now();
  }

  logOut(token: string | undefined): void {
    const auth = this.#read();
    if (!auth || !token) return;
    const others = Object.entries(auth.sessions).filter(([key]) => key !== digest(token));
    this.#write({ ...auth, sessions: Object.fromEntries(others) });
  }
}
