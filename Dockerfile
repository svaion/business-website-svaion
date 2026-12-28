# syntax=docker/dockerfile:1
# svaiontech.com: build the static export in a pinned toolchain, then serve it with nginx (target serve).
# The projects service runs beside it from the same pinned Node.js (target projects, docs/adr/0004).
#   docker compose up --build                                   # serve on http://localhost:8080
#   docker build --target export --output type=local,dest=out . # just the files, for Cloudflare Pages

# Same Node.js as .node-version (CI fails if they differ).
FROM node:26.8.1-alpine AS toolchain

FROM toolchain AS build
WORKDIR /site
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# Domain rules and copy parity run first: a broken invariant stops the image here.
# nginx applies _headers itself (locations.conf), so its copy of the files leaves the file out.
RUN npm test && npm run build \
 && node tools/docker/nginx-locations.mjs out/_headers > locations.conf \
 && cp -r out www && rm www/_headers

FROM scratch AS export
COPY --from=build /site/out /

# Node.js runs the service's TypeScript as it is: nothing to install or compile.
FROM toolchain AS projects
WORKDIR /service
COPY server/projects server/projects
COPY src/contexts/portfolio/model.ts src/contexts/portfolio/model.ts
COPY src/contexts/shared/invariant.ts src/contexts/shared/invariant.ts
# A new volume copies this folder's owner, which lets the service write to it without root.
RUN rm server/projects/*.test.ts && mkdir /data && chown node:node /data
ENV DATA_DIR=/data HOST=0.0.0.0 PORT=8081
VOLUME /data
USER node
EXPOSE 8081
HEALTHCHECK --interval=30s --start-interval=1s --start-period=20s --timeout=3s CMD wget -q -O /dev/null http://127.0.0.1:8081/api/health || exit 1
CMD ["node", "server/projects/main.ts"]

FROM nginxinc/nginx-unprivileged:1.30-alpine AS serve
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /site/locations.conf /etc/nginx/svaion/locations.conf
COPY --from=build /site/www /usr/share/nginx/html
RUN nginx -t
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s CMD wget -q -O /dev/null http://127.0.0.1:8080/ || exit 1
