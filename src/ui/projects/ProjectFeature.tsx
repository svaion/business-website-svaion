import type { ProjectLinkView, PublishedProject } from "@/application/projects/view";

type Shown = Omit<PublishedProject, "id">;

/** The project's photo, or an empty frame of the same shape while a draft has none. */
export function ProjectPhoto({ photo, lazy }: { photo: string; lazy?: boolean }) {
  if (!photo) return <div className="project-photo" aria-hidden="true" />;
  // The title and description beside it say what it shows, so its alt text is empty.
  // eslint-disable-next-line @next/next/no-img-element -- uploaded after the build, which next/image can't process
  return <img className="project-photo" src={photo} alt="" loading={lazy ? "lazy" : undefined} decoding="async" />;
}

export function ProjectFeature({ project, link, lazy }: { project: Shown; link: ProjectLinkView; lazy?: boolean }) {
  return (
    <article className="project">
      <ProjectPhoto photo={project.photo} lazy={lazy} />
      <div className="project-text">
        <h2 className="display-sm">{project.title}</h2>
        <p className="sub">{project.summary}</p>
        {project.tags.length > 0 && <p className="project-tags">{project.tags.join(" · ")}</p>}
        {project.link && (
          <a className="project-link" href={project.link} target="_blank" rel="noopener noreferrer">
            {link.visit}
            <span className="project-sr"> {link.visitContext} {project.title} {link.opensNewTab}</span>
            <span aria-hidden="true"> ↗</span>
          </a>
        )}
      </div>
    </article>
  );
}
