> **Historical document.** It predates later features such as German i18n and key expiry. See [README](../../../README.md) and [docs/operations.md](../../operations.md) for the current state.

> Originally written in German under the working title “Brettspiele”.

# Boardrobe Step 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A mobile web app in which each account maintains its own board games, locations and plays, operable through the interface, REST and MCP.

**Architecture:** One SvelteKit application. All business rules live in `src/lib/server/domain/` as functions with the signature `(db, accountId, …)`; interface, REST and MCP are thin adapters on top. SQLite holds the data, pictures sit next to it as files.

**Tech Stack:** TypeScript, SvelteKit with `adapter-node`, better-sqlite3 (SQL without an ORM), zod, openid-client, jose, `@modelcontextprotocol/sdk`, sharp, Vitest, Playwright, `oidc-provider` (test and development only).

**Spec:** `docs/superpowers/specs/2026-12-18-boardrobe-step-1-design.md`. Look: `docs/design/poster.html` (take over the values, code only after Tasks 17 to 19). Earlier tasks still describe the superseded look with boxes and shelves; Tasks 17 to 19 take precedence.

## Global Constraints

- Node 24. Scaffold with `npx sv create`; keep the versions of Svelte, Vite and TypeScript resolved in the process, commit the lockfile.
- Interface and error messages in English (German until the rename to Boardrobe), addressing the user as “you”, identifiers in code in English.
- Every query contains `account_id`. Records of others yield `not_found`, never `forbidden`.
- No sideways scrolling from 320 px, tap targets at least 44 px, contrast WCAG AA, keyboard operation, respect `prefers-reduced-motion`.
- Breaks at 720 px and 1100 px, as in the table in the design.
- Colours, type, spacing and radii only through CSS variables from `src/lib/ui/theme.css`.
- `src/lib/ui/` contains no board game terms and imports nothing from `src/lib/games/` or `src/lib/server/`.
- Logs without tokens, names and notes.
- Sign-in only through standard OpenID Connect: everything needed comes from `OIDC_ISSUER` and its discovery document. No code, no variable and no interface text is tailored to a provider. authentik is only the first installation and appears exclusively in `docs/operations.md`.
- No requests to foreign services at runtime except the OIDC provider. Type is shipped with the app.
- No access to other projects under `~/projects`. Changes to authentik or the server only with the explicit approval of the client.

## Decisions of this plan

Points the design leaves open:

1. **One OIDC client for web and Claude**, with two redirect addresses. With separate clients, providers can deliver different issuers or `sub` values, and the same person would get two accounts. There is exactly one provider per installation. For Claude it has to issue access tokens as JWT; otherwise web sign-in works, and AI programs use keys.
2. **Dropped on 2026-12-19** (BGG is not connected, see Task 15). Originally: **BGG and AI:** As long as `BGG_AI_ALLOWED` is not `true`, MCP and REST return neither BGG values nor BGG search hits. REST is included because an AI can access through it too. The AI may set an identifier. The design names the search for hits by the AI and the prohibition at the same time; the prohibition takes precedence.
3. **Archived games** keep their location. If it is deleted, they stay without a location, and only then does restoring require a new one.
4. **Main location** is initially the one created first, after its deletion the oldest remaining one.
5. **Players with plays** can be renamed but not deleted.
6. **Rank:** “rank 3 of 16” counts only games with at least one play.

## Review Focus

1. Titles with umlauts or extra spaces (“FLÜGELSCHLAG”, “Flügelschlag ”) count as a duplicate in the import. → Task 8
2. Shortly after midnight in Germany, “today” is the new day, even if the server runs in UTC. → Task 6
3. Tapping “Log a play” twice, or a retry on a bad network, yields exactly one play. → Task 6
4. If the session expires while a form is open, the input is kept after sign-in. → Task 12
5. A phone photo in an unsupported format (HEIC) yields an understandable message, and the previous picture stays. → Task 14

## Files

```
migrations/0001_init.sql, 0002_…      versioned schema
src/hooks.server.ts                   load session, protect the pages
src/lib/server/config.ts              environment variables
src/lib/server/db.ts                  open, migrations
src/lib/server/auth/{oidc,session,bearer,keys}.ts
src/lib/server/domain/{errors,locations,players,games,plays,stats,import,export}.ts
src/lib/server/{bgg,images,backup}.ts
src/lib/server/mcp.ts                 tools
src/lib/games/{types,effective,shelves,rating,motifs}.ts   pure logic, also in the browser
src/lib/games/*.svelte                box, shelf, details, forms
src/lib/ui/                           theme and general building blocks
src/routes/(app)/{games,diary,stats,more}/
src/routes/{auth,api/v1,mcp,healthz,.well-known}/
tests/{unit,e2e,support}/
```

---

### Task 1: Scaffold, configuration and database

**Files:** Create: project scaffold in the repo root, `src/lib/server/config.ts`, `src/lib/server/db.ts`, `migrations/0001_init.sql`, `src/routes/healthz/+server.ts`, `.env.example`, `tests/support/db.ts`. Test: `tests/unit/config.test.ts`, `tests/unit/db.test.ts`

**Interfaces – Produces:**
```ts
interface Config { origin: URL; dataDir: string; oidcIssuer: URL; oidcClientId: string; oidcClientSecret: string;
  mcpAudiences: string[]; sessionSecret: string; bggToken: string | null; bggAiAllowed: boolean; backupDir: string }
loadConfig(env: Record<string, string | undefined>): Config   // throws Error naming all missing variables
openDb(path: string): Database                                // WAL, foreign_keys=ON, migrated
testDb(): { db: Database; a: number; b: number }              // two accounts, in memory
```
Variables: `ORIGIN`, `DATA_DIR`, `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`, `MCP_AUDIENCES` (comma-separated, default: client ID), `SESSION_SECRET` (at least 32 characters), `BGG_TOKEN`, `BGG_AI_ALLOWED`, `BACKUP_DIR`.

