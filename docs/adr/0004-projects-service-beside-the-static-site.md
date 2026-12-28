# A projects service beside the static site

The team wants to publish projects themselves, live, without a code change or a deploy. A static export can't store anything, so one small service (`server/projects`) does: it keeps projects and photos in a Docker volume, and nginx passes `/api/` and `/photos/` to it. Every page, `/projects/` and `/admin/` included, is still a static file; those two fetch their data in the browser.

The homepage never depends on the service. nginx looks it up per request, so the site starts and serves without it, and the projects page then says how to reach us instead.

The service is plain Node.js with no packages, and imports its rules from `src/contexts/portfolio`, the same types the pages use. One JSON file is enough for a few dozen projects edited by a few people; each save replaces the file in one step.

## Consequences

- The site can still go on a CDN, but the projects page needs the service at the same address.
- There is now data to protect: a volume that must not be deleted, daily backups in it, and server snapshots for losing the server itself.
- There is now a login: one shared password, by choice. It can't say who changed what, and it must change when someone leaves. The privacy notice declares its cookie and form.
- Link previews and search engines that don't run JavaScript see the page's heading, not the projects.
- Open pages check for changes every 15 seconds. A connection held open per visitor would be instant, but enough of them would use up nginx's connections and take the homepage down too.

## Considered Options

- Next.js as a server for the whole site: per-project link previews, but the homepage would depend on it, and the headers, hosting, and CI would all change for one page.
- A hosted CMS: the least to build, but another company's editor, pricing, and data terms.
