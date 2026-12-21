# Boardrobe

A small web app for your own board game collection, built for use on a phone. It keeps track of which games you have and where they are kept, shows each one as a drawn poster grouped by playing time, and knows the number of players, the complexity and the recommended player count. A play takes a few taps to log (Diary), one more notes how it went (great, okay or didn't fit, about that one play and not the game), and the Stats page shows what was played often, what has not been played for a long time and what has never reached the table. Every person has their own account; nobody else's data is visible anywhere.

You don't fill the collection by hand but with the help of an AI: it reads games from a photo of a shelf and creates them through the API. Sign-in works with any OpenID Connect provider. SvelteKit, SQLite, one container.

Operations are covered in [`docs/operations.md`](docs/operations.md), how we work together (including releases and versions) in [`CONTRIBUTING.md`](CONTRIBUTING.md), the layers of the code in [`AGENTS.md`](AGENTS.md#where-things-are). The original design of step 1 is kept as history in [`docs/superpowers/specs/`](docs/superpowers/specs/); see [`docs/README.md`](docs/README.md).

## Developing

Requires Node 24.

```sh
npm ci
npm run dev:all          # test sign-in service and app; the app runs on http://localhost:5173
```

No `.env` is needed for this. Ctrl+C ends both. The test service's sign-in page lists the users “anna” and “ben”, two separate accounts. Data and pictures are kept under `./data`. The development server does not make backups and does not clean up pictures.

To run the two separately, or the app with another sign-in service: copy `.env.example` to `.env`, fill in `SESSION_SECRET` (`openssl rand -base64 48`) and the three `OIDC_…` values, which `npm run dev:oidc` prints for the test service, and start `npm run dev` in a second terminal.

## Tests

```sh
npm run test:e2e:setup   # once: downloads the browser (Chromium) for Playwright
npm run check            # types and Svelte
npx vitest run           # unit tests
npx playwright test      # browser tests; builds the app and starts it, together with the test service, on fresh data
```

`npm test` runs the unit tests and the browser tests one after the other. The browser tests use ports 4173 (app), 4174 (test sign-in service), 4176 (test page of the building blocks) and 4177 (app for the agent flow). Two files cover acceptance: `tests/e2e/acceptance.spec.ts` (the whole journey, REST and MCP, two separate accounts, a server log with nothing confidential in it) and `tests/e2e/layout.spec.ts` (all pages, sheets and forms with 100 games, plus empty states, messages on fields and error pages at 320, 390, 768 and 1280 px, light and dark: no sideways scrolling, tap targets of at least 44 px, no axe violations of WCAG 2.1 A and AA). `LAYOUT_SCREENSHOTS=<folder>` also saves screenshots.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev`, `npm run dev:oidc`, `npm run dev:all` | Development server, test sign-in service, both together (`scripts/dev-all.ts`, `scripts/dev-oidc.ts`) |
| `npm run build`, `npm run preview` | Production build into `build/`, preview of it |
| `npm run check`, `npm run check:watch` | Types and Svelte |
| `npm run test:unit`, `npm run test:e2e`, `npm test`, `npm run test:e2e:setup` | Tests, see above |
| `npm run restore -- <folder>` | Restores a backup, see [operations](docs/operations.md#restoring) (`scripts/restore.ts`) |
| `node scripts/render-icons.ts` | Regenerates `src/lib/assets/favicon.svg` and the icons in `static/icons/` from the theme colours |
| `node scripts/release.ts version\|notes …` | Release rules, only called by `.github/workflows/release.yml`, see [CONTRIBUTING](CONTRIBUTING.md#releases) |

## Building and running

```sh
npm run build                                                # creates build/
PORT=5173 BODY_SIZE_LIMIT=11M node --env-file=.env build    # starts the server with the .env from above
```

`PORT` must match `ORIGIN`, otherwise sign-in fails: without the variable the server listens on 3000, but the template says `http://localhost:5173`. Stop `npm run dev` first, since it uses the same port; `npm run dev:oidc` has to be running.

`BODY_SIZE_LIMIT=11M` is needed too: without it the Node server only accepts requests up to 512 KB, and no picture over 512 KB can be uploaded (the server reports this at startup). The image sets it itself. `node build` does not read a `.env`; `--env-file` does.

There is a `Dockerfile` for production. Variables, volumes, reverse proxy, the daily backup, restoring (`npm run restore -- <folder>`), the requirements for the OIDC client and an example for authentik are in [`docs/operations.md`](docs/operations.md).

## Theme and building blocks for other projects

The interface has three separate layers:

1. **Theme** – `src/lib/ui/theme.css` (with `base.css`): colours, type, spacing and radii as CSS variables, light and dark following the system setting. All of the look comes from here. Caprasimo and Instrument Sans ship as packages; nothing is loaded from third-party servers.
2. **General building blocks** – `src/lib/ui/`: app shell, page bar, button, field, segmented control, toggle, token field, copy button, sheet, confirm dialog, full page, toast and empty state, plus small helpers (`motion.ts`, `suggestions.ts`, `early-submit.ts`). They know no board game terms and import nothing from `src/lib/games/` or `src/lib/server/`.
3. **Board game specific** – `src/lib/games/`: posters, game page, calendar, lists, forms.

For another project, copy `src/lib/ui/` and swap only `theme.css`; after changing the colours, `node scripts/render-icons.ts` regenerates the icons, and `app.html`, `src/error.html` (errors outside the pages) and the manifest need the same colours (`tests/unit/theme.test.ts` checks this). A test page with all the building blocks is in `tests/support/ui/` (`npx vite --config tests/support/ui/vite.config.ts --port 4176`).

## Connecting an AI

Two ways, both under `<ORIGIN>`, the public address of the app:

- **Claude (web, desktop, phone):** add a custom connector with the address `<ORIGIN>/mcp` and enter the client ID of the OIDC client, plus the secret if it has one (requirements in `docs/operations.md`). Sign-in goes through the same provider and the same account as in the browser. After that Claude calls the tool `check_connection`; it reports `ok: true`.
- **Personal key** for scripts and AI programs: create one under “My stuff” → “Connect agent” → “Your keys” (shown once, expiry, rotation and read-only keys are described in [operations](docs/operations.md#access-for-scripts-and-ai-programs)). It goes out as `Authorization: Bearer brb_…` to MCP (`<ORIGIN>/mcp`) and REST (`<ORIGIN>/api/v1/…`), for example `claude mcp add --transport http boardrobe <ORIGIN>/mcp --header "Authorization: Bearer brb_…"`.

REST requests that write need `Content-Type: application/json`, even without a body; the reason is in [operations](docs/operations.md#access-for-scripts-and-ai-programs).

The usual flow: send the AI a photo of the shelf; it creates the location with `create_location`, looks up your categories and tags with `list_categories` and `list_tags` and shows a dry run of `import_games` with the list, including estimated details, recommended player counts, categories and how long the rules take to explain; once you agree, it imports for real. Everything estimated is marked in the app until you confirm it with “Looks right”. Expansions are entries of their own at their game (`add_expansion`) and can be named when logging a play. Your own pictures can only be uploaded in the interface; over REST and MCP you only learn whether a game has one.

## License

Boardrobe is source-available under the [Functional Source License, Version 1.1, with the Apache 2.0 future license](LICENSE) (FSL-1.1-ALv2). In short: you may use, change and share it for any purpose except a competing commercial product or service, so running it for yourself, your family or your company is fine, and offering it to others as a hosted service is not. Changes and copies you pass on carry the same terms. Two years after a version is released, that version also becomes available under Apache 2.0. The text in [LICENSE](LICENSE) is what counts, not this summary.

The fonts in `static/fonts/` come with their own licences in [`static/licenses/`](static/licenses/). To report a security problem, see [SECURITY.md](SECURITY.md).

