"use client";

import { useEffect, useRef, useState } from "react";
import { admin, type Project, type ProjectContent } from "@/application/admin/admin";
import { ProjectFeature } from "@/ui/projects/ProjectFeature";
import { ApiError, call, messageOf, uploadPhoto, type Listing } from "./api";

const copy = admin.editor;
const BLANK: ProjectContent = { title: "", summary: "", tags: [], link: "", photo: "", status: "draft" };

interface Props {
  /** The project to edit, or none to add one. */
  readonly project?: Project;
  readonly onClose: () => void;
  /** Someone else changed or deleted the project; the list needs their version before it is opened again. */
  readonly onOutdated: () => void;
  readonly onSaved: (listing: Listing, note: string) => void;
}

export function Editor({ project, onClose, onOutdated, onSaved }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState<ProjectContent>(project ?? BLANK);
  const [tags, setTags] = useState((project?.tags ?? []).join(", "));
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [asked, setAsked] = useState<"close" | "delete">();

  useEffect(() => dialog.current?.showModal(), []);

  const content = { ...draft, tags: tags.split(",").map((tag) => tag.trim()).filter(Boolean) };

  function change(fields: Partial<ProjectContent>) {
    setDraft((current) => ({ ...current, ...fields }));
    setDirty(true);
    setAsked(undefined);
  }

  function close() {
    if (dirty && asked !== "close") {
      setAsked("close");
      setError(copy.unsaved);
    } else onClose();
  }

  async function run(work: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await work();
    } catch (e) {
      setError(messageOf(e));
      if (e instanceof ApiError && (e.status === 409 || e.status === 404)) onOutdated();
    }
    setBusy(false);
  }

  const upload = (file?: File) => {
    if (file && !busy) run(async () => change({ photo: await uploadPhoto(file) }));
  };

  const save = (status: ProjectContent["status"]) => run(async () => {
    const { title, summary, link, photo } = content;
    const fields = { title, summary, tags: content.tags, link, photo, status };
    const listing = project
      ? await call("PATCH", `projects/${project.id}`, { ...fields, basedOn: project.updatedAt })
      : await call("POST", "projects", fields);
    onSaved(listing, admin.notes[status === "published" ? "live" : "draft"](title.trim()));
  });

  function remove() {
    if (!project) return;
    if (asked !== "delete") setAsked("delete");
    else run(async () => onSaved(await call("DELETE", `projects/${project.id}`), admin.notes.deleted(project.title)));
  }

  return (
    <dialog
      ref={dialog}
      className="editor"
      aria-labelledby="editor-title"
      onKeyDown={(event) => {
        // Handled here because Chrome can close a dialog on Escape without sending the cancel event below.
        if (event.key !== "Escape") return;
        event.preventDefault();
        close();
      }}
      onCancel={(event) => {
        // The file picker's own cancel event bubbles up to here; it isn't about this dialog.
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        close();
      }}
      onClose={onClose}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          save(project ? project.status : "published");
        }}
      >
        <header className="editor-row">
          <h2 id="editor-title">{project ? copy.edit : copy.add}</h2>
          <button type="button" className="admin-quiet" onClick={close}>{copy.close}</button>
        </header>

        <div className="editor-columns">
          <div className="editor-fields">
            <label
              className="drop"
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => {
                event.preventDefault();
                upload(event.dataTransfer.files[0]);
              }}
            >
              <strong>{busy ? copy.working : draft.photo ? copy.replacePhoto : copy.addPhoto}</strong>
              <span>{copy.photoHint}</span>
              <input
                type="file"
                aria-label={copy.photo}
                accept="image/jpeg,image/png,image/webp"
                disabled={busy}
                onChange={(event) => {
                  upload(event.target.files?.[0]);
                  event.target.value = "";
                }}
              />
            </label>
            <label className="field">{copy.name}
              <input value={draft.title} maxLength={admin.limits.title} required onChange={(event) => change({ title: event.target.value })} />
            </label>
            <label className="field">{copy.summary}
              <textarea rows={4} value={draft.summary} maxLength={admin.limits.summary} onChange={(event) => change({ summary: event.target.value })} />
            </label>
            <label className="field">{copy.tags}
              <input value={tags} placeholder={copy.tagsExample} onChange={(event) => { setTags(event.target.value); change({}); }} />
            </label>
            <label className="field">{copy.link}
              <input type="url" value={draft.link} maxLength={admin.limits.link} placeholder="https://" onChange={(event) => change({ link: event.target.value })} />
            </label>
          </div>
          <section className="editor-preview" aria-label={copy.preview}>
            <p>{copy.preview}</p>
            <ProjectFeature project={{ ...content, title: content.title || copy.blankTitle, summary: content.summary || copy.blankSummary }} link={admin.projectLink} />
          </section>
        </div>

        {error && <p className="admin-error" role="alert">{error}</p>}
        <footer className="editor-row">
          {project && <button type="button" className="admin-quiet admin-danger" disabled={busy} onClick={remove}>{asked === "delete" ? copy.confirmDelete : copy.delete}</button>}
          <span className="editor-space" />
          {!project && <button type="button" className="btn btn-outline btn-sm" disabled={busy} onClick={() => save("draft")}>{copy.saveDraft}</button>}
          <button className="btn btn-primary btn-sm" disabled={busy}>{project ? copy.saveChanges : copy.publish}</button>
        </footer>
      </form>
    </dialog>
  );
}
