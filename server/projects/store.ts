import { randomUUID } from "node:crypto";
import { closeSync, createReadStream, existsSync, fstatSync, linkSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import type { Readable } from "node:stream";
import { defineProjectContent, type DeletedProject, type Project, type ProjectContent, type PublishedProject } from "../../src/contexts/portfolio/model.ts";
import { replaceFile } from "./files.ts";

export const DAY = 86_400_000;
export const RESTORE_DAYS = 30;
export const BACKUP_DAYS = 14;

type Stored = Project & { readonly deletedAt: string | null };
type Input = { readonly [K in keyof ProjectContent]?: unknown };

/** A request that conflicts with what is stored; the message is shown to whoever is editing. */
export class StoreError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** The kind of image a file really is, from its first bytes; the name and declared type can lie. */
export function photoType(bytes: Buffer): "webp" | "jpg" | "png" | null {
  if (bytes.subarray(0, 4).toString("latin1") === "RIFF" && bytes.subarray(8, 12).toString("latin1") === "WEBP") return "webp";
  if (bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return "jpg";
  if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  return null;
}

/** Projects in one JSON file, in display order, with their photos in a folder beside it. */
export class Store {
  readonly #file: string;
  readonly #photos: string;
  readonly #backups: string;
  readonly #now: () => number;
  #projects: readonly Stored[];

  constructor(dir: string, now: () => number = Date.now) {
    this.#file = join(dir, "projects.json");
    this.#photos = join(dir, "photos");
    this.#backups = join(dir, "backups");
    this.#now = now;
    mkdirSync(this.#photos, { recursive: true });
    mkdirSync(this.#backups, { recursive: true });
    // An unreadable file stops the service here, rather than being replaced by an empty list.
    this.#projects = existsSync(this.#file) ? JSON.parse(readFileSync(this.#file, "utf8")) : [];
  }

  #save(projects: readonly Stored[]): void {
    replaceFile(this.#file, JSON.stringify(projects, null, 2));
    this.#projects = projects;
  }

  #find(id: string, deleted: boolean): Stored {
    const found = this.#projects.find((project) => project.id === id && Boolean(project.deletedAt) === deleted);
    if (!found) throw new StoreError(404, "That project isn't here any more. Someone may have deleted or restored it.");
    return found;
  }

  #checkPhoto(content: ProjectContent): void {
    if (content.photo && !existsSync(join(this.#photos, basename(content.photo)))) throw new StoreError(400, "Upload the photo again.");
  }

  #stamp(previous?: string): string {
    // Always later than the version it replaces, even within one millisecond.
    return new Date(Math.max(this.#now(), previous ? Date.parse(previous) + 1 : 0)).toISOString();
  }

  published(): PublishedProject[] {
    return this.#projects
      .filter((project) => project.status === "published" && !project.deletedAt)
      .map(({ id, title, summary, tags, link, photo }) => ({ id, title, summary, tags, link, photo }));
  }

  current(): Project[] {
    return this.#projects.filter((project) => !project.deletedAt).map(({ id, title, summary, tags, link, photo, status, updatedAt }) => ({ id, title, summary, tags, link, photo, status, updatedAt }));
  }

  deleted(): DeletedProject[] {
    return this.#projects.filter((project): project is DeletedProject => Boolean(project.deletedAt)).sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));
  }

  /** New projects go first. */
  create(input: Input): Project {
    const content = defineProjectContent(input);
    this.#checkPhoto(content);
    const project = { id: randomUUID(), ...content, updatedAt: this.#stamp(), deletedAt: null };
    this.#save([project, ...this.#projects]);
    return project;
  }

  /** Changes only the fields given. `basedOn` is the updatedAt the editor started from. */
  update(id: string, changes: Input, basedOn?: unknown): void {
    const before = this.#find(id, false);
    if (basedOn !== undefined && basedOn !== before.updatedAt) {
      throw new StoreError(409, "Someone else changed this project while you were editing. Copy your text, close this, and open the project again.");
    }
    const content = defineProjectContent({ ...before, ...changes });
    this.#checkPhoto(content);
    const after = { id, ...content, updatedAt: this.#stamp(before.updatedAt), deletedAt: null };
    this.#save(this.#projects.map((project) => (project.id === id ? after : project)));
  }

  remove(id: string): void {
    this.#find(id, false);
    this.#save(this.#projects.map((project) => (project.id === id ? { ...project, deletedAt: this.#stamp() } : project)));
  }

  /** Brings a project back as a draft, so nothing reappears in public by surprise. */
  restore(id: string): void {
    const before = this.#find(id, true);
    this.#save(this.#projects.map((project) => (project.id === id ? { ...project, status: "draft", updatedAt: this.#stamp(before.updatedAt), deletedAt: null } : project)));
  }

  /** Puts projects in the given order; any the editor didn't know about keep their place at the end. */
  reorder(ids: readonly unknown[]): void {
    const place = (project: Stored) => {
      const at = ids.indexOf(project.id);
      return at === -1 ? ids.length : at;
    };
    this.#save([...this.#projects].sort((a, b) => place(a) - place(b)));
  }

  addPhoto(bytes: Buffer): string {
    const type = photoType(bytes);
    if (!type) throw new StoreError(400, "Use a JPG, PNG, or WebP photo.");
    const name = `${randomUUID()}.${type}`;
    writeFileSync(join(this.#photos, name), bytes, { mode: 0o600 });
    return `/photos/${name}`;
  }

  /** Read from disk as it is sent, so slow visitors don't each hold a whole photo in memory. */
  photo(path: string): { readonly size: number; readonly bytes: Readable } | null {
    const file = join(this.#photos, basename(path));
    if (!existsSync(file)) return null;
    const open = openSync(file, "r");
    try {
      return { size: fstatSync(open).size, bytes: createReadStream(file, { fd: open }) };
    } catch (error) {
      closeSync(open);
      throw error;
    }
  }

  /** Daily upkeep; safe to run as often as you like. */
  maintain(): void {
    this.#backup();
    const cutoff = this.#now() - RESTORE_DAYS * DAY;
    const kept = this.#projects.filter((project) => !project.deletedAt || Date.parse(project.deletedAt) > cutoff);
    if (kept.length < this.#projects.length) this.#save(kept);
    // Photos no project uses, given a day in case someone is still filling in the form.
    const used = new Set(this.#projects.map((project) => basename(project.photo)));
    for (const name of readdirSync(this.#photos)) {
      const file = join(this.#photos, name);
      if (!used.has(name) && statSync(file).mtimeMs < this.#now() - DAY) unlinkSync(file);
    }
  }

  /** One folder a day. Photos never change once stored, so a backup links to them instead of copying. */
  #backup(): void {
    const folder = join(this.#backups, new Date(this.#now()).toISOString().slice(0, 10));
    if (existsSync(this.#file) && !existsSync(folder)) {
      const partial = join(this.#backups, "partial");
      rmSync(partial, { recursive: true, force: true });
      mkdirSync(join(partial, "photos"), { recursive: true });
      // From memory, which was checked when it was read, so a damaged file is never backed up.
      writeFileSync(join(partial, "projects.json"), JSON.stringify(this.#projects, null, 2), { mode: 0o600 });
      for (const name of readdirSync(this.#photos)) linkSync(join(this.#photos, name), join(partial, "photos", name));
      renameSync(partial, folder);
    }
    const days = readdirSync(this.#backups).filter((name) => /^\d{4}-\d{2}-\d{2}$/.test(name)).sort();
    for (const name of days.slice(0, -BACKUP_DAYS)) rmSync(join(this.#backups, name), { recursive: true });
  }
}