Schema, all times as ISO text in UTC:
```sql
accounts(id PK, issuer, sub, created_at, main_location_id NULL→locations ON DELETE SET NULL, UNIQUE(issuer,sub))
sessions(token_hash PK, account_id, expires_at)
api_keys(id PK, account_id, name, key_hash UNIQUE, read_only, created_at, last_used_at NULL)
locations(id PK, account_id, name, name_key, created_at, UNIQUE(account_id,name_key))
players(id PK, account_id, name, name_key, UNIQUE(account_id,name_key))
games(id PK, account_id, title, title_key, location_id NULL→locations, min_players, max_players, min_minutes, max_minutes,
  complexity CHECK IN('light','medium','heavy'), tags JSON DEFAULT '[]', estimated JSON DEFAULT '[]', note, color CHECK 1..6,
  played_before NULL|0|1, bgg_id, image_id, archived_at, created_at, CHECK(archived_at IS NOT NULL OR location_id IS NOT NULL))
plays(id PK, account_id, game_id→games, played_on, location_id NULL→locations ON DELETE SET NULL, location_name NULL, note,
  request_id, created_at, UNIQUE(account_id,request_id))
play_players(play_id→plays ON DELETE CASCADE, player_id→players, PK(play_id,player_id))
bgg_data(bgg_id PK, name, min_players, max_players, min_minutes, max_minutes, average_weight, votes JSON, fetched_at)
```
`locations.name_key`, `players.name_key` and `games.title_key` are produced everywhere by `textKey(s)` from `src/lib/games/types.ts`: NFKC, collapse and trim whitespace, `toLocaleLowerCase('en')`.

- [ ] **Step 1:** Create the scaffold (SvelteKit minimal, TypeScript, Vitest, Playwright), add `adapter-node`. `npm run check` and `npm run build` run without errors.
- [ ] **Step 2:** Write failing tests:
  - `loadConfig({})` throws, the message contains `ORIGIN`, `OIDC_ISSUER` and `SESSION_SECRET`.
  - `openDb` twice on the same file: the second call does not change `PRAGMA user_version`.
  - A faulty migration leaves neither tables nor a new `user_version`.
  - `textKey('  FLÜGEL  schlag ') === 'flügel schlag'`.
- [ ] **Step 3:** `npx vitest run tests/unit` → FAIL (modules missing).
- [ ] **Step 4:** Implement. Migrations by number, each in one transaction, state in `user_version`. `GET /healthz` checks `SELECT 1` and answers `200 {"ok":true}`, otherwise `503 {"ok":false}`.
- [ ] **Step 5:** Tests → PASS. Commit `feat: Scaffold, configuration and database`.

### Task 2: Sign-in and accounts

**Files:** Create: `src/lib/server/auth/oidc.ts`, `src/lib/server/auth/session.ts`, `src/hooks.server.ts`, `src/routes/auth/{login,callback,logout}/+server.ts`, `tests/support/oidc.ts`, `scripts/dev-oidc.ts`. Test: `tests/unit/session.test.ts`, `tests/e2e/login.spec.ts`

**Interfaces – Consumes:** `Config`, `openDb`. **Produces:**
```ts
accountFor(db, issuer: string, sub: string): number          // creates one if needed
createSession(db, accountId: number, now: Date): string      // 32 random bytes base64url, stored as SHA-256
accountForSession(db, token: string, now: Date): number | null
deleteSession(db, token: string): void
event.locals.accountId: number | null
startOidc(port: number, users: string[]): Promise<{ issuer: string; stop(): Promise<void> }>  // test service
```

- [ ] **Step 1:** Failing tests:
  - `accountFor` returns the same ID for the same `(issuer, sub)`, a different one for the same `sub` with another issuer.
  - A session is valid after 29 days, no longer after 30 days; no longer after `deleteSession`; the plain text is not in the DB.
  - Browser test: `/games` redirects to sign-in and afterwards back to `/games`; after signing out, `/games` redirects to sign-in again.
  - `/auth/login?next=https://evil.example` leads to `/games` after sign-in.
  - Callback with a wrong `state` yields 400 and no session.
- [ ] **Step 2:** Run the tests → FAIL.
- [ ] **Step 3:** Implement: authorization code with PKCE, `state` and `nonce`, scope `openid`. The intermediate state lives for 10 minutes in a cookie signed with `SESSION_SECRET`. Session cookie `HttpOnly`, `SameSite=Lax`, `Secure` with HTTPS, 30 days. `next` only if it begins with exactly one `/`. `hooks.server.ts` protects everything under `(app)`; `/auth`, `/healthz`, `/api`, `/mcp` and `/.well-known` regulate their access themselves. `npm run dev:oidc` starts the test service with two users.
- [ ] **Step 4:** Tests → PASS. Commit `feat: Sign-in through OpenID Connect`.

### Task 3: Access for AI and smallest MCP server

**Files:** Create: `src/lib/server/auth/keys.ts`, `src/lib/server/auth/bearer.ts`, `src/lib/server/mcp.ts`, `src/routes/mcp/+server.ts`, `src/routes/.well-known/oauth-protected-resource/[...path]/+server.ts`. Test: `tests/unit/bearer.test.ts`, `tests/e2e/mcp-auth.spec.ts`

