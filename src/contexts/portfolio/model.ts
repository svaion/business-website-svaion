// The projects service (server/projects) runs this file directly with Node.js, so its imports carry extensions.
import { invariant } from "../shared/invariant.ts";

export const LIMITS = { title: 80, summary: 400, tag: 30, tags: 5, link: 300 } as const;

export type ProjectStatus = "draft" | "published";

/** What the team writes about a project. */
export interface ProjectContent {
  readonly title: string;
  readonly summary: string;
  readonly tags: readonly string[];
  /** The live product's address, or empty when there is nothing public to visit. */
  readonly link: string;
  /** Site-relative path of the uploaded photo, or empty. */
  readonly photo: string;
  readonly status: ProjectStatus;
}

export interface Project extends ProjectContent {
  readonly id: string;
  /** ISO time of the last edit; an editor sends it back, so nobody overwrites a colleague's change unseen. */
  readonly updatedAt: string;
}

export interface DeletedProject extends Project {
  readonly deletedAt: string;
}

/** A project as visitors get it: no status, no edit history. */
export type PublishedProject = Pick<Project, "id" | "title" | "summary" | "tags" | "link" | "photo">;

export const PHOTO_PATH = /^\/photos\/[0-9a-f-]{36}\.(webp|jpg|png)$/;

const words = (value: unknown) => (typeof value === "string" ? value.trim() : "");

function isWebAddress(link: string): boolean {
  return /^https?:\/\//i.test(link) && URL.canParse(link);
}

/** Checks a project's content; the messages are shown to whoever is editing. */
export function defineProjectContent(input: { readonly [K in keyof ProjectContent]?: unknown }): ProjectContent {
  const title = words(input.title);
  const summary = words(input.summary);
  const link = words(input.link);
  const photo = words(input.photo);
  const tags = [...new Set((Array.isArray(input.tags) ? input.tags : []).map(words).filter(Boolean))];
  const status = input.status === "published" ? "published" : "draft";

  invariant(title, "Give the project a title.");
  invariant(title.length <= LIMITS.title, `Keep the title to ${LIMITS.title} characters.`);
  invariant(summary.length <= LIMITS.summary, `Keep the description to ${LIMITS.summary} characters.`);
  invariant(tags.length <= LIMITS.tags, `Use up to ${LIMITS.tags} tags.`);
  invariant(tags.every((tag) => tag.length <= LIMITS.tag), `Keep each tag to ${LIMITS.tag} characters.`);
  invariant(!link || (link.length <= LIMITS.link && isWebAddress(link)), "The link must be a full web address, starting with https://");
  invariant(!photo || PHOTO_PATH.test(photo), "Upload the photo again.");
  if (status === "published") {
    invariant(summary, "Add a description before publishing.");
    invariant(photo, "Add a photo before publishing.");
  }
  return { title, summary, tags, link, photo, status };
}
