"use client";

import { useCallback, useEffect, useRef, useState } from "react";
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

  // `saved` is the list as the server last sent it; the screen can be ahead of it while a move is on its way.
  const queue = useRef({ last: Promise.resolve(), sent: 0, failed: false, saved: listing });

  function show(next: Listing) {
    queue.current.saved = next;
    onListing(next);
  }

  const reload = () => call("GET", "projects").then(show, () => onListing(queue.current.saved));

  /**
   * Sends changes one at a time, in the order they were made. Only the newest one's answer is shown, so an older one can't
   * undo it on screen, and a failure stays on screen until everything sent with it is done.
   */
  function run(work: (saved: Listing) => Promise<Listing>, text: string) {
    const state = queue.current;
    const turn = ++state.sent;
    state.last = state.last.then(async () => {
      try {
        const next = await work(state.saved);
        state.saved = next;
        if (turn === state.sent) onListing(next);
        if (!state.failed) setNote({ text });
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) return onLoggedOut();
        state.failed = true;
        setNote({ text: error instanceof ApiError && error.status === 409 ? admin.notes.changed : messageOf(error), failed: true });
        if (turn === state.sent) await reload();
      }
      if (turn === state.sent) state.failed = false;
    });
  }

  function move(id: string, to: number) {
    const moved = projects.find((project) => project.id === id);
    if (!moved) return;
    const next = projects.filter((project) => project !== moved);
    next.splice(to, 0, moved);
    // Shown at once, so a second quick click moves it on from here.
    onListing({ projects: next, deleted });
    run(() => call("PUT", "order", { ids: next.map((project) => project.id) }), admin.notes.ordered);
  }

  function toggle({ id, title, status }: Project) {
    const next = status === "published" ? "draft" : "published";
    const basedOn = (saved: Listing) => saved.projects.find((project) => project.id === id)?.updatedAt;
    run((saved) => call("PATCH", `projects/${id}`, { status: next, basedOn: basedOn(saved) }), admin.notes[next === "published" ? "live" : "draft"](title));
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
                  <button type="button" className="btn btn-outline btn-sm" aria-label={admin.deleted.restoreLabel(project.title)} onClick={() => run(() => call("POST", `projects/${project.id}/restore`), admin.notes.restored(project.title))}>{admin.deleted.restore}</button>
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
          onOutdated={reload}
          onSaved={(next, text) => {
            show(next);
            setNote({ text });
            setEditing(undefined);
          }}
        />
      )}
    </>
  );
}
