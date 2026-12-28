import type { ProjectsView } from "@/application/projects/view";
import { ProjectList } from "./ProjectList";

export function ProjectsPage({ view }: { view: ProjectsView }) {
  return (
    <>
      <header className="doc-head" data-theme="dark" data-nav-dark>
        <div className="doc-head-card">
          <div className="doc-head-in">
            <h1 className="display">{view.head.title}</h1>
            <p className="sub">{view.head.intro}</p>
          </div>
        </div>
      </header>
      <ProjectList view={view.list} />
    </>
  );
}
