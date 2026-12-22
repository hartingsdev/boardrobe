# Development

How to run, test and build Boardrobe from the source. How we work together is in [CONTRIBUTING.md](../CONTRIBUTING.md), the layers of the code in [AGENTS.md](../AGENTS.md#where-things-are).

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

`npm test` runs the unit tests and the browser tests one after the other. The browser tests use ports 4173 (app), 4174 (test sign-in service), 4176 (test page of the building blocks) and 4177 (app for the agent flow). `E2E_PORT_BASE` moves all of them together, so that several git worktrees can run the tests at the same time, each with its own base: `E2E_PORT_BASE=4273 npx playwright test` uses 4273, 4274, 4276 and 4277. Take steps of 10, so that the ranges do not overlap. One worktree still runs only once at a time, since its build and test data are shared. Two files cover acceptance: `tests/e2e/acceptance.spec.ts` (the whole journey, REST and MCP, two separate accounts, a server log with nothing confidential in it) and `tests/e2e/layout.spec.ts` (all pages, sheets and forms with 100 games, plus empty states, messages on fields and error pages at 320, 390, 768 and 1280 px, light and dark: no sideways scrolling, tap targets of at least 44 px, no axe violations of WCAG 2.1 A and AA). `LAYOUT_SCREENSHOTS=<folder>` also saves screenshots.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev`, `npm run dev:oidc`, `npm run dev:all` | Development server, test sign-in service, both together (`scripts/dev-all.ts`, `scripts/dev-oidc.ts`) |
| `npm run build`, `npm run preview` | Production build into `build/`, preview of it |
| `npm run check`, `npm run check:watch` | Types and Svelte |
| `npm run test:unit`, `npm run test:e2e`, `npm test`, `npm run test:e2e:setup` | Tests, see above |
| `npm run restore -- <folder>` | Restores a backup, see [operations](operations.md#restoring) (`scripts/restore.ts`) |
| `node scripts/render-icons.ts` | Regenerates `src/lib/assets/favicon.svg` and the icons in `static/icons/` from the theme colours |
| `node scripts/release.ts version\|notes …` | Release rules, only called by `.github/workflows/release.yml`, see [CONTRIBUTING](../CONTRIBUTING.md#releases) |

## Building and running

```sh
npm run build                                                # creates build/
PORT=5173 BODY_SIZE_LIMIT=11M node --env-file=.env build    # starts the server with the .env from above
```

`PORT` must match `ORIGIN`, otherwise sign-in fails: without the variable the server listens on 3000, but the template says `http://localhost:5173`. Stop `npm run dev` first, since it uses the same port; `npm run dev:oidc` has to be running.

`BODY_SIZE_LIMIT=11M` is needed too: without it the Node server only accepts requests up to 512 KB, and no picture over 512 KB can be uploaded (the server reports this at startup). The image sets it itself. `node build` does not read a `.env`; `--env-file` does.

There is a `Dockerfile` for production. Variables, volumes, reverse proxy, the daily backup, restoring (`npm run restore -- <folder>`), the requirements for the OIDC client and an example for authentik are in [`operations.md`](operations.md).

## Theme and building blocks for other projects

The interface has three separate layers:

1. **Theme** – `src/lib/ui/theme.css` (with `base.css`): colours, type, spacing and radii as CSS variables, light and dark following the system setting. All of the look comes from here. Caprasimo and Instrument Sans ship as packages; nothing is loaded from third-party servers.
2. **General building blocks** – `src/lib/ui/`: app shell, page bar, button, field, segmented control, toggle, token field, copy button, sheet, confirm dialog, full page, toast and empty state, plus small helpers (`motion.ts`, `suggestions.ts`, `early-submit.ts`). They know no board game terms and import nothing from `src/lib/texts/`, `src/lib/shared/`, `src/lib/games/` or `src/lib/server/`. The few words they say themselves (“Close”, “Back”) come from whoever uses them: call `setUiTexts` (`texts.ts`) once in the component around everything.
3. **Board game specific** – `src/lib/games/`: posters, game page, calendar, lists, forms. The types it shares with the server are in `src/lib/shared/`, its texts in `src/lib/texts/`.

For another project, copy `src/lib/ui/` and swap only `theme.css`; after changing the colours, `node scripts/render-icons.ts` regenerates the icons, and `app.html`, `src/error.html` (errors outside the pages) and the manifest need the same colours (`tests/unit/theme.test.ts` checks this). A test page with all the building blocks is in `tests/support/ui/` (`npx vite --config tests/support/ui/vite.config.ts --port 4176`).
