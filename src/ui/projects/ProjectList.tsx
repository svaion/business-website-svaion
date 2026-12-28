"use client";

import { useEffect, useState } from "react";
import type { ProjectsView, PublishedProject } from "@/application/projects/view";
import { ProjectFeature } from "./ProjectFeature";

const REFRESH_MS = 15_000;
const TIMEOUT_MS = 10_000;

/** The published projects, or "failed". Checked again while the page is in view, so what the team publishes shows up on its own. */
function usePublishedProjects(): readonly PublishedProject[] | "failed" | undefined {
  const [projects, setProjects] = useState<readonly PublishedProject[] | "failed">();
  useEffect(() => {
    const load = async () => {
      try {
        // no-cache still asks the server every time, but an unchanged list comes back as an empty 304.
        const response = await fetch("/api/projects", { cache: "no-cache", signal: AbortSignal.timeout(TIMEOUT_MS) });
        if (!response.ok) throw new Error(`status ${response.status}`);
        setProjects(await response.json());
      } catch {
        // One missed check doesn't take away projects already on the page.
        setProjects((shown) => (Array.isArray(shown) ? shown : "failed"));
      }
    };
    const refresh = () => {
      if (document.visibilityState === "visible") load();
    };
    load();
    const timer = setInterval(refresh, REFRESH_MS);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  return projects;
}

export function ProjectList({ view }: { view: ProjectsView["list"] }) {
  const projects = usePublishedProjects();
  const [limit, setLimit] = useState(view.pageSize);

  if (!projects) return <p className="wrap project-list" role="status">{view.loading}</p>;
  if (projects === "failed" || projects.length === 0) {
    return (
      <p className="wrap project-list" role="status">
        {projects === "failed" ? view.failed : view.empty} <a href={view.email.href}>{view.email.address}</a>.
      </p>
    );
  }
  return (
    <div className="wrap project-list">
      {projects.slice(0, limit).map((project, index) => (
        <ProjectFeature key={project.id} project={project} link={view.link} lazy={index > 0} />
      ))}
      {projects.length > limit && (
        <button className="btn btn-outline project-more" type="button" onClick={() => setLimit(limit + view.pageSize)}>{view.showMore}</button>
      )}
    </div>
  );
}