**Interfaces – Consumes:** `accountFor`. **Produces:**
```ts
interface Caller { accountId: number; readOnly: boolean }
createKey(db, accountId, name: string, readOnly: boolean): { id: number; secret: string }  // "brb_" + 32 bytes base64url
listKeys(db, accountId): { id; name; readOnly; createdAt; lastUsedAt }[]
revokeKey(db, accountId, id): void
authenticateBearer(db, config, header: string | null): Promise<Caller | null>
buildMcpServer(db, config, caller: Caller): McpServer
```

- [ ] **Step 1:** Failing tests for `authenticateBearer`:
  - A valid key yields its account; revoked, unknown or empty yields `null`; `key_hash` does not contain the secret.
  - A valid JWT from the test service yields the same account as the web sign-in. Wrong issuer, wrong recipient, expired, foreign signature and `alg: none` each yield `null`.
  - A token that cannot be read as a JWT yields `null`, no server error.
  - `POST /mcp` without a token: 401 with `WWW-Authenticate: Bearer resource_metadata="<ORIGIN>/.well-known/oauth-protected-resource/mcp"`.
  - This document contains `resource: "<ORIGIN>/mcp"` and `authorization_servers: ["<OIDC_ISSUER>"]`.
  - An MCP client with a key sees `check_connection`; the call yields `{ ok: true, canWrite: true }`, with a read-only key `canWrite: false`.
- [ ] **Step 2:** Tests → FAIL.
- [ ] **Step 3:** Implement. JWT check with jose against the JWKS from discovery, `aud` has to be in `mcpAudiences`. MCP stateless over Streamable HTTP, one server per request. Check the `Origin` header: if it is missing or matches `ORIGIN` or `https://claude.ai`, allow, otherwise 403.
- [ ] **Step 4:** Tests → PASS. Commit `feat: MCP access with OAuth and keys`.

### Task 4: Container and connection test with Claude

**Files:** Create: `Dockerfile`, `.dockerignore`, `docs/operations.md`

- [ ] **Step 1:** Multi-stage image on a Node 24 base, user without root rights, volume `/data`, port 3000, healthcheck on `/healthz`. There is no Docker on the development machine: check the build in an environment with Docker, otherwise report it as open. As a substitute, `npm run build && node build` with the variables set must deliver `200` on `/healthz`.
- [ ] **Step 2:** `docs/operations.md` describes variables, volume and the requirements for any OIDC client, plus authentik as an example: confidential, access token as JWT, scopes `openid offline_access`, RS256 signature, redirect addresses `<ORIGIN>/auth/callback` and `https://claude.ai/api/mcp/auth_callback`.
- [ ] **Step 3:** Commit `feat: Container and operations guide`.
- [ ] **Step 4 – only with the client:** Ask for the address and reachability of authentik, obtain approval for the rollout. Then enter the connector `<ORIGIN>/mcp` with client ID and secret in Claude and call `check_connection` in the web and phone apps. Expected: `ok: true` and the same account as in the web. Record the result in `docs/operations.md`.

If the address is still missing, carry on with Task 5 and keep the test as open. If the test fails, ask the client; the way through keys and Claude Code remains.

### Task 5: Locations, players and games

**Files:** Create: `src/lib/games/types.ts`, `src/lib/server/domain/{errors,locations,players,games}.ts`. Test: `tests/unit/{locations,players,games}.test.ts`

**Interfaces – Produces:**
```ts
class DomainError extends Error { code: 'not_found' | 'invalid' | 'conflict'; field?: string }
type Complexity = 'light' | 'medium' | 'heavy'
type Estimable = 'minPlayers' | 'maxPlayers' | 'minMinutes' | 'maxMinutes' | 'complexity' | 'tags'
interface GameInput { title: string; locationId: number; minPlayers?, maxPlayers?, minMinutes?, maxMinutes?: number | null;
  complexity?: Complexity | null; tags?: string[]; note?: string | null; color?: number | null;
  playedBefore?: boolean | null; bggId?: number | null; estimated?: Estimable[] }
interface Game extends Required<Omit<GameInput,'locationId'>> { id: number; locationId: number | null; imageId: string | null; archivedAt: string | null }
gameInputSchema: ZodType<GameInput>       // shared by form, REST, MCP, import
listLocations(db, acc): { id; name; isMain; gameCount }[]
createLocation(db, acc, name): number; renameLocation(db, acc, id, name); setMainLocation(db, acc, id); deleteLocation(db, acc, id)
listPlayers(db, acc): { id; name }[]; createPlayer(db, acc, name): number; renamePlayer(db, acc, id, name); deletePlayer(db, acc, id)
createGame(db, acc, input: GameInput): Game; getGame(db, acc, id): Game
searchGames(db, acc, q: { text?; locationId?; players?; maxMinutes?; complexity?; tag?; archived? }): Game[]
updateGame(db, acc, id, patch: Partial<GameInput>): Game
setPlayedBefore(db, acc, ids: number[], value: boolean | null): number      // up to 200, all or nothing
archiveGame(db, acc, id); restoreGame(db, acc, id, locationId?: number); deleteGame(db, acc, id)
```

Limits: titles and names 1–200 characters, players 1–99, minutes 1–6000, note up to 2000 characters, up to 20 tags of 40 characters each.

- [ ] **Step 1:** Failing tests:
  - Account `b` gets `not_found` from every function given an ID of `a`, also from `createGame` with a location of `a`.
  - `minPlayers: 5, maxPlayers: 2` yields `invalid` with `field: 'maxPlayers'`, likewise for minutes; also if a patch changes only one side.
  - Locations “Home” and “HOME ” yield `conflict`.
  - `updateGame` with `{ maxPlayers: 4 }` removes `maxPlayers` from `estimated`, other marks stay; with `{ maxPlayers: 4, estimated: ['maxPlayers'] }` it stays.
  - `setPlayedBefore` with a foreign ID yields `not_found` and changes no game.
  - Deleting a game with a play yields `conflict`, without a play it succeeds.
  - Deleting a location with a game yields `conflict`; with only an archived game it succeeds, its `locationId` is then `null`, and `restoreGame` without a location yields `invalid`.
  - The first location is the main location; after its deletion the oldest other one.
