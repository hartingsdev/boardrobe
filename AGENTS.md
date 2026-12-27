# Boardrobe: instructions for coding agents

Boardrobe is a private web app for board game collections, used mostly on a phone: games, locations, play diary and statistics, plus REST and MCP so that an AI can fill in the data. SvelteKit (Svelte 5), TypeScript, SQLite (better-sqlite3), one container.

Setup is in [docs/development.md](docs/development.md), working together in [CONTRIBUTING.md](CONTRIBUTING.md), operations in [docs/operations.md](docs/operations.md), the index of all documents in [docs/README.md](docs/README.md).

## Commands

Node 24.

```sh
npm run check                                  # types and Svelte
npx vitest run tests/unit/bearer.test.ts       # selected unit tests
npx playwright test tests/e2e/login.spec.ts    # selected browser tests; needs `npm run test:e2e:setup` once
```

**Locally, run only the tests the change needs:** `npm run check` for code, plus the test files that cover what you changed. GitHub runs the complete suite on every push, so do not run it locally as a routine. The complete suite makes sense locally only if a change can affect everything and you cannot narrow it down.

- Development: `npm run dev:all` starts the app on http://localhost:5173 together with the test sign-in service (users “anna” and “ben”).

Changes to documentation alone need no local test run.

## Where things are

| Path | Contents |
|---|---|
| `src/lib/server/domain/` | Rules and SQL for games, locations, players, plays, statistics, import and export |
| `src/lib/server/scope.ts` | Whose data a call is about, and with which right |
| `src/lib/server/operations.ts` | Input schemas and helpers that REST and MCP share |
| `src/lib/server/api.ts`, `src/routes/api/v1/` | REST interface |
| `src/lib/server/mcp.ts`, `src/routes/mcp/` | MCP tools and their access point |
| `src/lib/server/auth/` | OIDC sign-in, sessions, personal keys, links to a shelf, access tokens |
| `src/lib/server/config.ts` | All environment variables with checks and defaults (`src/env.ts` only lists them) |
| `src/lib/texts/` | Every text of the interface per language, errors included, and the formats for dates, numbers, lists and sorting |
| `src/lib/shared/` | What server and interface both need: types, limits, days, and the input schemas |
| `src/lib/ui/` | Theme and general building blocks |
| `src/lib/games/` | Everything in the interface that is about board games |
| `src/routes/(app)/` | Pages, all behind the sign-in |
| `src/routes/s/` | The shelf for people with a link, without a sign-in |
| `migrations/` | SQL migrations, applied in order at startup |
| `tests/unit/`, `tests/e2e/`, `tests/support/` | Vitest, Playwright, shared test helpers |

## Architecture

The layers depend in one direction only:

| Layer | May import from |
|---|---|
| `src/lib/texts/` | no other layer; the only package is `svelte` |
| `src/lib/shared/` | `texts/`; the only package is `zod`, because it runs on the server and in the browser |
| `src/lib/ui/` | no other layer |
| `src/lib/games/` | `shared/`, `texts/`, `ui/` |
| `src/lib/server/` | `shared/`, `texts/` |

None of them imports from `src/routes/` or from files directly in `src/lib/`; the routes may import from all of them. `tests/unit/layers.test.ts` checks this for every form of import. Code that server and interface both need goes to `shared/`; forms and drawing only the interface needs stay in `games/`. `texts/` is a layer of its own at the bottom, because the schemas, the domain logic and the interface all word something and a language should be in one place; `ui/` stays free of it and gets its few words through `src/lib/ui/texts.ts`.

## Rules

