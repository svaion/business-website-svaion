# Svaion Technologies website

svaiontech.com: Next.js 16 and TypeScript, organized with domain-driven design, exported as static files. One small service beside it stores the projects the team publishes from `/admin/`.

```bash
npm install
npm run dev        # http://localhost:3000
npm test           # domain rules and copy parity (Vitest)
npm run lint       # includes the layer rule below
npm run typecheck
npm run build      # static site in out/, with security headers (see Deploying)
npm run projects   # the projects service, on http://127.0.0.1:8081 (see The projects admin)
npm run preview    # serve out/ the way Cloudflare Pages does, on http://127.0.0.1:4173
npm run parity     # with preview running: diff the homepage against reference/ (needs Chromium and ImageMagick)
npm run check:csp  # with preview running: load every page in Chromium; fails on a CSP violation or broken behaviour
```

## Checks on GitHub

Every pull request runs `.github/workflows/ci.yml`. Its two jobs must pass before anything merges into `main`:
- **Test, lint, and build** runs the type check, lint, tests, and build, then loads every page in Chrome with the security headers on.
- **Docker image** builds the container and checks its pages, redirects, 404s, and headers.

The first job also runs the projects service; the second also runs both containers together.

After both pass on `main`, **Publish images** and **Deploy to Lightsail** update svaiontech.com (see Deploying to Lightsail).

`main` only changes through pull requests. Node.js is pinned in `.node-version`, which CI and Cloudflare Pages read; the Dockerfile must match it.

## ClickUp notifications

`.github/workflows/clickup.yml` posts to a ClickUp channel: one message per push to any branch, and one when CI finishes on `main`, saying whether the site deployed. It runs apart from CI, so a ClickUp problem shows as a warning on its own run and never blocks a merge or a deploy.

It reads three repository secrets (Settings → Secrets and variables → Actions), and sends nothing until all three are set:
- `CLICKUP_TOKEN`: an API token from ClickUp's Settings → Apps. Messages appear under its owner's name, and it can do anything that person can in ClickUp.
- `CLICKUP_WORKSPACE_ID` and `CLICKUP_CHANNEL_ID`: which channel to post in.

ClickUp's Free plan allows 1,000 chat messages in total, shared by the whole workspace and never reset. ClickUp also calls its chat API experimental, so if messages stop, check the latest **ClickUp** run on the Actions tab for a warning.

## Docker

The same site in a container, with nothing to install but Docker:

```bash
docker compose up --build -d     # build, test, and serve on http://localhost:8080
docker compose down              # stop it
docker build --target export --output type=local,dest=out .   # only the static files, built in the container
```

- The image pins Node.js 26.8.1 and runs `npm test` before `npm run build`, so a broken domain rule fails the image instead of shipping.
- nginx serves the files with the same headers, redirects, and 404s as Cloudflare Pages. `tools/docker/nginx-locations.mjs` turns `out/_headers` into nginx config, so headers are still defined once, in `tools/headers/write-headers.mjs`.
- To check a running container: `node tools/headers/check-csp.mjs http://127.0.0.1:8080`.
- The container runs as a non-root user with a read-only filesystem, bound to this machine only.
- On a server, put TLS in front (Cloudflare or a reverse proxy). Rebuild monthly to pick up nginx and Alpine security fixes (for the live site, see Deploying to Lightsail).

## Pages

- `/`: the homepage
- `/projects/`: real projects, published from the admin page
- `/privacy/`: the privacy notice
- `/admin/`: where the team manages projects; not linked from anywhere, and kept out of search engines
- `404.html`: served for any unknown address
- `robots.txt`, `sitemap.xml`, and the link-preview image at `/opengraph-image/share.png`
- `/brand/svaion-ai-88.png`: the logo in the team's email signature, which loads it from this exact URL. Don't rename or move it; to change the logo, replace the file. It comes from `brand/stationery/email-signature/` in the brand kit.