- [ ] **Step 2:** Tests → FAIL. **Step 3:** Implement. **Step 4:** Tests → PASS.
- [ ] **Step 5:** Commit `feat: Games, locations and players`.

### Task 6: Plays and stats

**Files:** Create: `src/lib/server/domain/{plays,stats}.ts`. Test: `tests/unit/{plays,stats}.test.ts`

**Interfaces – Produces:**
```ts
todayInBerlin(now: Date): string                              // YYYY-MM-DD
interface PlayInput { gameId: number; playedOn?: string; locationId?: number | null; playerIds?: number[]; newPlayers?: string[]; note?: string | null; requestId?: string }
interface Play { id; game: { id; title }; playedOn: string; locationName: string | null; players: { id; name }[]; note: string | null }
createPlay(db, acc, input: PlayInput, now: Date): Play
listPlays(db, acc, q: { gameId?: number; from?: string; to?: string; limit?: number }): Play[]   // newest first
updatePlay(db, acc, id, patch: Partial<PlayInput>): Play; deletePlay(db, acc, id)
statistics(db, acc, today: string): { mostPlayed: { game; count; rank }[]; longestAgo: { game; lastPlayed; days; rank }[]; neverPlayed: Game[]; noPlayYet: Game[] }
gameRank(db, acc, gameId): { rank: number; of: number; count: number } | null
```

- [ ] **Step 1:** Failing tests:
  - `todayInBerlin(new Date('2026-12-18T23:30:00Z')) === '2026-12-19'`, `new Date('2026-07-01T22:30:00Z')` yields `2026-07-02`.
  - Without date and location, today and the location of the game apply; `locationId: null` stays empty.
  - Two `createPlay` with the same `requestId` yield the same ID and one row; without `requestId` two.
  - `playedOn: '2026-02-30'` is `invalid`, a date after today likewise.
  - `newPlayers: ['anna']` uses the existing “Anna”.
  - Moving the game does not change `locationName` of old plays; after deleting the location the name stays.
  - Play counts 5, 3, 3, 1 yield the ranks 1, 2, 2, 4.
  - Archived games appear only in `mostPlayed`. `neverPlayed` contains only `playedBefore === false`, `noPlayYet` the rest without a play.
- [ ] **Step 2:** Tests → FAIL. **Step 3:** Implement. **Step 4:** Tests → PASS.
- [ ] **Step 5:** Commit `feat: Diary and stats`.

### Task 7: Shelves, filters and recommendation

**Files:** Create: `src/lib/games/{effective,rating,shelves}.ts`. Test: `tests/unit/shelves.test.ts`

**Interfaces – Produces (pure, without a database):**
```ts
type Votes = Record<string, { best: number; recommended: number; notRecommended: number }>   // keys "1".."n", "4+"
interface BggValues { minPlayers; maxPlayers; minMinutes; maxMinutes; averageWeight: number | null; votes: Votes }
type Source = 'own' | 'bgg' | 'estimate' | null
effective(game: Game, bgg: BggValues | null): { minPlayers; maxPlayers; minMinutes; maxMinutes; complexity; source: Record<Estimable, Source> }
rating(votes: Votes | null, players: number): 'best' | 'recommended' | 'not' | null
bestWith(votes: Votes | null): number[]
interface ShelfGame { game: Game; eff: ReturnType<typeof effective>; votes: Votes | null }
buildShelves(games: ShelfGame[], f: { text: string; players: number | null; minutes: number | null; locationId: number | null }):
  { key: 'short' | 'medium' | 'long' | 'unknown'; title: string; games: ShelfGame[] }[]    // empty shelves are dropped
```
Titles: “Up to 30 min”, “30 to 60 min”, “Over 1 hour”, “Missing details”. Order of the sources: own detail, BGG, estimate. A BGG weight below 2.0 is light, below 3.0 medium, otherwise heavy. Playing time is `maxMinutes ?? minMinutes`.

- [ ] **Step 1:** Failing tests:
  - 30, 31, 60 and 61 min land in `short`, `medium`, `medium`, `long`; without a playing time in `unknown`.
  - With 4 players: 2–4 stays, 5–8 is dropped, without a detail in `unknown`, only `maxPlayers: 3` is dropped.
  - With 60 minutes, 61 is dropped; without a playing time it stays in `unknown`.
  - Votes 10/5/1 yield `best`; a tie 5/5/0 and no votes yield `null`. `"4+"` is not used for 4.
  - Order with a chosen player count: `best`, then `recommended` and `null` together, then `not`, each alphabetically (`Intl.Collator('en')`).
  - Own detail beats BGG, BGG beats estimate.
- [ ] **Step 2:** Tests → FAIL. **Step 3:** Implement. **Step 4:** Tests → PASS.
- [ ] **Step 5:** Commit `feat: Shelves by playing time and recommendation`.

### Task 8: Bulk import

**Files:** Create: `src/lib/server/domain/import.ts`. Test: `tests/unit/import.test.ts`

**Interfaces – Produces:**
```ts
type ImportRow = Omit<GameInput, 'locationId'> & { location: string }      // name of the location
interface ImportResult { dryRun: boolean; rows: { index: number; title: string; status: 'created' | 'created_elsewhere' | 'duplicate' | 'error'; message?: string; gameId?: number }[] }
importGames(db, acc, rows: unknown[], dryRun: boolean): ImportResult
```