**Accounts and privacy**
- Every query for data of a person contains `account_id`. Other people's records give `not_found`, never `forbidden`.
- A function that touches data of an account takes `owner: Owner` (`src/lib/server/scope.ts`), never a plain id, and binds `accountOf(owner)`. Never spread or copy an `Owner`, never build one from parsed data, and do not use `any` in `src/lib/server/`: `accountOf` throws for everything that is not a real one. An `Owner` comes only from a session, a key or a token (`auth/session.ts`, `auth/keys.ts`); pages get it from `session(locals)`, REST and MCP from their context, tests from `testDb()` or `ownerOf`. Whether a key may write is still decided at the entrance (`write: true` in REST and MCP).
- `Owner` is the default and the only choice for everything that changes data or returns notes, plays, people, statistics or keys. A function that somebody with granted access may call as well says so with `Owner | GrantedReader`. `tests/unit/scope.test.ts` finds every declaration in `src/` that mentions `GrantedReader`, also in a new file, and fails until it is in the list `FOR_READERS`. The only `GrantedReader` is whoever opens a link to a shelf; only `readerForLink` (`auth/links.ts`) makes one with `readerOf`, beside the check of token and expiry. Such a function binds `sharedAccountOf(viewer)`; `accountOf` refuses a reader.
- What a visitor gets has its own list of columns (`domain/shared-games.ts`). Never load a whole game for them and leave something out later: the data of a page is sent to the browser. A new field stays private unless somebody decides otherwise.
- Everything below `/s/` ignores the session, sets no cookie and answers every link that does not work in the same way (`src/hooks.server.ts`). A route outside `(app)` is public: `tests/unit/hooks.test.ts` fails until it is in its list `OPEN`. Links are made and deleted only in the web interface, never over REST or MCP. The database has their secret as it is; only `listLinksWithToken` returns it, and only the page on which the owner copies links may call that. Expired links are deleted when an account lists or creates links, at startup and before the daily backup, never when somebody opens one: opening writes nothing about links (asking the provider about the owner, `auth/confirm.ts`, may store a new token).
- Each statement has its own condition on the account, even if the id was checked before: `WHERE id = ? AND account_id = ?`. Tables without that column go through their parent (`play_id IN (SELECT id FROM plays WHERE id = ? AND account_id = ?)`, `INSERT … SELECT … WHERE account_id = ?`). `tests/unit/account-queries.test.ts` reads every `prepare` and `exec` and says at the top what it refuses and what it cannot find; write the SQL as text right there or as a `const` in the same file. Ids that are only stored as a value are checked with `requireLocation` and its like.
- Logs contain no tokens, keys, names, titles or notes.
- Apart from the OIDC provider, the app sends no requests to other services. Fonts ship with the app.

**Sign-in**
- Only standard OpenID Connect. Nothing in the code is tailored to one provider; authentik appears only as an example in `docs/operations.md`.

**Data**
- Never change a migration that is already on `main`: the live database has applied it. Add a new file with the next number and test it with existing data (`tests/unit/migrations.test.ts`).
- The app holds real data. Never use the live app or its connector for tests.

**One rule, every way in**
- Business rules belong in `domain/`, so that pages, REST and MCP behave the same. A new field usually has to be added to all three, and to the export.
- The descriptions of the MCP tools are instructions for an AI. Keep them in step with the behaviour.

**Interface**
- Mobile first: no sideways scrolling from 320 px, tap targets of at least 44 px, WCAG AA contrast, usable with the keyboard, `prefers-reduced-motion` respected. `tests/e2e/layout.spec.ts` checks most of this.
- Colours, type, spacing and radii only through the CSS variables in `src/lib/ui/theme.css`.
- `src/lib/ui/` knows no board game terms and imports nothing from the other layers.
- Svelte 5 runes, no legacy syntax.

**Texts**
- No text in components, pages or logic: it belongs in the catalogue, in both languages (`src/lib/texts/en/`, `src/lib/texts/de/`). An entry is a text or a function with named values that returns a complete sentence; singular, plural and order are decided there. The type check reports an entry one language lacks.
- `tests/unit/leftover-texts.test.ts` reports what was left outside: words in the markup, in attributes that are shown, in `showToast(…)` and `join(…)`, and elsewhere in code strings with a capital letter or several words. A single word in lower case in a variable passes. `tests/e2e/german.spec.ts` reports every word on a page that is not in the German catalogue; a new page, sheet or empty state goes into its list.
- German: “du” for one person, “ihr” for the table, buttons in the infinitive, no form that assumes a man and no special characters for it. “Spiel” is the box, “Partie” a play, “Regal” the collection. Titles, names and places are never inflected (no “im {location}”).
- What `src/lib/ui/` says itself is in the area `ui` of the catalogue; a new word there also needs an entry in `UiTexts` (`src/lib/ui/texts.ts`).
- Components get the texts with `useTexts()`, code on the server from `event.locals` (`texts`, `language`), pure code as a parameter. The language belongs to a request, so never keep it or its texts in a variable of a module on the server.
- Errors are in `problems.ts` of each language. REST and MCP return the English sentence, so changing one there changes what programs get. An error is a code with values: `new DomainError('invalid', problem('titleTooLong', 200), 'title')`. `say(locals, …)` words it in the language of the request; `.message` is always the English sentence. `/api` and `/mcp` are English whatever the account or the browser asks for. The export, the log and the descriptions of the MCP tools are English and not in the catalogue.
- Behaviour never depends on a displayed text: compare codes and keys. `Intl` for display only in `src/lib/texts/formats.ts`.

