import { getProjects } from "@/application/projects/projects";
import { getSiteChrome } from "@/application/site/site";
import { ProjectsPage } from "@/ui/projects/ProjectsPage";
import { SiteFrame } from "@/ui/SiteFrame";
import "@/ui/styles/prose.css";
import "@/ui/styles/projects.css";
import { pageMetadata } from "../page-metadata";

const view = getProjects();

export const metadata = pageMetadata(view.meta);

export default function Projects() {
  return (
    <SiteFrame chrome={getSiteChrome("subpage")}>
      <ProjectsPage view={view} />
    </SiteFrame>
  );
}
