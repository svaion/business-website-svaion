import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { replaceFile } from "./files";

// A nearly full disk: writeSync stores what fits and reports how much that was, without an error.
vi.mock("node:fs", async (original) => {
  const fs = await original<typeof import("node:fs")>();
  return { ...fs, writeSync: (file: number, content: string) => fs.writeSync(file, content.slice(0, 10)) };
});

it("never swaps in a file that was only partly written", () => {
  const dir = mkdtempSync(join(tmpdir(), "files-"));
  try {
    replaceFile(join(dir, "kept.json"), "x".repeat(1000));
    expect(readFileSync(join(dir, "kept.json"), "utf8")).toHaveLength(1000);
  } finally {
    rmSync(dir, { recursive: true });
  }
});