## Where things live

```
src/
  contexts/            Bounded contexts: plain TypeScript, no React or Next.js
    company/           names, legal notice, tagline, approved messages, contact channels
    offering/          service lines, audience segments, MVP window, engagement commitments
    delivery/          the Discover → Build → Launch → Support path; accountability rules
    showcase/          illustrative scenarios of AI-assisted, human-led work
    portfolio/         real projects: what a draft and a published one need
    privacy/           personal data, purposes, retention, and rights under the Data Privacy Act of 2012
    shared/            invariant() and series formatting
  application/         read models: each page's words, composed from the contexts
    site/              the nav, footer, and routes every page shares
    homepage/ projects/ admin/ privacy/ not-found/ share/
  ui/                  markup and motion only; renders the views
    SiteFrame.tsx sections/ projects/ admin/ brand/ behavior/ styles/
  assets/              fonts and logo used only at build time, for the share image
  app/                 Next.js routes, metadata, icons
server/projects/       the projects service: plain Node.js, no packages
reference/homepage-v10.html  the approved homepage design; the build must match it
GLOSSARY-MAP.md              the ubiquitous language, one glossary per context
docs/adr/                    why it is built this way
tools/                       parity, security headers, the preview server, and nginx config for Docker
Dockerfile, compose.yaml     the container build (see Docker)
```

Dependencies point one way: `app → ui → application → contexts`. ESLint rejects imports that go backward (`npm run lint`).

## The projects admin

The team adds, edits, reorders, hides, and deletes projects at `/admin/`, behind one shared password. Changes reach new visitors at once, and pages already open within 15 seconds. Get a client's permission before publishing their name or screenshots: a photo stays reachable at its own address for 30 days or more after its project is deleted.

**Set or change the password** (at least 12 characters). This logs everyone out, so do it whenever someone leaves the team:
```bash
cd ~/svaion-site && docker compose exec projects node server/projects/set-password.ts
```
Until a password is set, nobody can log in. Five wrong passwords block that network for 15 minutes; restarting the service (`docker compose restart projects`) clears every block.

**Where it is kept.** Everything is in the Docker volume `svaion-projects`, which deploys and rebuilds leave alone. Never run `docker compose down --volumes` on the server: it deletes the projects and their backups.

**Backups.** The service keeps one complete copy a day for 14 days, in `/data/backups` in the same volume. They undo mistakes, not a lost server: turn on automatic snapshots for the instance in Lightsail for that. To go back to a day:
```bash
docker compose stop projects
docker compose run --rm projects sh -c 'cp /data/backups/2026-12-28/projects.json /data/ && cp -n /data/backups/2026-12-28/photos/* /data/photos/'
docker compose up --no-build -d --wait
```

**Locally:** `npm run projects:password` once, then `npm run projects` and `npm run preview` side by side after a build. The data goes in `.projects-data/`. `npm run dev` shows the pages, but without the service.

## Changing content

- Projects are the exception to everything below: they change at `/admin/`, not in code.

- A fact (an email, the MVP window, a service line, a scenario, a retention period) changes in its context, once. Every sentence that uses it updates with it.
- Headings and button labels are in each page's `copy.ts` under `src/application/`. Approved messages and headings need CEO and COO sign-off, scenarios and AI claims need the CTO's, and the privacy notice also needs legal review.
- Domain rules run at build time. Breaking one fails `npm run build` and `npm test`. The rules:
  - the AI can never be an accountable person;
  - every assistant draft must disclose itself;
  - scenarios are always illustrative;
  - contact channels stay on svaiontech.com;
  - the privacy notice lists every right under the Act and declares anything the website collects.
- The copy-parity test checks that every string on the homepage appears in `reference/homepage-v10.html`. When the approved design changes, update the reference first (docs/adr/0003).

## Deploying