- [ ] **Step 1:** Failing tests:
  - 201 rows yield `invalid`, 200 succeed.
  - Dry run and real run deliver the same statuses; after the dry run the number of games is unchanged.
  - With “Flügelschlag” in stock, “FLÜGELSCHLAG” and “Flügelschlag ” at the same location are `duplicate`, at the other location `created_elsewhere`.
  - The same title twice in one request: the second row is `duplicate`.
  - An unknown location yields `error` with the message “The location “Cellar” does not exist. Create it first.”; valid rows are created.
  - A simulated database error in the last row leaves no new game.
- [ ] **Step 2:** Tests → FAIL. **Step 3:** Implement, everything in one transaction. **Step 4:** Tests → PASS.
- [ ] **Step 5:** Commit `feat: Bulk import with dry run`.

### Task 9: REST and MCP in full

**Files:** Create: `src/routes/api/v1/**/+server.ts`, `src/lib/server/api.ts`. Modify: `src/lib/server/mcp.ts`. Test: `tests/e2e/{rest,mcp}.spec.ts`

**Interfaces – Consumes:** all functions from Tasks 5, 6, 8; `authenticateBearer`.

| REST under `/api/v1` | MCP tool |
|---|---|
| `GET /games`, `GET /games/:id` | `search_games`, `get_game` |
| `POST /games`, `PATCH /games/:id` | `create_game`, `update_game` (also moving) |
| `POST /games/:id/archive`, `/restore` | `archive_game`, `restore_game` |
| `POST /games/played-before` with `{ ids, value }` | `set_played_before` |
| `POST /games/import` with `{ dryRun, rows }` | `import_games` (`dryRun` default `true`) |
| `GET`, `POST /locations`, `/players` | `list_locations`, `create_location`, `list_players`, `create_player` |
| `GET`, `POST /plays`, `PATCH`, `DELETE /plays/:id` | `list_plays`, `log_play`, `update_play`, `delete_play` |
| `GET /statistics` | `get_stats` |

- [ ] **Step 1:** Failing tests:
  - Table-driven over every row: without a token 401; with a token of `b` on data of `a` 404 or an empty list; read-only key on a write access 403 and in MCP an error.
  - Error format `{ "error": { "code", "message", "field"? } }` with 400 `invalid`, 404 `not_found`, 409 `conflict`.
  - A session cookie alone does not suffice for `/api/v1`.
  - `get_game` and `GET /games/:id` for a game with BGG data contain, with `BGG_AI_ALLOWED=false`, only own details and no votes.
  - `DELETE /games/:id` and `DELETE /locations/:id` yield 405.
- [ ] **Step 2:** Tests → FAIL.
- [ ] **Step 3:** Implement. Reading MCP tools with `readOnlyHint`, `delete_play` with `destructiveHint`. The description of `import_games` prescribes the flow: read titles from the photo, name estimated fields in `estimated`, show a dry run, import only after approval.
- [ ] **Step 4:** Tests → PASS. Commit `feat: REST API and MCP tools`.

### Task 10: Theme and general building blocks

**Files:** Create: `src/lib/ui/theme.css`, `src/lib/ui/base.css`, `src/lib/ui/{AppShell,Button,Field,Segmented,Toggle,Sheet,Toast,EmptyState}.svelte`, `src/routes/(app)/+layout.svelte`, `static/manifest.webmanifest`, icons, Archivo as WOFF2 with width and weight axes plus licence file. Test: `tests/unit/theme.test.ts`, `tests/e2e/shell.spec.ts`

**Interfaces – Produces:**
```ts
AppShell   { title: string; nav: { href: string; label: string }[]; children; detail?: Snippet }
Segmented  { label: string; options: { value: T; label: string }[]; value: T (bindable) }   // radio group
Toggle     { label: string; pressed: boolean (bindable) }
Sheet      { open: boolean (bindable); title: string; children }   // <dialog>, at the bottom up to 719 px, otherwise centred
Field      { label: string; hint?: string; error?: string; children }
EmptyState { title: string; text: string; action?: Snippet }
showToast(text: string): void
```
Variable names and values from section 1 of the prototype, light and dark. The colours of the boxes are called `--accent-1` to `--accent-6` in the theme, each with `--on-accent-n`.

- [ ] **Step 1:** Failing tests:
  - Read from `theme.css`: `--ink` and `--muted` on `--bg` and `--surface`, `--on-action` on `--action`, `--on-accent-n` on `--accent-n` reach 4.5:1 in both variants.
  - Outside `theme.css`, `src/lib/ui` contains no hex, `rgb(` or `hsl(` colours and no match for `/\b(?:games?|plays?|locations?)\b/i`.
  - In the browser: navigation at the bottom at 390 px, on the left at 768 and 1280 px; `Sheet` traps focus, closes with Escape and gives the focus back; a message stays visible while a `Sheet` is open.
- [ ] **Step 2:** Tests → FAIL. **Step 3:** Implement. Navigation: Games, Diary, Stats, More. **Step 4:** Tests → PASS.
- [ ] **Step 5:** Commit `feat: Theme and building blocks`.

### Task 11: Games view

**Files:** Create: `src/lib/games/{motifs.ts,Box.svelte,Shelf.svelte,GameDetail.svelte,GameForm.svelte}`, `src/routes/(app)/games/**`. Test: `tests/unit/motifs.test.ts`, `tests/e2e/games.spec.ts`

**Interfaces – Consumes:** `buildShelves`, `effective`, `rating`, `bestWith`, `gameRank`, building blocks. **Produces:** `motifFor(tags: string[]): string` (SVG paths; mapping and drawings from `M` in the prototype, otherwise tiles), `boxColor(game: Game): number` (`color`, otherwise `id % 6 + 1`), components above.

