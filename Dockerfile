# Boardrobe: SvelteKit (adapter-node) with SQLite in a container.
# Structure and operation are described in docs/operations.md.

# All stages start from the same base, and that is on purpose: better-sqlite3 ships a prebuilt
# binary (node_modules/better-sqlite3/prebuilds/), and sharp (own pictures) ships its libvips library
# in packages per platform (node_modules/@img/sharp-linux-x64 and
# @img/sharp-libvips-linux-x64, the -arm64 packages on arm64). Both have to match the libc and
# architecture of the runtime environment. Bookworm has glibc; a musl base (Alpine) would need
# different files from the ones installed here (npm picks them by the `libc` field of the packages).
# Pinned by digest: the same commit always builds on the same base. Dependabot proposes newer ones.
FROM node:24-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS base
WORKDIR /app

# Only the packages needed at runtime. Install scripts stay off: none of the packages needs them, and
# they would be handled differently depending on the npm version. The packages with the native files
# of sharp are optional dependencies, not scripts; npm installs them even with --ignore-scripts. If
# the binary of better-sqlite3 or of sharp is missing all the same, this shows up when building the
# runtime stage.
FROM base AS prod-deps
COPY package.json package-lock.json .npmrc ./
RUN npm ci --omit=dev --ignore-scripts

# All packages, plus the build into build/.
FROM base AS build
COPY package.json package-lock.json .npmrc ./
RUN npm ci --ignore-scripts
COPY . .
RUN npm run build

FROM base AS runtime
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000 \
    DATA_DIR=/data \
    BACKUP_DIR=/data/backup \
    BODY_SIZE_LIMIT=11M
# BODY_SIZE_LIMIT: The Node server has only one limit for all routes (default 512 KB). Own pictures
# may be up to 10 MB, so it is set to 11 MB. All routes except the picture of a game are still limited
# to 512 KB by the app itself (src/lib/server/body-limit.ts).
# ORIGIN, OIDC_ISSUER, OIDC_CLIENT_ID, OIDC_CLIENT_SECRET and SESSION_SECRET deliberately have no
# default: without them the app does not start (error code at startup). PROTOCOL_HEADER and
# HOST_HEADER stay unset; with ORIGIN set, ORIGIN alone determines the public address.

# Node needs package.json to read build/*.js as ES modules ("type": "module").
COPY package.json ./
# Whoever gets the image gets the licences with it.
COPY LICENSE THIRD-PARTY-NOTICES.md ./
# The application belongs to root and is read-only for the runtime user.
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=build /app/build ./build
# For `npm run restore` (docs/operations.md): the script and the migrations, whose numbers it uses to
# recognise the version of the app. Otherwise it only needs node_modules, and the migrations are
# bundled into the build anyway. The script is only ever started by hand, never by the server.
COPY migrations ./migrations
COPY scripts/restore.ts ./scripts/restore.ts

# Aborts the build if the binary of better-sqlite3 is missing or does not match this libc.
RUN node -e "const Database = require('better-sqlite3'); const db = new Database(':memory:'); db.prepare('SELECT 1').get(); db.close()"

# The same for sharp: it reads a JPEG, a PNG and a WebP and writes a WebP, just as the app does with
# an uploaded picture. Aborts the build if the library is missing or does not match this libc
# (tests/unit/dockerfile.test.ts also runs this line on the development machine).
RUN node -e "const sharp = require('sharp'); const make = (format) => sharp({ create: { width: 8, height: 8, channels: 3, background: '#c33' } })[format]().toBuffer(); (async () => { for (const format of ['jpeg', 'png', 'webp']) { const out = await sharp(await make(format)).resize(4).webp().toBuffer(); const meta = await sharp(out).metadata(); if (meta.format !== 'webp' || meta.width !== 4) throw new Error(format); } })().catch((error) => { console.error('sharp:', error.message); process.exit(1); })"

# /data for the database and pictures, /backup as the target for a separately mounted backup folder.
# Both belong to the user node (uid 1000); a named volume takes this over when it is created.
RUN mkdir -p /data /backup && chown node:node /data /backup
VOLUME /data

USER node
EXPOSE 3000

# Set by the workflows in .github/workflows: the version of a release, otherwise date and commit. This far down,
# so that a new number does not throw away the stages above from the build cache.
ARG APP_VERSION=development
ENV APP_VERSION=$APP_VERSION
LABEL org.opencontainers.image.version=$APP_VERSION
LABEL org.opencontainers.image.licenses=AGPL-3.0-only

# A faulty configuration, a missing better-sqlite3 or an unusable database end the app right at
# startup. The healthcheck catches what fails afterwards: /healthz queries the database and otherwise
# answers 503, so “unhealthy”. Node, because the image contains no curl.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch(`http://127.0.0.1:${process.env.PORT ?? 3000}/healthz`, { signal: AbortSignal.timeout(4000) }).then((response) => process.exit(response.ok ? 0 : 1), () => process.exit(1))"]

# Directly node, not npm: SIGTERM reaches the server, which then shuts down in an orderly way (SHUTDOWN_TIMEOUT).
CMD ["node", "build"]
