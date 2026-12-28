import { LIMITS } from "@/contexts/portfolio/model";
import { projectLink } from "../projects/projects";
import { routes } from "../site/site";

export type { DeletedProject, Project, ProjectContent } from "@/contexts/portfolio/model";

/** Wording for the page where the team manages projects. Visitors never see it, so it needs no sign-off. */
export const admin = {
  title: "Projects admin",
  limits: LIMITS,
  projectLink,
  login: { heading: "Log in to manage projects", password: "Password", submit: "Log in" },
  top: { view: "View projects page", viewHref: routes.projects, logOut: "Log out" },
  list: {
    heading: "Projects",
    add: "Add project",
    hint: "Drag to change the order. Changes go live as soon as you make them.",
    empty: "No projects yet. Add your first one.",
    edit: "Edit",
    published: "Published",
    draft: "Draft",
    moveUp: (title: string) => `Move ${title} up`,
    moveDown: (title: string) => `Move ${title} down`,
    editLabel: (title: string) => `Edit ${title}`,
    publishLabel: (title: string) => `Show ${title} on the projects page`,
  },
  deleted: {
    heading: "Deleted projects",
    hint: "Kept for 30 days, then removed for good. A restored project comes back as a draft.",
    restore: "Restore",
    restoreLabel: (title: string) => `Restore ${title}`,
    on: (iso: string) => `Deleted ${new Intl.DateTimeFormat("en-US", { dateStyle: "medium" }).format(new Date(iso))}`,
  },
  editor: {
    add: "Add project",
    edit: "Edit project",
    close: "Close",
    unsaved: "You have unsaved changes. Close again to discard them.",
    photo: "Photo",
    addPhoto: "Add a photo",
    replacePhoto: "Replace photo",
    photoHint: "Drop it here or click to choose. Wide screenshots look best.",
    name: "Title",
    summary: "Description",
    tags: "Tags, separated by commas",
    tagsExample: "Web application, Mobile",
    link: "Link (optional)",
    preview: "Preview",
    blankTitle: "Project title",
    blankSummary: "What it does and who it helps.",
    delete: "Delete",
    confirmDelete: "Click again to delete",
    saveDraft: "Save as draft",
    publish: "Publish",
    saveChanges: "Save changes",
    working: "Working…",
  },
  notes: {
    live: (title: string) => `“${title}” is live on the projects page.`,
    draft: (title: string) => `“${title}” is saved as a draft. Visitors can't see it.`,
    deleted: (title: string) => `“${title}” is deleted. You can restore it below for 30 days.`,
    restored: (title: string) => `“${title}” is back as a draft.`,
    ordered: "Order saved.",
    changed: "Someone else changed that project. The list now shows their version, so check it and try again.",
  },
  errors: {
    unreachable: "The server can't be reached. Check your connection and try again. Nothing was saved.",
    tooLarge: "That's too large to save.",
    photo: "That file can't be read as a photo. Use a JPG, PNG, or WebP.",
  },
} as const;