- [ ] **Step 1:** Failing tests:
  - `motifFor(['Trick-taking game'])` yields cards, `motifFor([])` tiles.
  - Empty collection: first “Add location”, then “Add game”.
  - 5 players and 1 h show exactly the matching games, with “Best with 5” at the top and “Not great with 5” at the bottom.
  - The switch “Only Home” (with the name of the main location) is missing with one location and appears from two.
  - Filters are in the address and survive reload and Back.
  - Moving with one tap in the details; message “Azul” moved to Location 2.
  - Estimated values carry “estimated” and a button “Looks right” that removes the mark.
  - “What shall we play?” opens a sheet with “Suggestions are coming in the next step. Until then, the filters will help you.”
  - At 1280 px details appear in the right column, at 390 px as a sheet.
- [ ] **Step 2:** Tests → FAIL. **Step 3:** Implement; box height 46, 56 or 70 px by complexity, 46 without a detail. **Step 4:** Tests → PASS.
- [ ] **Step 5:** Commit `feat: Games view`.

### Task 12: Log a play and diary

**Files:** Create: `src/lib/games/PlayForm.svelte`, `src/routes/(app)/diary/**`. Test: `tests/e2e/diary.spec.ts`

**Interfaces – Consumes:** `createPlay`, `listPlays`, `updatePlay`, `deletePlay`, `listPlayers`. **Produces:** `PlayForm { gameId?: number; play?: Play }`.

- [ ] **Step 1:** Failing tests:
  - From the games view a play is logged with three taps: box, “Log a play”, “Log a play”.
  - Two quick clicks on Save yield one play.
  - A new player can be created in the form and is selected afterwards.
  - Delete the session on the server, submit the form: after sign-in the form is back with date, players and note.
  - Entries are by month (“December 2026”), newest first; editing works; deleting asks “Delete this play?”.
- [ ] **Step 2:** Tests → FAIL.
- [ ] **Step 3:** Implement. `requestId` is created when the form is opened. The draft lives in `sessionStorage` and is deleted after success.
- [ ] **Step 4:** Tests → PASS. Commit `feat: Diary`.

### Task 13: Stats and More

**Files:** Create: `src/routes/(app)/stats/**`, `src/routes/(app)/more/**`, `src/lib/server/domain/export.ts`. Test: `tests/e2e/{stats,more}.spec.ts`, `tests/unit/export.test.ts`

**Interfaces – Produces:** `exportAccount(db, acc): { version: 2; exportedAt: string; locations; players; games; plays }`

- [ ] **Step 1:** Failing tests:
  - Each list shows five games, “Show all 16 games” opens all; a tap opens the details. Bar width at 3 of 9 plays is 33% (±1).
  - In “No play logged yet” several games can be selected and marked together as “Played before” or “Never played”.
  - Details show “6 plays, rank 3 of 16”.
  - “More” contains in this order: Add game, Locations, Players, Archived games, Access for AI and API, Export data, Sign out.
  - A new key is shown once, not after a reload; revoking takes effect immediately on `/api/v1`.
  - Export contains all own and no foreign records, no keys, sessions and BGG values.
- [ ] **Step 2:** Tests → FAIL. **Step 3:** Implement. **Step 4:** Tests → PASS.
- [ ] **Step 5:** Commit `feat: Stats and administration`.

### Task 14: Own pictures

**Files:** Create: `src/lib/server/images.ts`, `src/routes/(app)/games/[id]/image/+server.ts`. Modify: `Box.svelte`, `GameDetail.svelte`, `GameForm.svelte`. Test: `tests/unit/images.test.ts`, `tests/e2e/images.spec.ts`

**Interfaces – Produces:**
```ts
saveImage(db, config, acc, gameId, bytes: Uint8Array): Promise<string>   // 1200 px and 160 px wide, WebP, under DATA_DIR/images/<acc>/
readImage(db, config, acc, gameId, size: 'large' | 'small'): Promise<Buffer>
removeImage(db, config, acc, gameId): Promise<void>
```

- [ ] **Step 1:** Failing tests:
  - A JPEG with GPS data becomes a WebP without metadata and correctly rotated.
  - Over 10 MB and over 50 megapixels yield `invalid`.
  - HEIC, SVG and a renamed text file yield “This format doesn’t work. Use a JPEG, PNG or WebP.”; the old picture stays.
  - Account `b` gets 404 for a picture of `a`.
  - With a picture, it replaces the motif in box and details; after removing it the motif returns.
- [ ] **Step 2:** Tests → FAIL. **Step 3:** Implement; recognise the format from the content, answer with `Cache-Control: private` and `X-Content-Type-Options: nosniff`, body limit in the application at 11 MB. **Step 4:** Tests → PASS.
- [ ] **Step 5:** Commit `feat: Own pictures`.

### Task 15: Recommended player count as a detail of its own, remove BGG

Replaces the earlier BGG connection (decision of the client of 2026-12-19). Earlier tasks still mention BGG; this task takes precedence.

**Files:** Create: `migrations/0002_recommended_player_counts.sql`. Delete: `src/lib/server/domain/bgg-data.ts`, `tests/unit/bgg-data.test.ts`. Modify: `src/lib/games/{types,effective,rating,shelves,format,form}.ts`, `GameDetail.svelte`, `GameForm.svelte`, `src/lib/server/{config,mcp,operations}.ts`, `src/lib/server/domain/{games,import,export}.ts`, `src/env.ts`, `.env.example`, `docs/operations.md` and the related tests.

