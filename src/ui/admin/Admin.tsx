"use client";

import { useCallback, useEffect, useState } from "react";
import { admin, type Project } from "@/application/admin/admin";
import { Wordmark } from "@/ui/brand/Wordmark";
import { ProjectPhoto } from "@/ui/projects/ProjectFeature";
import { ApiError, call, messageOf, type Listing } from "./api";
import { Editor } from "./Editor";
import { Login } from "./Login";

type Screen = { readonly kind: "login" } | { readonly kind: "failed"; readonly message: string } | { readonly kind: "ready"; readonly listing: Listing };

async function loadScreen(): Promise<Screen> {
  try {
    const { loggedIn } = await call<{ loggedIn: boolean }>("GET", "session");
    return loggedIn ? { kind: "ready", listing: await call("GET", "projects") } : { kind: "login" };
  } catch (error) {
    return { kind: "failed", message: messageOf(error) };
  }
}

export function Admin() {
  const [screen, setScreen] = useState<Screen>();
  const refresh = useCallback(() => loadScreen().then(setScreen), []);
  useEffect(() => void refresh(), [refresh]);

  if (!screen) return null;
  if (screen.kind === "login") return <Login onDone={refresh} />;
  if (screen.kind === "failed") return <main className="admin"><p className="admin-error" role="alert">{screen.message}</p></main>;
  return <Projects listing={screen.listing} onListing={(listing) => setScreen({ kind: "ready", listing })} onLoggedOut={() => setScreen({ kind: "login" })} />;
}

function Projects({ listing, onListing, onLoggedOut }: { listing: Listing; onListing: (listing: Listing) => void; onLoggedOut: () => void }) {
  const { projects, deleted } = listing;
  const [editing, setEditing] = useState<Project | "new">();
  const [dragged, setDragged] = useState<string>();
  const [note, setNote] = useState<{ readonly text: string; readonly failed?: boolean }>({ text: admin.list.hint });

  async function run(work: Promise<Listing>, text: string) {
    try {
      onListing(await work);
      setNote({ text });
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) onLoggedOut();
      else setNote({ text: messageOf(error), failed: true });
    }
  }

  function move(id: string, to: number) {
    const ids = projects.map((project) => project.id).filter((other) => other !== id);
    ids.splice(to, 0, id);
    run(call("PUT", "order", { ids }), admin.notes.ordered);
  }

  function toggle({ id, title, status }: Project) {
    const next = status === "published" ? "draft" : "published";
    run(call("PATCH", `projects/${id}`, { status: next }), admin.notes[next === "published" ? "live" : "draft"](title));
  }

  return (
    <>
      <header className="admin-top" data-theme="dark">
        <Wordmark className="wordmark" aria-hidden="true" focusable="false" />
        <div>
          <a href={admin.top.viewHref} target="_blank">{admin.top.view}</a>
          <button type="button" className="admin-quiet" onClick={() => call("POST", "logout").then(onLoggedOut, (error) => setNote({ text: messageOf(error), failed: true }))}>{admin.top.logOut}</button>
        </div>
      </header>

      <main className="admin">
        <div className="editor-row">
          <h1>{admin.list.heading}</h1>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setEditing("new")}>{admin.list.add}</button>
        </div>
        <p className={note.failed ? "admin-note admin-error" : "admin-note"} role="status">{note.text}</p>

        {projects.length === 0 ? <p>{admin.list.empty}</p> : (
          <ul className="admin-list" role="list">
            {projects.map((project, index) => (
              <li
                key={project.id}
                draggable
                className={dragged === project.id ? "is-dragged" : undefined}
                onDragStart={(event) => {
                  event.dataTransfer.effectAllowed = "move";
                  event.dataTransfer.setData("text/plain", project.title); // Firefox starts no drag without data
                  setDragged(project.id);
                }}
                onDragEnd={() => setDragged(undefined)}
                onDragOver={(event) => {
                  if (dragged) event.preventDefault();
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  if (dragged && dragged !== project.id) move(dragged, index);
                }}
              >
                <div className="admin-move">
                  <button type="button" aria-label={admin.list.moveUp(project.title)} disabled={index === 0} onClick={() => move(project.id, index - 1)}>↑</button>
                  <button type="button" aria-label={admin.list.moveDown(project.title)} disabled={index === projects.length - 1} onClick={() => move(project.id, index + 1)}>↓</button>
                </div>
                <ProjectPhoto photo={project.photo} />
                <div className="admin-name"><strong>{project.title}</strong><span>{project.tags.join(" · ")}</span></div>
                <button type="button" role="switch" className="admin-switch" aria-checked={project.status === "published"} aria-label={admin.list.publishLabel(project.title)} onClick={() => toggle(project)}>
                  <i aria-hidden="true" />{project.status === "published" ? admin.list.published : admin.list.draft}
                </button>
                <button type="button" className="btn btn-outline btn-sm" aria-label={admin.list.editLabel(project.title)} onClick={() => setEditing(project)}>{admin.list.edit}</button>
              </li>
            ))}
          </ul>
        )}

        {deleted.length > 0 && (
          <details className="admin-deleted">
            <summary>{admin.deleted.heading} ({deleted.length})</summary>
            <p className="admin-note">{admin.deleted.hint}</p>
            <ul className="admin-list" role="list">
              {deleted.map((project) => (
                <li key={project.id}>
                  <div className="admin-name"><strong>{project.title}</strong><span>{admin.deleted.on(project.deletedAt)}</span></div>
                  <button type="button" className="btn btn-outline btn-sm" aria-label={admin.deleted.restoreLabel(project.title)} onClick={() => run(call("POST", `projects/${project.id}/restore`), admin.notes.restored(project.title))}>{admin.deleted.restore}</button>
                </li>
              ))}
            </ul>
          </details>
        )}
      </main>

      {editing && (
        <Editor
          project={editing === "new" ? undefined : editing}
          onClose={() => setEditing(undefined)}
          onSaved={(next, text) => {
            onListing(next);
            setNote({ text });
            setEditing(undefined);
          }}
        />
      )}
    </>
  );
}
