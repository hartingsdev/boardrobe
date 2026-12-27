# Operations

This guide is for you if you run the Boardrobe app on a server of your own. It runs as one container behind a reverse proxy that provides HTTPS. The data lives in a SQLite database on a volume. Sign-in works with any OpenID Connect provider (OIDC); authentik serves only as an example below.

All addresses in this document are placeholders: `games.example.org` for the app and `id.example.org` for the identity provider.

## Contents

- [Building and starting the image](#building-and-starting-the-image)
- [Environment variables](#environment-variables)
- [Volume and backup](#volume-and-backup)
- [Uploaded pictures](#uploaded-pictures)
- [Health check](#health-check)
- [Reverse proxy](#reverse-proxy)
- [Requirements for the OIDC client](#requirements-for-the-oidc-client)
- [Example: authentik](#example-authentik)
- [Access for scripts and AI programs](#access-for-scripts-and-ai-programs)
- [Shelves shared by link](#shelves-shared-by-link)
- [Ending a person's access](#ending-a-persons-access)
- [Updating](#updating)
- [When something doesn't work](#when-something-doesnt-work)

## Building and starting the image

The repository contains a multi-stage `Dockerfile` based on `node:24-bookworm-slim`. It builds the application, installs only the runtime packages and starts `node build` as the user `node` (uid 1000), not as root. The server listens on port 3000, and data lives under `/data`. The image has to run on a glibc base (Debian): `better-sqlite3` and `sharp` (for uploaded pictures) bring native files for each platform and libc.

```sh
docker build -t boardrobe .
docker run -d --name boardrobe --restart unless-stopped \
  --env-file boardrobe.env \
  -p 127.0.0.1:3000:3000 \
  -v boardrobe-data:/data \
  -v boardrobe-backup:/backup \
  boardrobe
```

As a Compose file:

```yaml
services:
  boardrobe:
    build: .
    restart: unless-stopped
    env_file: boardrobe.env
    ports:
      - 127.0.0.1:3000:3000
    volumes:
      - data:/data
      - backup:/backup
volumes:
  data:
  backup:
```

You create the file `boardrobe.env` from scratch. Do not copy `.env.example`: that template is meant for development, its paths (`./data`) override the paths of the image, and the container could not write there. For production, this block is enough, with the values in `<…>` replaced, plus the session secret from the command below it:

```sh
ORIGIN=https://games.example.org
DATA_DIR=/data
BACKUP_DIR=/backup
OIDC_ISSUER=https://id.example.org/application/o/boardrobe/
OIDC_CLIENT_ID=<Client ID from your identity provider>
OIDC_CLIENT_SECRET=<Client secret from your identity provider>
```

```sh
echo "SESSION_SECRET=$(openssl rand -base64 48)" >> boardrobe.env
```

Run the command only once, so that `SESSION_SECRET` appears in the file exactly once. More variables are listed in the next section. Write the values without quotation marks, because `docker run --env-file` does not evaluate them. `BACKUP_DIR=/backup` matches the second volume above; with only one volume, leave the line out, and `/data/backup` applies (see “Volume and backup”). Do not publish port 3000 to the network, only on `127.0.0.1` or in an internal Docker network; the reverse proxy is the only way in from outside.

### Ready-made image from the registry

Every version has an image of its own, `ghcr.io/<owner>/<repository>:<version>`. GitHub builds it from a release branch, after all tests and a trial start (`.github/workflows/release.yml`, see [CONTRIBUTING.md](../CONTRIBUTING.md#releases)). The release on GitHub names it with its digest, in the form that belongs in the Compose file:

```yaml
    image: ghcr.io/<owner>/<repository>:1.0.0@sha256:<digest>
```

Versions are never replaced. There are no moving tags such as `1.0` or `latest` on purpose: which version runs is decided here and not by the registry. This line replaces `build: .`. The images of Boardrobe itself are public (`ghcr.io/hartingsdev/boardrobe`). If you build from a private copy, its images are private too, and the server needs a one-off `docker login ghcr.io` with a token that may only read packages (`read:packages`). The build is for x86-64 (amd64); arm64 is untested.

## Environment variables

The app checks all variables at startup. If one is faulty, it does not start: the process ends with an error code, and the log names the faulty variables, never their values.

| Variable | Required | Default | Meaning |
|---|---|---|---|
| `ORIGIN` | yes | – | Public address of the app, for example `https://games.example.org`. Only scheme, host and, if needed, port, no path. It determines the redirect address for sign-in, the cookies, the protection against foreign forms and the address `<ORIGIN>/mcp`. |
| `DATA_DIR` | yes | `/data` (image) | Folder for the database `app.db` and the pictures. |
| `BACKUP_DIR` | yes | `/data/backup` (image) | Folder for the daily backups, see “Volume and backup”. The app creates it if it is missing. It must not be inside `DATA_DIR/images`. |
| `OIDC_ISSUER` | yes | – | Issuer of the identity provider. It has to be the same address as the `issuer` entry in the discovery document. If the address has a path, every character counts, including the trailing slash (`…/boardrobe/` is not `…/boardrobe`); with an address without a path it makes no difference. The tokens carry the `issuer` of the document unchanged in `iss`. The app reads everything else at `<OIDC_ISSUER>/.well-known/openid-configuration`. `https` is required; `http` is only allowed for `localhost` and `127.0.0.1`. |
| `OIDC_CLIENT_ID` | yes | – | Identifier of the OIDC client. |
| `OIDC_CLIENT_SECRET` | yes | – | Secret of the OIDC client. |
| `SESSION_SECRET` | yes | – | Signs the short-lived sign-in cookies. At least 32 characters, random, secret, for example from `openssl rand -base64 48`. The app rejects a placeholder that starts with `<`. If you change the value, only sign-ins in progress break off; existing sessions stay valid. |
| `MCP_AUDIENCES` | no | client ID and `<ORIGIN>/mcp` | Allowed recipients (`aud`) for access tokens from AI programs, comma-separated. If you set the variable, it replaces both default values. On the ID token, see “Requirements for the OIDC client”. With a separate client for AI programs, the list applies only to tokens from `OIDC_ISSUER`. |
| `MCP_OIDC_ISSUER` | no | – | Issuer of a separate client for AI programs, see “A separate client for Claude”. Same rules as for `OIDC_ISSUER`, but a different address. Only together with `MCP_OIDC_CLIENT_ID`. |
| `MCP_OIDC_CLIENT_ID` | no | – | Identifier of that client. Its access tokens must carry this value or `<ORIGIN>/mcp` as recipient (`aud`). The app needs no secret for it. |
| `MCP_ACCEPT_WEB_CLIENT` | no | `false` | Only matters with `MCP_OIDC_ISSUER`: with `true`, access tokens of the client from `OIDC_CLIENT_ID` stay valid as well. Meant for the switch-over. |

These variables apply to the Node server (adapter-node). The defaults of the image are meant for running behind a proxy:

| Variable | Default | Meaning |
|---|---|---|
| `HOST` | `0.0.0.0` (image) | Address the server listens on. Do not change it: the healthcheck in the image queries `127.0.0.1`. |
| `PORT` | `3000` (image) | Port of the server in the container. |
| `BODY_SIZE_LIMIT` | `11M` (image) | Largest request the Node server allows, for all routes together: uploaded pictures may be up to 10 MB, plus some headroom. The app itself limits all requests except uploading a picture to 512 KB (REST, MCP and forms); this value does not change that. Without the variable, the server's default of 512 KB applies, and no picture over 512 KB can be uploaded. If you set it lower than `10M`, larger pictures fail with the message that the picture is too large. If the variable is missing or too small, the log shows `Pictures: BODY_SIZE_LIMIT is missing …` or `Pictures: BODY_SIZE_LIMIT is too small …` at startup; the app runs anyway. |
| `SHUTDOWN_TIMEOUT` | not set (30 s) | How long the server waits for open requests when shutting down. `docker stop` waits only 10 seconds before it kills the container. |
| `ADDRESS_HEADER`, `XFF_DEPTH` | not set | Would read the visitor's address from a header such as `X-Forwarded-For`. The app does not need it so far; only set the variables if your proxy sets the header itself and does not pass it through from outside. |

Do not set `PROTOCOL_HEADER`, `HOST_HEADER` and `PORT_HEADER`. As long as `ORIGIN` is set, `ORIGIN` alone determines the public address, and the headers from outside are ignored. This way nobody can slip the app a different address through a forged `Host` or `X-Forwarded-Proto`. Without `ORIGIN` the server would derive the address from the headers; the app therefore requires `ORIGIN` in every case.

## Volume and backup

`/data` contains the database `app.db` with the auxiliary files `app.db-wal` and `app.db-shm`, and the pictures (see “Uploaded pictures”). Create a volume for it, otherwise the data is lost with the container. The volume has to be on a local file system, not on NFS or SMB, because SQLite works in WAL mode.

The process runs as uid 1000. A named Docker volume takes over the permissions from the image. With a mounted folder (bind mount) you set them yourself: `chown 1000:1000 /path/to/folder`.

`BACKUP_DIR` is the folder for the daily backups. The default `/data/backup` is on the same volume as the data. That protects against mistakes in the app, but not against losing the volume. So mount a second volume (`-v boardrobe-backup:/backup`, `BACKUP_DIR=/backup`), preferably on a different disk. The image creates `/backup` with the right permissions.

Do not copy the file `app.db` while the app is running, because part of the data is then still in `app.db-wal`. The backup of the app takes that into account.

### Daily backup

The app makes a backup every day at 04:00 Berlin time, including across the change between summer and winter time. If the time was missed, for example because the container was stopped, it makes up for the backup at the next start. Each backup is a folder named after the date:

```
/backup/2026-12-19/
├── app.db      the database, a single file
└── images/     the uploaded pictures (empty as long as there are none)
```

- **It is complete and consistent when read.** The database is copied with the backup function of SQLite, even while the app is writing, and then checked (`integrity_check`). The pictures are copied afterwards, so every picture that the database points to and that still exists is included. Temporary files of an upload (`.tmp-…`, see “Uploaded pictures”) stay out. Database and pictures are written to disk before the backup gets its name, and so are the folders, as far as the file system allows: some (network drives, some bind mounts) refuse that for folders, which does not count as an error. For files it does. If `images/` contains a link or a special file, the backup fails with `BackupUnsupportedEntry` instead of silently leaving it out; remove it, and the backup tries again every hour.
- **There is no such thing as half a backup.** It is built in the work folder `.in-progress-<id>` (the id is new for each process) and gets its name only when it is finished. If a second one runs on the same day, it replaces the first only once it has succeeded itself. The app clears away the leftovers of a crashed run once they are older than a day; it only touches folders whose name is exactly `.in-progress` or `.in-progress-` followed by eight hexadecimal characters. For this reason only **one** instance of the app may use the same `BACKUP_DIR`; two would run into each other's work folders.
- **The last 14 are kept.** After that the app deletes the oldest. It only deletes folders whose name is a calendar day (`YYYY-MM-DD`), and nothing after a failure; its own work folders (`.in-progress-…`, `.replaced-…`) are the exception. Anything else you put in `BACKUP_DIR` it leaves alone. If only the clean-up of old backups fails (because of permissions, say), that is in the log; the new backup counts as successful and is not repeated, and the next run clears up too.
- **Failures are in the log**, with the name of the error and without paths or contents, for example `Backup failed: Error ENOSPC. Next attempt within an hour.` It is repeated every hour until it succeeds. Successes report `Backup 2026-12-19 is finished.`
- **At startup the app checks `BACKUP_DIR`** and writes it to the log if something is wrong; the app keeps running anyway. If the folder is inside `DATA_DIR/images`, the backup would copy the pictures into themselves, and there are no backups until you change `BACKUP_DIR` and restart. If it is not writable (usually permissions: the process runs as uid 1000), it is retried every hour.

**Protect the backups like the database itself.** They contain all the data: games, notes, player names, plays, the hashes of the keys for AI and API (not the keys themselves) and the **links to a shelf, which work as long as they have not expired or been deleted**. Whoever can read a backup knows the whole household. **With a link in an old backup they can also open the shelf as it is today**, not only as it was then, until the link expires or is deleted. If a backup has got into the wrong hands, delete the links under “Share your shelf” and create new ones. The app creates its folders readable only by its own user (permissions `700`); do not pass them on, and encrypt them if they leave the server. The sign-ins (sessions) are not in them: after a restore everyone has to sign in again.

### Restoring

This works with the script `npm run restore -- <folder>`. It also runs in the image. You need no running app for it; the app even has to be stopped. The script

- checks the database of the backup (`integrity_check`) and rejects one that comes from a newer version of the app;
- **aborts if the target already contains data** (`app.db`, `app.db-wal`, `app.db-shm`, `app.db-journal` or files in `images/`) and never overwrites anything. The target is checked once more shortly before renaming, and the database is put in place with a link that never overwrites (where the file system has no hard links, such as FAT, with a new file of the same content, which likewise never overwrites). Once it is in place, a later error takes nothing away;
- **rejects a backup next to whose `app.db` there is a non-empty `app.db-wal` or `app.db-journal`.** A backup made by the app never contains that; otherwise the changes in it would silently be missing. The message says what you can do (open the database once with `sqlite3` so that they end up in `app.db`, or delete the file);
- **rejects a backup in whose `images/` there is a link or a special file**, and does not take over temporary files (`.tmp-…`);
- copies first into a work folder in the target and only then moves everything into place, so that half a restore never lies there;
- names at the end the number of games, plays and pictures, which you compare with your expectations (a picture counts once, not with its small copy), and ends with an error code on every failure.

The target is `DATA_DIR`. In the image that is `/data`. This is how you restore the backup of 2026-12-19:

```sh
docker stop boardrobe
docker run --rm \
  -v boardrobe-data:/data \
  -v boardrobe-backup:/backup \
  boardrobe npm run restore -- /backup/2026-12-19
docker start boardrobe
```

With Compose: `docker compose stop`, then `docker compose run --rm boardrobe npm run restore -- /backup/2026-12-19`, then `docker compose up -d`. The container for the restore is new and empty, only the volumes are the same; no second image is needed.

If a (broken) database is still in `/data`, the script refuses. Do not delete it, but put it aside:

```sh
docker run --rm -v boardrobe-data:/data boardrobe sh -c \
  'mkdir /data/broken && for f in app.db app.db-wal app.db-shm app.db-journal images; do [ -e /data/$f ] && mv /data/$f /data/broken/; done; ls /data'
```

The folder `broken` does not count as data; delete it only once the restored app is running. If `BACKUP_DIR` is at the default `/data/backup` inside `DATA_DIR`, the folder `backup` does not count as data either, and the script reads the backup from there.

Without Docker (development) you set `DATA_DIR` yourself: `DATA_DIR=./data npm run restore -- ./data/backup/2026-12-19`.

Afterwards check that `GET /healthz` reports `200` and that sign-in works; the games and plays must match the numbers the script named. The app applies missing migrations at startup, even on an older backup. The clean-up of orphaned pictures at startup (see “Uploaded pictures”) loses nothing in the process: it never deletes a picture that a game of the restored database points to, and the restored files count as new, so at the earliest after a day; only pictures of games that did not exist in this backup yet are left over.

Keys and links to a shelf are as they were at the time of the backup: one that was deleted since then **works again**, and one created since then is gone. Links that have expired in the meantime are deleted when the app starts. A backup contains the links themselves, so whoever has read it can open these again too. Tell the people who use the app to look at “Connect agent” and “Share your shelf”.

Moving the backups to another machine is something you take care of with your server infrastructure; the app does not do it.

## Uploaded pictures

A picture of your own can be uploaded for each game (in the game's form; on a phone also as a photo). It then takes the place of the drawn poster: small in the collection, large on the game's page. Over REST and MCP no picture can be uploaded yet; for a game they only give `hasImage` (yes or no), never the identifier of the picture.

- **What is accepted:** JPEG, PNG and WebP up to 10 MB and 50 megapixels. The app recognises the format from the content, not from the extension or the stated type; it rejects HEIC, SVG, GIF, TIFF and everything else. Of several pictures in one file only the first counts. Size and pixel count are checked before the picture is unpacked. **Above 25 megapixels** the app rejects PNG with interlace, progressive JPEG and anything with more than 8 bits per colour, with the message that the picture needs too much memory and should be saved smaller: the library has to hold such pictures completely in memory when shrinking them (see “Computing effort and memory”). Ordinary pictures are fine up to 50 megapixels.
- **What is stored:** two WebP files, 1200 and 160 pixels wide (smaller pictures are not enlarged), after rotating the shot. All metadata (location, camera, time, colour profiles) is dropped. The original is not kept.
- **Where:** `/data/images/<account number>/<id>-large.webp` and `…-small.webp`. The id is random and is stored in the database with the game (`games.image_id`). Every new picture gets a new id, and with it a new address: the browser may therefore keep a picture for as long as it likes (`Cache-Control: private, max-age=31536000, immutable`), and a replaced one appears immediately. The pictures are part of the backup (see “Daily backup”).
- **Who sees them:** the account the game belongs to (signed in in the browser), and whoever has a link to the shelf, as long as the link works and the game is not archived (small copy only, never kept in a cache, see “Shelves shared by link”). Every other account gets “does not exist” (404). The data export only says whether a game has a picture. On sign-out the app tells the browser to empty its cache (`Clear-Site-Data: "cache"`), so that no pictures are left on a shared device. This is a request, not a promise: not every browser follows it (the header, or the value `"cache"` in particular, is not implemented everywhere, and older browsers ignore it), and on addresses without HTTPS it only applies to `localhost`. Where it has no effect, the pictures stay in the browser's cache until it discards them; anyone who wants to look at them there needs access to the device, not to the app. On a device that others use, open the app in a private window. In which browsers it works has not been checked here.
- **Deleting and archiving:** Whoever deletes a game deletes its picture files too, after the database has been changed. Archived games keep their picture.
- **Replacing:** The app first writes the new files under a temporary name, renames them, then changes the database and afterwards deletes the old ones. A crash in between leaves at most files that nothing points to. At startup the app deletes such files once they are older than a day. It only touches files with its own names under `images/<account number>/`, nothing else; folders of accounts that do not exist in the database stay, and if the database knows no game at all (newly created, reset), nothing happens. The log says `Pictures: 3 orphaned files removed.`
- **Computing effort and memory:** Only **one** picture is converted at a time; up to ten more wait (each holds up to 10 MB in memory), and each one beyond that gets “503” with the message that a lot of pictures are being processed right now and to try again in a minute. Measured on the development machine (extra memory of the conversion, only one picture at a time):

  | Picture | Time | Extra memory |
  |---|---|---|
  | JPEG, 49 megapixels | 0.1 s | 15 MB |
  | PNG without interlace, 49 megapixels | 0.2 s | 47 MB |
  | PNG without interlace, 8 bit with transparency (RGBA), 25 megapixels | 0.3 s | 72 MB |
  | PNG without interlace, 8 bit with transparency (RGBA), 49 megapixels | 0.4 s | 83 MB |
  | lossy WebP, 25 and 49 megapixels | 0.2 s | 22 and 23 MB |
  | lossy WebP with transparency, 25 megapixels | 0.4 s | 68 MB |
  | lossy WebP with transparency, 49 megapixels | 0.4 s | 105 MB |
  | lossless WebP, 25 megapixels (with and without transparency) | 0.2 s | 102 to 105 MB |
  | lossless WebP, 49 megapixels (with and without transparency; heaviest ordinary case) | 0.3 s | 196 MB |
  | PNG, 16 bit, 49 megapixels (**is rejected**; measured without the limit) | 0.6 s | 87 MB |
  | progressive JPEG, 25 megapixels (largest allowed) | 0.2 s | 91 MB |
  | PNG with interlace, 25 megapixels (largest allowed) | 0.3 s | 97 MB |
  | PNG with interlace, 16 bit, with transparency, 25 megapixels (heaviest allowed case) | 0.7 s | 254 MB |
  | the same at 49 megapixels (**is rejected**; measured without the limit) | 1.3 s | 465 MB |

  The rows for PNG with transparency and for WebP were added by a measurement on 2026-12-19, each in a fresh process and with the same steps as the app (repeated, they varied by 2 MB). The result: none of these pictures is heavier than the heaviest allowed case, and the limit for interlace, progressive and 16 bit needs no counterpart for WebP. Lossless WebP needs the most, 196 MB at 49 megapixels: the library allocates the whole picture at 4 bytes per pixel (49 megapixels are 196 MB). The memory therefore depends on pixel count and format, not on the content; the test pictures were smooth gradients.

  Plan **at least 768 MB of memory** for the container, preferably 1 GB: the app itself used about 100 MB at idle, a heavy picture adds up to 260 MB, and the waiting uploads (up to 100 MB) and the backup need room. With less, the system may kill the container on a heavy picture (`OOMKilled` in `docker inspect`); Docker then restarts it, and the picture is not saved.
- **Size of requests:** The Node server has only one limit for all routes (`BODY_SIZE_LIMIT`, `11M` in the image). The app itself limits all requests other than uploading a picture to 512 KB. Your reverse proxy has to let pictures through too (see “Reverse proxy”).

## Health check

At startup the app opens configuration and database and applies missing migrations. If that fails, the server does not start at all: the process ends immediately with an error code, and the log names the reason. For the configuration, those are the names of the faulty variables, never their values. With `restart: unless-stopped`, Docker then restarts the container again and again; `docker ps` shows `Restarting`, and `docker logs boardrobe` shows the message.

`GET /healthz` answers `200` and `{"ok":true}` if the database responds, otherwise `503` and `{"ok":false}`. That only happens if the database fails only during operation, for example because the volume disappears. The reason is then in the log. The query needs no sign-in and gives no details.

The image has a healthcheck on it (`docker ps` shows `healthy` or `unhealthy`). It uses `node`, because the image contains no `curl`. If the native library `better-sqlite3` or `sharp` is missing, even the build of the image aborts (two lines in the `Dockerfile`; the one for `sharp` reads a JPEG, a PNG and a WebP and writes a WebP), and a server without them does not start.

## Reverse proxy

The proxy serves `ORIGIN` over HTTPS and passes everything on to the container:

- **HTTPS with a valid certificate.** Claude connects only over HTTPS. With an `https` `ORIGIN` the session cookie carries the prefix `__Host-` and `Secure`. The browser only accepts it over HTTPS; if the proxy serves over `http` anyway, sign-in fails. TLS ends at the proxy; from the proxy to the container it goes unencrypted over `127.0.0.1` or an internal network.
- **Pass all paths through**, especially `/mcp`, `/.well-known/oauth-protected-resource/` and `/auth/`. Do not put a sign-in of your own in front of `/mcp` and `/.well-known/` (basic auth, forward auth, SSO protection of the proxy): Claude cannot get through it, and the app checks access itself. Only `/healthz` may you restrict as you like.
- **Reachable from the internet** if you want to use Claude. Claude connects from the cloud to `<ORIGIN>/mcp`. The identity provider must then be reachable from there too.
- **Size of requests:** Allow at least 11 MB, because pictures up to 10 MB are uploaded (nginx: `client_max_body_size 11m;`; nginx's default is 1 MB, and then every larger picture fails with “413”). This applies to the whole server; you do not need a second limit just for `/games/<number>/image`: the app itself limits all other requests to 512 KB. The limit of the Node server is described above under `BODY_SIZE_LIMIT`.
- **Time limits and buffers:** The app answers with ordinary JSON, without websockets and without event streams. The usual time limits (60 seconds) are enough, and you need no special settings against buffering.
- **Access log:** The address of a shared shelf (`/s/…`) contains the secret of the link, and access logs contain the address. Switch the log off for these paths or shorten the address, as in the example, and see “Shelves shared by link”.
- **Headers:** You may set `Host` and `X-Forwarded-*`; the app does not evaluate them (see `ORIGIN`).

- **Response headers:** Set `Content-Security-Policy: frame-ancestors 'none'` and `X-Content-Type-Options: nosniff` as in the example; the app never sends the first and sends the second only for pictures. With nginx, note: if a `location` has an `add_header` of its own, those from `server` no longer apply there.

Example for nginx:

```nginx
server {
    listen 443 ssl;
    server_name games.example.org;
    # ssl_certificate and ssl_certificate_key as for your other sites

    client_max_body_size 11m;

    # No other site may frame the app, and the browser does not guess file types.
    add_header Content-Security-Policy "frame-ancestors 'none'" always;
    add_header X-Content-Type-Options "nosniff" always;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    # Shared shelves: the address is the secret, so it goes into no log.
    # nginx also writes it into the error log when the app cannot be reached.
    location /s/ {
        access_log off;
        error_log /dev/null;
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

## Requirements for the OIDC client

The app knows no particular provider. Any service that meets these points will do:

1. **Standard OpenID Connect with discovery.** At `<OIDC_ISSUER>/.well-known/openid-configuration` there is a document whose `issuer` matches `OIDC_ISSUER` exactly. It names the authorization endpoint, the token endpoint and `jwks_uri`. The addresses are `https` (except locally during development).
2. **One client for web and Claude, or a separate one for Claude** (see “A separate client for Claude”). An account belongs to issuer (`iss`) and person (`sub`). Each installation has exactly one provider.
3. **Confidential client** (with a secret) that authenticates at the token endpoint with `client_secret_basic`. That is the method from RFC 6749 and possible with every provider. The app does not need automatic registration of clients (Dynamic Client Registration).
4. **Redirect addresses**, entered exactly like this:
   - `<ORIGIN>/auth/callback` for sign-in in the browser
   - `https://claude.ai/api/mcp/auth_callback` for Claude
5. **Authorization code flow with PKCE (S256)**, `state` and `nonce`.
6. **Scopes `openid` and `offline_access`.** `offline_access` gives a refresh token: Claude needs it so that the connection does not break off after a short time, and the app needs it to end access together with the account (see “When an account is disabled”).
7. **Access tokens as JWT.** The app checks signature, issuer, recipient and expiry itself using the `jwks_uri`; it does not ask the provider on every request. It cannot check opaque tokens. The token contains `iss` (exactly as in the discovery document), `sub`, `aud` and `exp`.
8. **Signature with RS256** (or another asymmetric method such as ES256 or EdDSA). The app rejects `none` and HMAC methods such as HS256, because someone without the provider's key could also produce them.
9. **The same `sub` in ID token and access token.** Otherwise one person ends up with two accounts.
10. **Recipient (`aud`):** The access token carries the client ID or the address `<ORIGIN>/mcp`, or a value from `MCP_AUDIENCES`.

**Note on the ID token:** The app tells access tokens from ID tokens by `typ: at+jwt` (RFC 9068) and by the absence of `at_hash`. It rejects an ID token with `at_hash`. An ID token without `at_hash` that carries the same recipient as allowed (usually the client ID) cannot be told apart from an access token and is accepted as well. The ID token from a sign-in then also opens `/mcp`. If your provider allows it, issue access tokens with a recipient of their own, for example `<ORIGIN>/mcp`, and set `MCP_AUDIENCES` to just that. That replaces both default values (client ID and `<ORIGIN>/mcp`); after that an ID token with the client ID as recipient no longer counts, but neither does any access token with the client ID as recipient.

If your provider does not meet point 7, sign-in in the browser still works. AI programs then access the app with personal keys (created under “My stuff” → “Connect agent”) instead of through Claude's sign-in.

In Claude you add a custom connector with the address `<ORIGIN>/mcp` and enter the client ID in the advanced settings, plus the secret if the client has one. After that Claude calls the tool `check_connection`. It must report `ok: true`, and for the same account as in the browser.

### A separate client for Claude

With a single client, everyone who sets up the connector in Claude needs the secret of the app. A second client at the same provider avoids that:

- **Client:** public (no secret) with PKCE, the only redirect address is `https://claude.ai/api/mcp/auth_callback`. In Claude, people enter only the client ID and leave the secret blank. According to [Anthropic's documentation](https://claude.com/docs/connectors/building/authentication) Claude then uses the client as a public one. If the provider insists on a secret, give this client one of its own.
- **App:** set `MCP_OIDC_ISSUER` and `MCP_OIDC_CLIENT_ID`. The metadata of `/mcp` then names this issuer. Issuer, keys and recipient are always checked as a pair, so a token of one client does not pass as one of the other.
- **Same account:** a token from `MCP_OIDC_ISSUER` belongs to the account with the same `sub` at `OIDC_ISSUER`. **This is only safe if both clients are at the same provider and `sub` means the same person in both.** Never enter the issuer of another provider here: whoever can choose a `sub` there could open other people's accounts.
- **Access:** restrict the second client to the same people as the first.
- **Scripts:** the rules for access tokens also apply to the REST interface. Personal keys (`brb_…`) are not affected.

For an installation that is already connected to Claude: first start the app with `MCP_ACCEPT_WEB_CLIENT=true`, then remove the connector in Claude and add it again with the new client ID. Once `check_connection` works, remove the variable, remove Claude's redirect address from the first client and renew its secret (at the provider and in `OIDC_CLIENT_SECRET`). There is no database migration, and existing accounts stay as they are.

## When an account is disabled

A session lasts 30 days and a key may have no end. So that neither outlives the account, the app keeps the refresh token of the last sign-in, encrypted with a key from `SESSION_SECRET`, and asks the provider with it when a session or a key is used and the last answer is older than 15 minutes.

- **The provider refuses** (`invalid_grant`): the sessions end and the keys stop until the person signs in again. A disabled account cannot.
- **The provider does not answer:** access stays, and the app asks again after a minute.
- **A refresh token that expires**, for example after the app was off for longer than it lasts, has the same effect as a refusal: one sign-in, and keys and links work again.
- **No refresh token at sign-in:** access does not end with the account. The log warns at every such sign-in.

Removing somebody from the people who may use the app is not the same as disabling the account: whether the refresh token is refused then depends on the provider. A link to a shelf does not work while the account of its owner is refused; opening it asks like a session does. So that a refresh token does not expire while somebody is away, the app also asks about every account once a day. After an update from a version without this check, everybody signs in once, and keys stop until then.

## Example: authentik

This is how you set up the client in authentik. The names of the fields come from the English interface and may differ a little depending on the version.

1. **Create the application:** Applications → Applications → Create with Provider. Name, for example, “Boardrobe”, slug `boardrobe`. As the provider type choose **OAuth2/OpenID Provider**.
2. **Configure the provider:**
   - **Client type:** `Confidential`.
   - **Client ID** and **Client Secret:** after saving, copy them into `OIDC_CLIENT_ID` and `OIDC_CLIENT_SECRET`.
   - **Redirect URIs/Origins:** two entries in mode *Strict*, exactly `https://games.example.org/auth/callback` and `https://claude.ai/api/mcp/auth_callback`.
   - **Signing Key:** an RSA key, for example the bundled “authentik Self-signed Certificate”. That gives RS256. Without a key, authentik signs with HS256 and the client secret, and the app rejects such tokens.
   - **Scopes:** `openid` and `offline_access` (the mappings “authentik default OAuth Mapping: OpenID 'openid'” and “…'offline_access'”). The app needs no further scopes such as `profile` or `email` and does not read them.
   - **Subject mode** and **Issuer mode:** leave the defaults (Hashed User ID, issuer per application). Do not change the subject mode later, because otherwise everyone gets a new account.
3. **Restrict access:** Under *Policy / Group / User Bindings*, bind the application to the people or groups who may use it.
4. **Configure the app:** The issuer is shown in the provider's overview under *OpenID Configuration Issuer*, with a slash at the end in authentik:

   ```
   OIDC_ISSUER=https://id.example.org/application/o/boardrobe/
   OIDC_CLIENT_ID=<Client ID from authentik>
   OIDC_CLIENT_SECRET=<Client Secret from authentik>
   ```

5. **Check:** Open the provider's *OpenID Configuration URL*. `issuer` must match `OIDC_ISSUER`, `id_token_signing_alg_values_supported` must contain `RS256`, and `jwks_uri` must be reachable.

authentik issues access tokens as JWT and names the client ID as the recipient; that works with the default values of `MCP_AUDIENCES` without further settings. The ID token carries the same client ID, see the note above. If you set `MCP_AUDIENCES`, the client ID drops out as a default: the app then rejects authentik's access tokens unless the client ID is in the list.

For the separate client for Claude, create a second application with its own provider, for example with the slug `boardrobe-claude`: **Client type** `Public`, only the redirect address of Claude, and otherwise the same signing key, scopes, subject mode and bindings as the first. With the default subject mode (Hashed User ID), `sub` is the same in both applications. The first provider then needs only the redirect address of the app.

```
MCP_OIDC_ISSUER=https://id.example.org/application/o/boardrobe-claude/
MCP_OIDC_CLIENT_ID=<Client ID of the second provider>
```

## Access for scripts and AI programs

Under “My stuff” → “Connect agent” → “Your keys”, each person creates keys (`brb_…`); they are shown once, can be revoked, and can be created read-only if you like. With a key, scripts reach the REST interface at `<ORIGIN>/api/v1/…` and AI programs the MCP access `<ORIGIN>/mcp`, both with the header `Authorization: Bearer brb_…`. The session cookie of the web interface never suffices there.

A key works for 30 days, 90 days (the suggestion), a year, until a day of your choice or without an end. The last day counts in full, in the time zone Europe/Berlin. Keys from versions before 1.0 have no end until they are rotated. “Rotate” gives a key a new secret and a new end, and name and rights stay; the old secret stops working at once. An expired key and a replaced secret get `401` with the message that the key has expired or been replaced. Keys can only be created, rotated and revoked in the web interface, not over REST or MCP. The same goes for links to a shelf: no key and no AI program can make data public.

**REST requests that write need `Content-Type: application/json`, even without a body.** For POST, PUT, PATCH and DELETE without this header (or with a form type such as `application/x-www-form-urlencoded`), SvelteKit answers `403` with the text `Cross-site POST form submissions are forbidden`, before the app checks the key: that is its protection against forms from other sites, and a request without a content type looks like a form to it. It is not the key's fault. Example:

```sh
curl -X POST https://games.example.org/api/v1/games/12/archive \
  -H "Authorization: Bearer $API_KEY" \
  -H "Content-Type: application/json"
```

**Searching by title:** `GET /api/v1/games?text=…` returns the games whose title contains the text. If there are none, it returns those with a similar title, best match first: typing mistakes, accents, punctuation and the order of the words then do not matter, and “&”, “and” and “und” are the same. A text of more than 200 characters finds exact matches only, and one of more than 4,000 nothing at all. The answer says which of the two it is, next to `games`: `"onlySimilar": true` means that no title contains the text and that every game in the list may be a different one, so a script must not change it without checking. `false` means exact matches, or none of either kind. Without `text` the field is missing. Whether a title contains the text is decided among all games on the shelf (with `archived=true`: in the archive), before the other filters; if they hide the only exact match, the list is empty. MCP says the same in the answer of `search_games`.

Read requests (GET) do not need the header. The same goes for the reverse proxy: it must not remove `Content-Type` and `Authorization`.

## Shelves shared by link

Under “My stuff” → “Share your shelf”, each person can create links (`<ORIGIN>/s/…`) that show their shelf **to anybody who has the link, without an account**. This is the only part of the app that shows data without a sign-in.

- **What visitors get:** of each game on the shelf its title, player count, playing time, the player counts it is best and not great with, and its poster or the small copy of its picture; and a name at the top if the person entered one for the link. Not locations, archived games, plays, people, notes, categories, tags, statistics or anything about the account. Visitors cannot change anything.
- **How long:** 7 days, 30 days (the suggestion) or without an end. The last day counts in full, in the time zone Europe/Berlin. Deleting a link ends it at once, for the pictures too. A page that is already open stays on the screen until it is loaded again. An account can have 20 links.
- **Expired links are deleted** by themselves: those of an account when it looks at or creates links, those of everybody when the app starts and before each daily backup (the log then says `Links: 2 expired links deleted.`). Opening an expired link changes nothing in the database.
- **The secret:** 256 random bits in the address. The database has the link itself (table `share_links`), unlike keys, so that its owner can copy or share it again at any time under “Share your shelf”. Whoever can read the database can therefore open these links, but could read the games there anyway. For backups, see “Daily backup”. Links are not in the data export, and they can be neither read, created nor deleted over REST or MCP.
- **Not usable:** expired, deleted, incomplete and invented links all give the same page with status 404, so that nobody learns whether a link ever existed.
- **Search engines and other sites:** the pages, data and pictures below `/s/`, and the page for links that do not work, have `X-Robots-Tag: noindex, nofollow`, `Referrer-Policy: no-referrer` and `Cache-Control: private, no-store`. They set no cookie and ignore an existing session. Do not put a cache in front that disregards `Cache-Control`. A few answers come from SvelteKit before the app sees the request and lack these headers: the redirect (308) for a slash after the address of a picture, the refusal (403) of writing requests, and unreadable requests (400). They contain neither the secret nor anything of the shelf.
- **Logs:** the app never logs the address. **Your reverse proxy probably does:** whoever reads its access log can open the shelf as long as the link works. Switch logging off for `/s/` (example under “Reverse proxy”) or replace the part after `/s/` before it is written, also in anything that collects logs or statistics in front of the app. If addresses have already been logged, delete these entries, or the links concerned.
- **Closing it altogether:** if you do not want shared shelves on your installation, let the proxy answer everything below `/s/` with 404. The links in the app can then still be created but lead nowhere.

## Ending a person's access

The identity provider decides who may use the app. If you take someone's access away there, they cannot sign in again. **That does not end what already exists:** their session in the browser is valid for up to 30 days after the last sign-in, their keys for AI and API are valid until they expire or someone revokes them, and links to their shelf work until they expire or are deleted. You do that by hand, without stopping the app:

1. First block the person at the identity provider and end their sessions and refresh tokens there too, otherwise they (or Claude on their behalf) sign in again right away. An access token that Claude already has stays valid until it expires; the identity provider determines the lifetime. Only carry on after that.
2. Find the number of their account. The app knows no names, only the identifier at the identity provider (`sub`); the date and the number of games help you match it up:

   ```sh
   docker exec boardrobe node -e '
     const db = require("better-sqlite3")(process.env.DATA_DIR + "/app.db", { fileMustExist: true });
     console.table(db.prepare("SELECT id AS account, sub, created_at AS created, (SELECT count(*) FROM games WHERE account_id = accounts.id) AS games FROM accounts").all());
   '
   ```

3. Choose one of the two ways. The `2` at the end stands for the account number.

**Only end the access.** This deletes the sessions, the keys and the links to the shelf, and the data stays. If the person may sign in again later, they find everything there and create new keys and links.

```sh
docker exec boardrobe node -e '
  const id = Number(process.argv[1]);
  const db = require("better-sqlite3")(process.env.DATA_DIR + "/app.db", { fileMustExist: true });
  console.log("Sessions deleted:", db.prepare("DELETE FROM sessions WHERE account_id = ?").run(id).changes);
  console.log("Keys deleted:", db.prepare("DELETE FROM api_keys WHERE account_id = ?").run(id).changes);
  console.log("Links deleted:", db.prepare("DELETE FROM share_links WHERE account_id = ?").run(id).changes);
' 2
```

**Delete the account with all its data.** This irrevocably deletes this person's games, locations, players, plays and uploaded pictures too. Check the number carefully and make a backup first (see “Updating”).

```sh
docker exec boardrobe node -e '
  const id = Number(process.argv[1]);
  const db = require("better-sqlite3")(process.env.DATA_DIR + "/app.db", { fileMustExist: true });
  db.pragma("foreign_keys = ON");
  const { changes } = db.prepare("DELETE FROM accounts WHERE id = ?").run(id);
  if (changes) require("node:fs").rmSync(process.env.DATA_DIR + "/images/" + id, { recursive: true, force: true });
  console.log(changes ? "Account " + id + " has been deleted." : "That account does not exist.");
' 2
```

Use this command and not a `DELETE` with the program `sqlite3`: that respects the references between the tables only after `PRAGMA foreign_keys = ON`, otherwise the data is left behind without an account. Only the command deletes the pictures too; the app itself never touches folders of accounts that no longer exist. With an access token that is still valid, the next call would create a new, empty account; so look at the list from step 2 once more later.

The data, the hashes of the keys and the links stay in the backups until the backups are deleted (the app keeps the last 14; you delete your own yourself). If you restore one of them, the keys and links apply again: repeat this step then.

With Compose, it is `docker compose exec boardrobe node -e …` each time.

## Updating

Which version is running is in the log at startup (`Boardrobe 1.0.0, database version 8`), at the bottom of “My stuff” and in the label `org.opencontainers.image.version` of the image. `/healthz` does not name it, because it is public.

- **Only the last number changes** (`1.0.0` to `1.0.1`): fixes only, no migration. The previous version of the same line still starts afterwards.
- **Any other change:** read the notes of all versions in between. Always update to the **newest** version of the line you want, because an older one can lack a fix that you already have.

Make a backup **immediately before starting a new version**. Do not rely on the backup that the app makes up for at startup: it only runs after the migrations and already contains the new state. Going back to the old version is only possible with a backup from before, because an older version does not start on a database that a newer one has already migrated, and `npm run restore` does not accept a backup from a newer version.

1. Make the backup while the old version is still running:

   ```sh
   docker exec boardrobe node -e '
     const { cpSync, existsSync, mkdirSync } = require("node:fs");
     const Database = require("better-sqlite3");
     const { DATA_DIR, BACKUP_DIR } = process.env;
     const target = BACKUP_DIR + "/before-update-" + new Date().toISOString().slice(0, 19).replaceAll(":", "-");
     mkdirSync(target, { recursive: true, mode: 0o700 });
     new Database(DATA_DIR + "/app.db", { fileMustExist: true }).backup(target + "/app.db").then(() => {
       const copy = new Database(target + "/app.db");
       copy.pragma("journal_mode = DELETE");
       copy.exec("DELETE FROM sessions; VACUUM");
       if (copy.pragma("integrity_check", { simple: true }) !== "ok") throw new Error("The copy is damaged.");
       copy.close();
       if (existsSync(DATA_DIR + "/images")) cpSync(DATA_DIR + "/images", target + "/images", { recursive: true });
       console.log("Backup finished: " + target);
     });
   '
   ```

   Only carry on if `Backup finished: …` appears at the end. The folder can be put back with `npm run restore` like a daily backup. The app never deletes it; clear it away yourself once the new version is running.
2. With the ready-made image: enter the line from the release and run `docker compose up -d`. If you build it yourself: `docker compose build --build-arg APP_VERSION=1.0.1`, then `docker compose up -d`.
3. The app applies missing database migrations at startup. Each one runs in a transaction of its own; if one fails, the app does not start (the process ends with an error code) and the error is in the log.
4. An older version no longer starts on the migrated database, but ends with an error code. If you want to go back, restore the backup from step 1 with the old version (see “Restoring”).

## When something doesn't work

| Observation | Possible cause |
|---|---|
| The container keeps restarting (`Restarting`) | The server aborts at startup: a variable is missing or faulty, `/data` is not writable (permissions for uid 1000), the database is damaged, a migration fails or `better-sqlite3` cannot be loaded. `docker logs boardrobe` names the reason. |
| The log says `The database comes from a newer version of the app …` | You started an older version on a database that a newer one has already migrated; the message names both versions. Start the newer version, or restore the backup from before the update with the older one. |
| `/healthz` answers with 503 | The database no longer responds during operation, for example because the volume is gone. The log names the reason. |
| The log says `Backup: BACKUP_DIR lies in DATA_DIR/images …` | `BACKUP_DIR` points into the folder of the pictures. Choose a different folder (for example `/backup` or `/data/backup`) and restart; until then there are no backups. |
| The log says `Backup: BACKUP_DIR cannot be written to …` or `Backup failed: Error EACCES` | Permissions: the process runs as uid 1000 and has to be allowed to write in `BACKUP_DIR`. With a bind mount, `chown 1000:1000 /path/to/folder` helps. The app tries again every hour. |
| The log says `Backup failed: Error ENOSPC` | The disk of `BACKUP_DIR` is full. Make room; the app tries again every hour. |
| The log says `Backup failed: BackupUnsupportedEntry` | In `DATA_DIR/images` there is a link or a special file (neither file nor folder). Remove it; the backup tries again every hour. |
| The log says `Backup: clearing away old backups failed` | The new backup is finished; an old one could not be deleted, usually because of permissions in `BACKUP_DIR`. Fix the permissions; the next run clears up too. |
| `npm run restore` reports a non-empty `app.db-wal` or `app.db-journal` | The backup does not come from the app or was copied incompletely. Follow the message (open it once with `sqlite3` or delete the file). |
| `npm run restore` reports that the target already contains data | The script overwrites nothing. Put `app.db*` and `images/` in the target aside, see “Restoring”. |
| A picture cannot be uploaded; the message says it is too large although it is under 10 MB | A limit on the way is lower than 11 MB: `BODY_SIZE_LIMIT` (without the variable 512 KB applies; the image sets `11M`) or the limit of the proxy (nginx: `client_max_body_size 11m;`). |
| The log says `Pictures: BODY_SIZE_LIMIT is missing` or `Pictures: BODY_SIZE_LIMIT is too small` | The limit of the Node server is not enough for pictures up to 10 MB. Set `BODY_SIZE_LIMIT=11M` (the image does it by itself) and restart. |
| A picture cannot be uploaded; the message says it needs too much memory | The picture has interlace, is a progressive JPEG or has 16 bit, and is over 25 megapixels. Saving it smaller (25 megapixels at most) is enough. |
| A picture cannot be uploaded; the message says a lot of pictures are being processed right now (503) | Ten pictures are already waiting. Waiting a minute helps. |
| The container is killed (`OOMKilled`) when someone uploads a picture | Too little memory, see “Uploaded pictures”: at least 768 MB. |
| The log says `Pictures: a file could not be deleted (…)` or `Pictures: clearing up failed` | Permissions in `/data/images`: the process runs as uid 1000 and has to be allowed to write and delete there. The files stay where they are; the next clean-up at startup deletes them after a day, provided no game points to them. |
| Sign-in reports `The sign-in service is unavailable right now.` | `OIDC_ISSUER` is wrong, the discovery document names a different `issuer` (with a path, the trailing slash too), or the container cannot reach the provider. A wrong client secret shows up this way too. |
| Sign-in goes round in circles or breaks off after the provider | `ORIGIN` does not match the address in the browser, the redirect address is not registered at the provider, or the browser gets the page without HTTPS. |
| Claude reports 401 with `invalid_token` | The access token is not a JWT, is signed with HS256 or has a different recipient from the one in `MCP_AUDIENCES`. With `MCP_OIDC_ISSUER`: the connector still uses the first client. |
| A script gets `403` with `Cross-site … form submissions are forbidden` on POST, PUT, PATCH or DELETE | The header `Content-Type: application/json` is missing, even for requests without a body, see “Access for scripts and AI programs”. |
| A person has two accounts | `sub` or `iss` differ between web and Claude, for example because a second client is not entered as `MCP_OIDC_ISSUER`, or because the subject mode was changed. |