**Interfaces – Produces:**
```ts
type Estimable = 'minPlayers' | 'maxPlayers' | 'bestPlayers' | 'poorPlayers' | 'minMinutes' | 'maxMinutes' | 'complexity' | 'tags'
GameInput: bestPlayers?: number[]; poorPlayers?: number[]      // ascending, no duplicates, each 1–99, at most 20 entries
rating(game: Pick<Game,'bestPlayers'|'poorPlayers'>, players: number): 'best' | 'poor' | null
buildShelves(games: Game[], f): Shelf[]                        // ShelfGame, Votes, BggValues and effective are dropped
```

- [ ] **Step 1:** Failing tests:
  - Migration on a database at state 1 with games including plays and estimate marks: all data stays, `bgg_data` and `games.bgg_id` are gone, the new lists are empty.
  - `bestPlayers: [4, 3, 4]` becomes `[3, 4]`. A number in both lists yields `invalid` with field `poorPlayers`. A number outside known limits yields `invalid` at the respective field, even if a patch changes only the limits or only one list.
  - With 5 players, `bestPlayers: [5]` is at the top, `poorPlayers: [5]` at the bottom, the rest alphabetically in between.
  - Import and MCP accept both lists and their estimate marks; `search_games` returns them; export contains them.
  - Details show “2–4, best with 3 or 4, not great with 2”; the form changes both lists; “Looks right” applies to both.
  - `grep -rniE "bgg|boardgamegeek" src tests .env.example Dockerfile docs/operations.md` finds nothing.
- [ ] **Step 2:** Tests → FAIL. **Step 3:** Implement. The descriptions of `import_games`, `create_game` and `update_game` ask the AI to fill both lists only as far as it knows them, and to name them in `estimated`. **Step 4:** Tests → PASS.
- [ ] **Step 5:** Commit `feat: Recommended player count as a detail of its own`.

### Task 16: Backup and acceptance

**Files:** Create: `src/lib/server/backup.ts`, `scripts/restore.ts`, `tests/e2e/{acceptance,layout}.spec.ts`, `README.md`. Modify: `docs/operations.md`, `src/hooks.server.ts`. Test: `tests/unit/backup.test.ts`

**Interfaces – Produces:** `runBackup(db, config, now: Date): Promise<string>` (folder `YYYY-MM-DD` with `app.db` and `images/`, keep the last 14), `npm run restore -- <folder>`.

- [ ] **Step 1:** Failing tests:
  - A backup during a write is readable (`PRAGMA integrity_check` = `ok`); restoring into an empty directory yields the same numbers for games, plays and pictures.
  - `restore` aborts if the target contains data. The 15th backup removes the oldest; a failure removes none.
  - Acceptance: sign in, create location and game, move, log a play, find it again in Stats. The same user sees the data through REST and MCP, the second one nowhere.
  - Layout: all four areas with 100 games at 320, 390, 768 and 1280 px, light and dark: `scrollWidth <= clientWidth`, visible controls at least 44 px high, no axe violations of WCAG AA (`@axe-core/playwright`). Save screenshots and look at them.
  - Logs of the acceptance run contain neither keys nor player names nor note text.
- [ ] **Step 2:** Tests → FAIL. **Step 3:** Implement; the backup uses the backup function of better-sqlite3, runs daily at 04:00 in Berlin and makes up for a missed run at startup.
- [ ] **Step 4:** `npm run check && npx vitest run && npx playwright test` → all PASS. Commit `feat: Backup and acceptance`.
- [ ] **Step 5 – only with the client:** Roll out after their approval. Check sign-in with both real accounts, import a real shelf photo with Claude, restore a backup from the server as a test. Results in `docs/operations.md`.

### Task 17: Motif and eight poster colours in the data

Decision of the client of 2026-12-19: direction “Poster”. This task only creates data and drawing logic; the look follows in Tasks 18 and 19.

**Files:** Create: `migrations/0003_motif.sql`, `src/lib/games/poster.ts`, `src/lib/games/scenes.ts`, `tests/unit/poster.test.ts`. Modify: `src/lib/games/{types,form}.ts`, `GameForm.svelte`, `src/lib/server/domain/{games,import,export}.ts`, `src/lib/server/mcp.ts` and the related tests. Template of the scenes: `b.js` and `core.js` in the working folder under `plakat/`.

**Interfaces – Produces:**
```ts
// types.ts
MOTIFS = ['mountains','bird','planet','mars','tiles','factory','castle','island','agents','pyramid','crown','tree','dice','pencil','meeples','globe','cauldron','field','moon','gem','train'] as const
type MotifName = (typeof MOTIFS)[number]
GameInput: motif?: MotifName | null          // not in ESTIMABLE
GameInput.color: 1 to 8
// poster.ts, pure, also in the browser
interface Palette { sky; accent; middle; dark; light; ink; button; onButton: string }   // order as PAL in b.js
PALETTES: readonly Palette[]                 // 8 entries, values as PAL in b.js
sceneOf(game: Pick<Game,'motif'|'tags'>): MotifName
paletteOf(game: Pick<Game,'id'|'motif'|'color'>): Palette
posterSvg(game: Pick<Game,'id'|'title'|'motif'|'tags'|'color'>): string   // complete <svg viewBox="0 0 300 400" … aria-hidden="true">
```

- [ ] **Step 1:** Failing tests:
  - Migration on a database at state 2 with games including plays, pictures and estimate marks: all other data stays, `motif` is empty. Chosen colours are converted: 1 red → 3, 2 yellow → 1, 3 green → 5, 4 blue → 4, 5 violet → 8, 6 turquoise → 7, empty stays empty. The database rejects colour 9 and an unknown motif.
  - `motif: 'cauldron'` is saved through form, REST, MCP and import and delivered by search, export and detail; `motif: 'dragon'` yields `invalid` with field `motif` and names all 21 allowed values; `null` clears it.
  - `sceneOf`: a set motif wins; otherwise the first known tag determines the scene according to `ERSATZ` in `b.js`, recognised as before at the start of a word through `textKey`; otherwise `meeples`.
  - `paletteOf`: a chosen colour wins; otherwise the colour of the set motif according to `PF`; otherwise fixed by `id`.
  - `posterSvg`: the same game twice yields the same text; all 21 scenes in all eight colour sets contain neither `NaN` nor `undefined`; a title like `"><script>` and tags like it do not appear in the result.
  - Every colour set: `ink` on `sky` and `onButton` on `button` at least 4.5:1.