**Tests**
- New behaviour and every fixed bug get a test. Check rejections too (other account, wrong input), not only the success case.
- `tests/unit/account-isolation.test.ts` calls every page, action, endpoint and tool with two accounts and fails when you add one, or a table, that it does not know. Add the new one to the lists at the top of that file (a table to `everything()`); an exception needs a reason.

## Language and style

- Code, comments, documentation and commit messages are in English; the interface is in English and German. Game titles and people's own entries can be in any language.
- The interface addresses the user as “you”, in plain words, and German people as “du”. An error message says what is wrong and, if possible, what to do.
- Comments explain why, not what.
- Match the formatting of the surrounding code (tabs, single quotes). There is no formatter in the project.

## Git and releases

- More than one person works here. Fetch before you start, work on a branch, and never rewrite history that has been pushed.
- Commit subjects follow the pattern `feat: …`, `fix: …`, `docs: …`, `test: …`, `ci: …`, `chore: …`; a `!` marks a breaking change.
- **Issue first.** Before building a new feature or a larger change, write the agreed proposal down as a GitHub issue (what it is for, what changes, when it is done) and wait for the go-ahead. The description of every pull request closes the issue it is about (“Closes #12”), so that its state is always right after the merge; if one issue takes several pull requests, the earlier ones say “Part of #12” and the last one closes it. Small fixes and changes to documentation do not need an issue.
- The issue and the pull request are in English and follow the templates in `.github/`.
- Every change goes through a pull request and is merged only once the tests are green. Small changes to documentation may go straight to `main`.
- Changes to sign-in, database migrations or privacy need the approval of the lead (`hartingsdev`) before the merge; the lead decides on their own changes alone. Everything else its author may merge.
- As an agent, do not push to `main` or merge unless the person you work for has said so.
- Use `gh` for everything on GitHub (issues, pull requests, CI), not the browser. After a push, watch the run with `gh pr checks --watch` or `gh run watch` and fix red CI before you report the work as done.
- Sign commits with the person's own SSH key from their agent (`SSH_AUTH_SOCK=$HOME/.ssh/wsl2-ssh-agent.sock`). Never create a key or switch agents; if signing fails, stop and say so.
- Several agents may work at once, each in its own git worktree. The development server uses 5173, the end-to-end tests 4173 to 4177. When several worktrees run the browser tests, give each its own `E2E_PORT_BASE` (see [docs/development.md](docs/development.md#tests)). Check that the ports are free before you start, and stop only servers you started yourself. When a parent session coordinates, it owns the merges; a child session builds in its worktree and opens the pull request.
- Every push runs the tests and builds the image as a trial (`.github/workflows/image.yml`). If a branch differs from `main` only in Markdown files (`scripts/docs-only.sh`; not those that go into the build or the image), both are skipped and the check “Tests” succeeds right away. On `main` only the push itself is compared: there a green “Tests” after a change to Markdown says nothing about the code before it, so look at the run of the last commit with code. `main` uploads nothing.
- **Releases** come from branches named `release/x.y` (`.github/workflows/release.yml`, steps in [CONTRIBUTING.md](CONTRIBUTING.md#releases)). Every push there becomes a version at once: creating the branch from `main` gives `x.y.0`, the next push `x.y.1`. Nobody sets tags by hand, and nothing on a release branch is ever rewritten.
- As an agent, never create a release branch or push to one unless the lead has said so for exactly this release.
- Every version needs notes for the page “What’s new” before its release branch is created or gets a push (`src/lib/texts/*/whats-new.ts`): short sentences for the people who use the app, in every language. `scripts/release.ts` refuses a version without them. Do not add them for changes nobody notices, but a version always needs at least one.
- A fix goes to `main` first and is then carried over with `git cherry-pick -x`. Release branches are never merged back. A patch contains no migration and no new required variable.
- Nothing is deployed automatically, the rollout is a separate step outside this repository. When you help with a rollout, call it live only after you have checked it from outside (DNS from several resolvers, certificate, health and sign-in page, read only), and warn that a new host name may be cached as missing on the person's network. Checks never use up one-time resources such as invitations or tokens.
- The repository uses Git's SHA-256 object format; some tools cannot read it yet.

## Never commit

- Secrets, `.env` files, or anything from `data/`.
- Real host names, addresses or e-mail addresses of the installation. Use `example.org` in documentation and tests.
