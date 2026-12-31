import { admin, type Project } from "@/application/admin/admin";
import { ApiError, call, messageOf, type Listing } from "./api";

export interface Note {
  readonly text: string;
  readonly failed?: boolean;
}

interface Screen {
  readonly list: (listing: Listing) => void;
  readonly note: (note: Note) => void;
  readonly loggedOut: () => void;
}

const isLoggedOut = (error: unknown) => error instanceof ApiError && error.status === 401;

/**
 * The changes made in the admin list, sent one at a time in the order they were clicked. The screen can be ahead of the
 * server while a move is on its way, so only the newest change's answer replaces the list.
 */
export class Changes {
  /** The list as the server last sent it. */
  #saved: Listing;
  readonly #screen: Screen;
  #last: Promise<void> = Promise.resolve();
  #sent = 0;
  /** Changes up to this one were clicked before the latest failure showed, so their success doesn't replace its message. */
  #beforeFailure = 0;
  /** When this page last switched each project, which the list on screen may not show yet. */
  readonly #switched = new Map<string, string>();
  #left = false;

  constructor(saved: Listing, screen: Screen) {
    this.#saved = saved;
    this.#screen = screen;
  }

  /** Shows a list the server sent in answer to something outside this queue. */
  show(listing: Listing): void {
    this.#saved = listing;
    this.#list(listing);
  }

  /** Fetches the list again, after the changes already on their way. */
  reload(): void {
    this.#last = this.#last.then(() => this.#reload());
  }

  /** Shown at once, so a second quick click moves it on from here. */
  move(projects: readonly Project[]): void {
    this.#list({ projects, deleted: this.#saved.deleted });
    this.#run(() => call("PUT", "order", { ids: projects.map((project) => project.id) }), admin.notes.ordered);
  }

  toggle({ id, title, status, updatedAt }: Project): void {
    const next = status === "published" ? "draft" : "published";
    this.#run(async () => {
      // Based on the version that was on screen when clicked, so nobody publishes a colleague's edit they haven't seen.
      const switched = this.#switched.get(id) ?? "";
      const listing = await call("PATCH", `projects/${id}`, { status: next, basedOn: switched > updatedAt ? switched : updatedAt });
      this.#switched.set(id, listing.projects.find((project) => project.id === id)?.updatedAt ?? "");
      return listing;
    }, admin.notes[next === "published" ? "live" : "draft"](title));
  }

  restore({ id, title }: { readonly id: string; readonly title: string }): void {
    this.#run(() => call("POST", `projects/${id}/restore`), admin.notes.restored(title));
  }

  /** Back to the login form. Answers still on their way must not bring the list back over it. */
  leave(): void {
    if (this.#left) return;
    this.#left = true;
    this.#screen.loggedOut();
  }

  #list(listing: Listing): void {
    if (!this.#left) this.#screen.list(listing);
  }

  #run(work: () => Promise<Listing>, done: string): void {
    const turn = ++this.#sent;
    this.#last = this.#last.then(async () => {
      if (this.#left) return;
      try {
        this.#saved = await work();
        if (turn > this.#beforeFailure) this.#screen.note({ text: done });
        if (turn === this.#sent) this.#list(this.#saved);
      } catch (error) {
        if (isLoggedOut(error)) return this.leave();
        this.#beforeFailure = this.#sent;
        this.#screen.note({ text: error instanceof ApiError && error.status === 409 ? admin.notes.changed : messageOf(error), failed: true });
        if (turn === this.#sent) await this.#reload();
      }
    });
  }

  async #reload(): Promise<void> {
    const sent = this.#sent;
    try {
      this.#saved = await call("GET", "projects");
    } catch (error) {
      if (isLoggedOut(error)) return this.leave();
    }
    // A move made meanwhile is already on screen, and its own answer replaces the list.
    if (sent === this.#sent) this.#list(this.#saved);
  }
}