- [ ] **Step 2:** Tests → FAIL. **Step 3:** Implement. Take over the scenes as readable, typed code, not as minified lines. The form gets a choice “Motif” (first entry “Automatic”, which follows the tags) with readable English names, such as “Dice” and “Gem”, and eight colours: Yellow, Light blue, Orange, Night blue, Light green, Pink, Teal, Lilac. The descriptions of `import_games`, `create_game` and `update_game` ask the AI to choose the motif that best fits the theme of the game, and to leave it out if none fits. **Step 4:** Tests → PASS.
- [ ] **Step 5:** Commit `feat: Motif and poster colours`.

### Task 18: Poster – theme, shell, collection and game page

**Files:** Create: `src/lib/games/Poster.svelte`, `src/lib/games/PosterTile.svelte`, `src/lib/games/PosterWall.svelte`. Delete: `Box.svelte`, `Shelf.svelte`, `Motif.svelte`, `motifs.ts` with its test, package `@fontsource-variable/archivo`. Modify: `src/lib/ui/*`, `src/app.html`, manifest and icons (`scripts/render-icons.ts`), `GameDetail.svelte`, `src/routes/(app)/+layout.svelte`, `DetailColumn.svelte`, `detail.svelte.ts`, `src/routes/(app)/games/(list)/**` and the related tests. New packages: `@fontsource/caprasimo`, `@fontsource-variable/instrument-sans`.

Binding for the look is `docs/design/poster.html` with `plakat/b.css`; comparison pictures are in `.superpowers/design/screens/b-*`.

- [ ] **Step 1:** Failing tests:
  - Colours, type and radii come only from `theme.css`, in light and dark with the values from `b.css`; the eight colour sets stay in `poster.ts`. `src/lib/ui/` still contains no board game terms.
  - Navigation: up to 719 px at the bottom with icon and text, from 720 px at the top with “Boardrobe” on the left and the areas on the right. The app hands the icons to the shell; they are not in `AppShell`.
  - Collection: two posters side by side at 390 px, six at 1280 px; title, players, playing time, recommendation and foreign location are under the poster, never on it. A picture of its own fills the same shape; if it does not load, the poster appears.
  - “What shall we play?” is the red area at the top with three posters from the own collection (fixed sample scenes with fewer games) and still only opens the notice sheet; the subline promises nothing that does not exist yet.
  - Game page: at every width filling the screen in the colours of the poster, poster on top, from 720 px on the left. Close, Escape and Back lead to the same place in the collection; the focus returns to the poster. The fixed right column is dropped. All previous details and actions stay reachable, including “Looks right”, moving, editing, archiving and deleting.
  - Error and danger texts are readable on all eight colour sets (at least 4.5:1).
  - 100 games: the collection stays smooth; posters off screen cost no rendering (`content-visibility` or equivalent), and search and the jump to the chosen game keep working.
- [ ] **Step 2:** Tests → FAIL. **Step 3:** Implement. Adapt existing tests only where structure or wording changes on purpose; `layout.spec.ts` (no sideways scrolling, 44 px, axe) keeps its strictness. **Step 4:** Tests → PASS; put screenshots at 320, 390, 768 and 1280 px in light and dark next to the comparison pictures and look at them.
- [ ] **Step 5:** Commit `feat: Poster design for collection and game page`.

### Task 19: Poster – diary, stats, forms and More

**Files:** Create: `src/lib/games/MonthCalendar.svelte`. Modify: `src/routes/(app)/{diary,stats,more}/**`, `src/routes/(app)/games/new`, `src/routes/(app)/games/[id]/edit`, `src/lib/games/{GameForm,PlayForm,NameForm,PickList,PictureField,RankList}.svelte`, `diary.ts`, sign-in and error page, `README.md` and the related tests.

- [ ] **Step 1:** Failing tests:
  - Diary: one calendar per month, Monday first; days with plays show the small poster, today is outlined. With several plays on one day, the newest is in the calendar. The calendar is hidden from screen readers, because the list beside it contains everything. February in a leap year and months that begin on a Sunday are right.
  - Stats: the most played game is shown large in its colours; if several share rank 1, the first is shown large and the others keep “1.” in the list. Then ranks with a small poster and bar. All previous lists, ranks, “Show all …” and the multiple selection stay.
  - The play form carries the colours of the game at the top. In the game form a preview shows the poster and follows title, tags, motif and colour immediately.
  - Locations, players, archive, access, export, sign-in, error page and all empty states use the new building blocks; nowhere do box, shelf or old colours remain (`grep -rniE "game box|shelf board|archivo|--accent-" src` finds nothing; “shelf photo” and the box's player-count statement in comments are allowed).
- [ ] **Step 2:** Tests → FAIL. **Step 3:** Implement. **Step 4:** Tests → PASS; screenshots as in Task 18, plus all forms and empty states.
- [ ] **Step 5:** Commit `feat: Poster design for diary, stats and administration`.

## What is waiting for the client

| When | What | Without it |
|---|---|---|
| Task 4 | public address, reachability and client in authentik | Risk stays open, Tasks 5 to 14 carry on |
| Task 16 | Approval for the rollout, shelf photo, access for the friend | App only runs locally |
