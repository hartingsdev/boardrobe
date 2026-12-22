<div align="center">

<img src="static/icons/icon-192.png" alt="" width="96">

# Boardrobe

**Your board game shelf, in your pocket.**

See what you own and where it is, find a game for tonight, and remember who won.

[![Latest release](https://img.shields.io/github/v/release/hartingsdev/boardrobe)](https://github.com/hartingsdev/boardrobe/releases/latest)
[![License: AGPL v3](https://img.shields.io/badge/license-AGPL--3.0-blue)](LICENSE)
[![Tests](https://github.com/hartingsdev/boardrobe/actions/workflows/image.yml/badge.svg?branch=main)](https://github.com/hartingsdev/boardrobe/actions/workflows/image.yml)

<p>
<img src="docs/screenshots/games.png" alt="The games page: a “What shall we play?” card, filters for players and time, and drawn posters grouped by playing time" width="200">
<img src="docs/screenshots/game.png" alt="One game with its poster, a button to log a play, players, playing time and complexity" width="200">
<img src="docs/screenshots/diary.png" alt="The diary: a month calendar with a poster on every day something was played, and the plays with their winners" width="200">
<img src="docs/screenshots/stats.png" alt="The statistics: the most played games" width="200">
</p>

</div>

Boardrobe is a small web app you host yourself. It is made for the phone, works in any browser and can be added to the home screen. Every person has their own collection, and nobody else can see it unless they share a link to their shelf.

## What you can do

| | |
|---|---|
| 🎲 **Your collection** | Every game gets a drawn poster (or your own photo). Games are grouped by playing time, with players, complexity, expansions, categories and tags. |
| 📍 **Where it is** | Keep track of games in several places: at home, at a friend's, in the holiday flat. |
| 🤔 **What shall we play?** | Say how many you are and how much time you have, and get one suggestion at a time. |
| 📅 **Play diary** | Log a play in a few taps: who was there, who won, how it went. |
| 📊 **Statistics** | What you play most, what has been waiting for a long time and what never reached the table. |
| 🔗 **Share your shelf** | Send a link and others see your games without an account, for a week, a month or until you delete it. Locations, plays, people and notes stay private. |
| 🤖 **AI fills it in** | Send a photo of your shelf to Claude or another AI and check what it found. No typing a hundred titles. |
| 🔒 **Yours** | Runs on your server, no tracking, no ads. Export everything as one file, daily backups included. |

The app speaks English and German. It follows your browser until you choose a language under “My stuff”. Light and dark follow your device, and it works with the keyboard and screen readers.

## Run it yourself

You need a server with Docker, a domain with HTTPS through a reverse proxy, and an OpenID Connect provider for signing in (for example authentik or Keycloak).

**1. Create `boardrobe.env`** with your values:

```sh
ORIGIN=https://games.example.org
OIDC_ISSUER=https://id.example.org/application/o/boardrobe/
OIDC_CLIENT_ID=<client ID from your provider>
OIDC_CLIENT_SECRET=<client secret from your provider>
BACKUP_DIR=/backup
```

At your provider, the redirect address of the client is `https://games.example.org/auth/callback`. Then add a random secret, once:

```sh
echo "SESSION_SECRET=$(openssl rand -base64 48)" >> boardrobe.env
```

**2. Start it:**

```sh
docker run -d --name boardrobe --restart unless-stopped \
  --env-file boardrobe.env \
  -p 127.0.0.1:3000:3000 \
  -v boardrobe-data:/data -v boardrobe-backup:/backup \
  ghcr.io/hartingsdev/boardrobe:1.1.0
```

**3. Point your reverse proxy** at port 3000 and open your address. Check the [newest version](https://github.com/hartingsdev/boardrobe/releases/latest) before you install; the image is built for x86-64.

The [operations guide](docs/operations.md) has the details: [Compose file](docs/operations.md#building-and-starting-the-image), [reverse proxy](docs/operations.md#reverse-proxy), [authentik example](docs/operations.md#example-authentik), [backups](docs/operations.md#volume-and-backup) and [updating](docs/operations.md#updating).

### Just want to look around?

With Node 24, this starts the app with a test sign-in on http://localhost:5173 (users “anna” and “ben”):

```sh
npm ci && npm run dev:all
```

## Connecting an AI

Two ways, both under `<ORIGIN>`, the public address of the app:

- **Claude (web, desktop, phone):** add a custom connector with the address `<ORIGIN>/mcp` and enter the client ID of the OIDC client, plus the secret if it has one (requirements in `docs/operations.md`). Sign-in goes through the same provider and the same account as in the browser. After that Claude calls the tool `check_connection`; it reports `ok: true`.
- **Personal key** for scripts and AI programs: create one under “My stuff” → “Connect agent” → “Your keys” (shown once, expiry, rotation and read-only keys are described in [operations](docs/operations.md#access-for-scripts-and-ai-programs)). It goes out as `Authorization: Bearer brb_…` to MCP (`<ORIGIN>/mcp`) and REST (`<ORIGIN>/api/v1/…`), for example `claude mcp add --transport http boardrobe <ORIGIN>/mcp --header "Authorization: Bearer brb_…"`.

REST requests that write need `Content-Type: application/json`, even without a body; the reason is in [operations](docs/operations.md#access-for-scripts-and-ai-programs).

The usual flow: send the AI a photo of the shelf; it creates the location with `create_location`, looks up your categories and tags with `list_categories` and `list_tags` and shows a dry run of `import_games` with the list, including estimated details, recommended player counts, categories and how long the rules take to explain; once you agree, it imports for real. Everything estimated is marked in the app until you confirm it with “Looks right”. Expansions are entries of their own at their game (`add_expansion`) and can be named when logging a play. Your own pictures can only be uploaded in the interface; over REST and MCP you only learn whether a game has one.

## Help and contributing

- Something broken or missing? [Open an issue](https://github.com/hartingsdev/boardrobe/issues/new/choose).
- A security problem? Please report it privately, see [SECURITY.md](SECURITY.md).
- Want to change the code? Start with [development](docs/development.md) and [CONTRIBUTING.md](CONTRIBUTING.md). More documents are listed in [docs](docs/README.md).

## License

Copyright (C) 2026 Boardrobe contributors. Boardrobe is free software under the [GNU Affero General Public License, version 3](LICENSE) (AGPL-3.0-only): you may use, change and share it, and everything you pass on, or offer to others over a network, has to stay under the same licence with its source available. The packages it uses and their licences are listed in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) (`npm run notices` updates it); the fonts in `static/fonts/` come with their own licences in [`static/licenses/`](static/licenses/).
