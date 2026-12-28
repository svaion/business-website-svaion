import { svaion } from "@/contexts/company/svaion";
import { emailLink, routes } from "../site/site";
import { copy } from "./copy";
import type { ProjectLinkView, ProjectsView } from "./view";

export const projectLink: ProjectLinkView = { visit: copy.visit, visitContext: copy.visitContext, opensNewTab: copy.opensNewTab };

export function getProjects(): ProjectsView {
  return {
    meta: { title: `${copy.title} — ${svaion.presentationName}`, description: copy.intro, path: routes.projects },
    head: { title: copy.title, intro: copy.intro },
    list: {
      loading: copy.loading,
      empty: copy.empty,
      failed: copy.failed,
      email: emailLink(svaion.channels.general),
      showMore: copy.showMore,
      pageSize: 6,
      link: projectLink,
    },
  };
}
