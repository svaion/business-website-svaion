// Sets the admin password and logs everyone out. Run it in a terminal (README, "The projects admin").
import { mkdirSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { Auth, MIN_PASSWORD } from "./auth.ts";

const dir = process.env.DATA_DIR ?? ".projects-data";
mkdirSync(dir, { recursive: true });

// What is typed goes nowhere, so the password never shows on screen.
const silent = new Writable({ write: (_chunk, _encoding, done) => done() });
const terminal = createInterface({ input: process.stdin, output: silent, terminal: true });
const lines = terminal[Symbol.asyncIterator]();
async function ask(question: string): Promise<string> {
  process.stdout.write(question);
  const { value } = await lines.next();
  process.stdout.write("\n");
  return value ?? "";
}

const password = await ask(`New admin password (at least ${MIN_PASSWORD} characters): `);
const again = await ask("Type it again: ");
terminal.close();
try {
  if (password !== again) throw new Error("The two didn't match. Nothing changed.");
  await new Auth(dir).setPassword(password);
  console.log("Password set. Anyone who was logged in has been logged out.");
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
