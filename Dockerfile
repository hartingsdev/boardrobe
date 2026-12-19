# Brettspiele: SvelteKit (adapter-node) mit SQLite in einem Container.
# Aufbau und Betrieb stehen in docs/betrieb.md.

# Alle Stufen gehen von derselben Basis aus, und das ist Absicht: better-sqlite3 bringt eine fertig
# gebaute Binärdatei mit (node_modules/better-sqlite3/prebuilds/), die zu libc und Architektur der
# Laufzeitumgebung passen muss. Bookworm hat glibc; eine musl-Basis (Alpine) würde eine andere
# Binärdatei brauchen als die, die hier installiert wird.
FROM node:24-bookworm-slim AS base
WORKDIR /app

# Nur die Pakete, die zur Laufzeit gebraucht werden. Installationsskripte bleiben aus: Sie sind für
# keines der Pakete nötig und würden je nach npm-Version unterschiedlich behandelt. Fehlt die
# Binärdatei von better-sqlite3 trotzdem, fällt das in der Laufzeitstufe beim Bauen auf.
FROM base AS prod-deps
COPY package.json package-lock.json .npmrc ./
RUN npm ci --omit=dev --ignore-scripts

# Alle Pakete, dazu der Bau nach build/.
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
    BACKUP_DIR=/data/backup
# ORIGIN, OIDC_ISSUER, OIDC_CLIENT_ID, OIDC_CLIENT_SECRET und SESSION_SECRET gibt es mit Absicht
# nicht als Standard: Ohne sie startet die App nicht (Fehlercode beim Start). PROTOCOL_HEADER und
# HOST_HEADER bleiben ungesetzt; mit ORIGIN legt allein ORIGIN die öffentliche Adresse fest.

# package.json braucht Node, um build/*.js als ES-Module zu lesen ("type": "module").
COPY package.json ./
# Die Anwendung gehört root und ist für den Laufzeitnutzer nur lesbar.
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=build /app/build ./build
# Für `npm run restore` (docs/betrieb.md): das Skript und die Migrationen, an deren Nummern es die
# Version der App erkennt. Es braucht sonst nur node_modules, und die Migrationen sind im Bau ohnehin
# eingebunden. Das Skript wird nur von Hand gestartet, nie vom Server.
COPY migrations ./migrations
COPY scripts/restore.ts ./scripts/restore.ts

# Bricht den Bau ab, wenn die Binärdatei von better-sqlite3 fehlt oder nicht zu dieser libc passt.
RUN node -e "const Database = require('better-sqlite3'); const db = new Database(':memory:'); db.prepare('SELECT 1').get(); db.close()"

# /data für Datenbank und Bilder, /backup als Ziel für ein getrennt eingehängtes Sicherungsverzeichnis.
# Beide gehören dem Nutzer node (uid 1000); ein benanntes Volume übernimmt das beim Anlegen.
RUN mkdir -p /data /backup && chown node:node /data /backup
VOLUME /data

USER node
EXPOSE 3000

# Eine fehlerhafte Konfiguration, ein fehlendes better-sqlite3 oder eine unbrauchbare Datenbank
# beenden die App schon beim Start. Der Healthcheck fängt, was danach ausfällt: /healthz fragt die
# Datenbank ab und antwortet sonst mit 503, also „unhealthy“. Node, weil das Image kein curl enthält.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch(`http://127.0.0.1:${process.env.PORT ?? 3000}/healthz`, { signal: AbortSignal.timeout(4000) }).then((response) => process.exit(response.ok ? 0 : 1), () => process.exit(1))"]

# Direkt node, nicht npm: SIGTERM erreicht den Server, der dann geordnet beendet (SHUTDOWN_TIMEOUT).
CMD ["node", "build"]
