import type { EmailLink, PageMeta } from "../site/view";

export type { PublishedProject } from "@/contexts/portfolio/model";

/** Everything the projects page says around the projects, which load in the visitor's browser. */
export interface ProjectsView {
  readonly meta: PageMeta;
  readonly head: { readonly title: string; readonly intro: string };
  readonly list: {
    readonly loading: string;
    readonly empty: string;
    readonly failed: string;
    readonly email: EmailLink;
    readonly showMore: string;
    /** How many projects show at first, and how many each "Show more" adds. */
    readonly pageSize: number;
    readonly link: ProjectLinkView;
  };
}

export interface ProjectLinkView {
  readonly visit: string;
  readonly visitContext: string;
  readonly opensNewTab: string;
}