`npm run build` writes plain HTML, CSS, and JavaScript to `out/`. The pages need no server and no database (docs/adr/0002). `/projects/` and `/admin/` also need the projects service (docs/adr/0004): on a static host alone, the projects page says its projects can't be loaded.

On Cloudflare Pages, use:
- build command `npm run build`;
- output directory `out`;
- Node.js 20.9 or later.

Netlify works the same way. To build without Node.js installed, use the Docker export command above and upload `out/`. To host it yourself, run the container (see Docker).

The four mailboxes (hello@, sales@, support@, privacy@) must exist, because every call to action is an email.

The build also runs `tools/headers/write-headers.mjs`. It does two things:
- It writes `out/_headers`, with security headers and long caching for `/_next/static/*`. Cloudflare Pages and Netlify read this file.
- It gives every page a Content-Security-Policy `<meta>` that lists the hashes of that page's own inline scripts.

To change a header, edit that script, never `out/_headers`. On S3 or CloudFront, set the `_headers` values as response headers on the distribution yourself.

In the Cloudflare dashboard for svaiontech.com:
- **Email Address Obfuscation: off.** It rewrites the mailto links, and every call to action is one.
- **Rocket Loader: off.** It rewrites script tags, which breaks the script hashes.
- **Web Analytics auto-injection: off,** unless the CSP and the privacy notice are updated for it.
- **HSTS:** already sent by `_headers`. Don't add includeSubDomains or preload in the zone settings.

## Deploying to Lightsail

svaiontech.com runs on the Lightsail instance `Personal_Plan1_Docker_Singapore-1a` (static IP 18.140.133.42, Singapore), which other sites share:
- the two containers from `compose.yaml`, started from a clone of this repo in `/home/ubuntu/svaion-site`;
- an nginx container in front, which serves HTTPS for every site there and redirects `www` to `svaiontech.com`. Its config and certificates are looked after in `emsurban/aws-lightsail-website-proxy-infra`;
- Cloudflare in front of that: both `A` records proxied, SSL/TLS mode Full (strict).

**Never build on the server.** It has under 1 GB of memory, so a build could take every site on it down. GitHub builds the images, and the server only downloads them.

Every push to `main` that passes CI deploys itself:
1. **Publish images** pushes the two images CI just tested to GitHub's registry (`ghcr.io/svaion/business-website-svaion/site` and `/projects`), named after the commit.
2. **Deploy to Lightsail** SSHes in with a key that can do one thing: run `tools/deploy/update-server.sh` with that commit and the images' digests. The script downloads exactly those images, fast-forwards the clone, and waits for the new containers to report healthy. If the build, tests or download fail, the old ones keep serving. The job then checks that the live site answers.

The deploy job reads three secrets from the `production` environment (Settings → Environments):
- `DEPLOY_HOST`: `18.140.133.42`.
- `DEPLOY_KNOWN_HOSTS`: the server's host key, from `ssh-keyscan -t ed25519 18.140.133.42`. Check its fingerprint against `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub` on the server.
- `DEPLOY_SSH_KEY`: the private half of a key used only for deploys.

Its public half goes on its own line in the server's `~/.ssh/authorized_keys`, pinned to the script:

```
command="/home/ubuntu/svaion-site/tools/deploy/update-server.sh",restrict ssh-ed25519 AAAA… github-deploy
```

The clone also holds `compose.override.yaml`, which isn't in git because it only works on that server. It puts the site on the proxy's network, and without it the proxy can't reach the site:

```yaml
services:
  site:
    networks:
      default:
      web:
        aliases:
          - business-website-svaion

networks:
  web:
    external: true
```

To deploy by hand, open **CI** on the Actions tab and choose **Run workflow** on `main`. Do this once a month too: it rebuilds the site's image with the latest nginx and Alpine security fixes. The projects service's image is pinned, so its fixes come from raising the Node.js version in `.node-version` and the Dockerfile.
To roll back, revert the commit on `main`; the revert deploys like any other change.
