# Brettspiele Schritt 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Eine mobile Web-App, in der jedes Konto seine Brettspiele, Standorte und Partien pflegt, bedienbar über Oberfläche, REST und MCP.

**Architecture:** Eine SvelteKit-Anwendung. Alle Fachregeln liegen in `src/lib/server/domain/` als Funktionen mit der Signatur `(db, accountId, …)`; Oberfläche, REST und MCP sind dünne Adapter darüber. SQLite hält die Daten, Bilder liegen als Dateien daneben.

**Tech Stack:** TypeScript, SvelteKit mit `adapter-node`, better-sqlite3 (SQL ohne ORM), zod, openid-client, jose, `@modelcontextprotocol/sdk`, sharp, Vitest, Playwright, `oidc-provider` (nur Test und Entwicklung).

**Spec:** `docs/superpowers/specs/2026-12-18-brettspiele-schritt-1-design.md`. Aussehen: `docs/design/plakat.html` (Werte übernehmen, Code nur nach Tasks 17 bis 19). Frühere Tasks beschreiben noch das abgelöste Aussehen mit Schachteln und Regalen; Tasks 17 bis 19 gehen vor.

## Global Constraints

- Node 24. Gerüst mit `npx sv create`; die dabei aufgelösten Versionen von Svelte, Vite und TypeScript beibehalten, Lockfile committen.
- Oberfläche und Fehlermeldungen deutsch, Anrede „du“, Bezeichner im Code englisch.
- Jede Abfrage enthält `account_id`. Fremde Datensätze ergeben `not_found`, nie `forbidden`.
- Ab 320 px kein seitliches Scrollen, Tippflächen mindestens 44 px, Kontrast WCAG AA, Tastaturbedienung, `prefers-reduced-motion` beachten.
- Umbrüche bei 720 px und 1100 px, wie in der Tabelle im Entwurf.
- Farben, Schrift, Abstände und Radien nur über CSS-Variablen aus `src/lib/ui/theme.css`.
- `src/lib/ui/` enthält keine Brettspielbegriffe und importiert nichts aus `src/lib/games/` oder `src/lib/server/`.
- Protokolle ohne Tokens, Namen und Notizen.
- Anmeldung nur über Standard-OpenID-Connect: alles Nötige kommt aus `OIDC_ISSUER` und dessen Discovery-Dokument. Kein Code, keine Variable und kein Oberflächentext ist auf einen Anbieter zugeschnitten. authentik ist nur die erste Installation und kommt ausschließlich in `docs/betrieb.md` vor.
- Keine Anfragen an fremde Dienste zur Laufzeit außer dem OIDC-Anbieter. Schrift wird mit ausgeliefert.
- Kein Zugriff auf andere Projekte unter `~/projects`. Änderungen an authentik oder am Server nur nach ausdrücklicher Zustimmung des Auftraggebers.

## Festlegungen dieses Plans

Punkte, die der Entwurf offen lässt:

1. **Ein OIDC-Client für Web und Claude**, mit zwei Redirect-Adressen. Bei getrennten Clients können Anbieter verschiedene Aussteller oder `sub`-Werte liefern, und dieselbe Person bekäme zwei Konten. Es gibt genau einen Anbieter je Installation. Für Claude muss er Zugriffstokens als JWT ausstellen; sonst funktioniert die Web-Anmeldung, und KI-Programme nutzen Schlüssel.
2. **Entfallen am 19.12.2026** (BGG wird nicht angebunden, siehe Task 15). Ursprünglich: **BGG und KI:** Solange `BGG_AI_ALLOWED` nicht `true` ist, liefern MCP und REST weder BGG-Werte noch BGG-Suchtreffer. REST ist eingeschlossen, weil auch darüber eine KI zugreifen kann. Eine Kennung setzen darf die KI. Der Entwurf nennt die Treffersuche durch die KI und zugleich das Verbot; das Verbot geht vor.
3. **Archivierte Spiele** behalten ihren Standort. Wird dieser gelöscht, bleiben sie ohne Standort, und erst dann verlangt das Wiederherstellen einen neuen.
4. **Hauptstandort** ist zunächst der zuerst angelegte, nach dessen Löschung der älteste verbliebene.
5. **Mitspieler mit Partien** lassen sich umbenennen, aber nicht löschen.
6. **Rang:** „Platz 3 von 16“ zählt nur Spiele mit mindestens einer Partie.

## Review Focus

1. Titel mit Umlauten oder Extra-Leerzeichen („FLÜGELSCHLAG“, „Flügelschlag “) gelten im Import als Dublette. → Task 8
2. Kurz nach Mitternacht in Deutschland ist „heute“ der neue Tag, auch wenn der Server in UTC läuft. → Task 6
3. Doppeltes Tippen auf „Partie eintragen“ oder ein Wiederholungsversuch bei schlechtem Netz ergibt genau eine Partie. → Task 6
4. Läuft die Sitzung ab, während ein Formular offen ist, bleibt die Eingabe nach der Anmeldung erhalten. → Task 12
5. Ein Handyfoto in nicht unterstütztem Format (HEIC) ergibt eine verständliche Meldung, das bisherige Bild bleibt. → Task 14

## Dateien

```
migrations/0001_init.sql, 0002_…      versioniertes Schema
src/hooks.server.ts                   Sitzung laden, Schutz der Seiten
src/lib/server/config.ts              Umgebungsvariablen
src/lib/server/db.ts                  Öffnen, Migrationen
src/lib/server/auth/{oidc,session,bearer,keys}.ts
src/lib/server/domain/{errors,locations,players,games,plays,stats,import,export}.ts
src/lib/server/{bgg,images,backup}.ts
src/lib/server/mcp.ts                 Werkzeuge
src/lib/games/{types,effective,shelves,rating,motifs}.ts   reine Logik, auch im Browser
src/lib/games/*.svelte                Schachtel, Regal, Details, Formulare
src/lib/ui/                           Theme und allgemeine Bausteine
src/routes/(app)/{spiele,tagebuch,statistik,mehr}/
src/routes/{auth,api/v1,mcp,healthz,.well-known}/
tests/{unit,e2e,support}/
```

---

### Task 1: Gerüst, Konfiguration und Datenbank

**Files:** Create: Projektgerüst im Repo-Wurzelverzeichnis, `src/lib/server/config.ts`, `src/lib/server/db.ts`, `migrations/0001_init.sql`, `src/routes/healthz/+server.ts`, `.env.example`, `tests/support/db.ts`. Test: `tests/unit/config.test.ts`, `tests/unit/db.test.ts`

**Interfaces – Produces:**
```ts
interface Config { origin: URL; dataDir: string; oidcIssuer: URL; oidcClientId: string; oidcClientSecret: string;
  mcpAudiences: string[]; sessionSecret: string; bggToken: string | null; bggAiAllowed: boolean; backupDir: string }
loadConfig(env: Record<string, string | undefined>): Config   // wirft Error mit allen fehlenden Namen
openDb(path: string): Database                                // WAL, foreign_keys=ON, migriert
testDb(): { db: Database; a: number; b: number }              // zwei Konten, im Speicher
```
Variablen: `ORIGIN`, `DATA_DIR`, `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`, `MCP_AUDIENCES` (Komma-getrennt, Standard: Client-ID), `SESSION_SECRET` (mind. 32 Zeichen), `BGG_TOKEN`, `BGG_AI_ALLOWED`, `BACKUP_DIR`.

Schema, alle Zeitpunkte als ISO-Text in UTC:
```sql
accounts(id PK, issuer, sub, created_at, main_location_id NULL→locations ON DELETE SET NULL, UNIQUE(issuer,sub))
sessions(token_hash PK, account_id, expires_at)
api_keys(id PK, account_id, name, key_hash UNIQUE, read_only, created_at, last_used_at NULL)
locations(id PK, account_id, name, name_key, created_at, UNIQUE(account_id,name_key))
players(id PK, account_id, name, name_key, UNIQUE(account_id,name_key))
games(id PK, account_id, title, title_key, location_id NULL→locations, min_players, max_players, min_minutes, max_minutes,
  complexity CHECK IN('leicht','mittel','schwer'), tags JSON DEFAULT '[]', estimated JSON DEFAULT '[]', note, color CHECK 1..6,
  played_before NULL|0|1, bgg_id, image_id, archived_at, created_at, CHECK(archived_at IS NOT NULL OR location_id IS NOT NULL))
plays(id PK, account_id, game_id→games, played_on, location_id NULL→locations ON DELETE SET NULL, location_name NULL, note,
  request_id, created_at, UNIQUE(account_id,request_id))
play_players(play_id→plays ON DELETE CASCADE, player_id→players, PK(play_id,player_id))
bgg_data(bgg_id PK, name, min_players, max_players, min_minutes, max_minutes, average_weight, votes JSON, fetched_at)
```
`locations.name_key`, `players.name_key` und `games.title_key` entstehen überall durch `textKey(s)` aus `src/lib/games/types.ts`: NFKC, Leerraum zusammenfassen und kürzen, `toLocaleLowerCase('de')`.

- [ ] **Step 1:** Gerüst erzeugen (SvelteKit minimal, TypeScript, Vitest, Playwright), `adapter-node` eintragen. `npm run check` und `npm run build` laufen fehlerfrei.
- [ ] **Step 2:** Fehlschlagende Tests schreiben:
  - `loadConfig({})` wirft, Meldung enthält `ORIGIN`, `OIDC_ISSUER` und `SESSION_SECRET`.
  - `openDb` zweimal auf derselben Datei: zweiter Aufruf ändert `PRAGMA user_version` nicht.
  - Eine fehlerhafte Migration hinterlässt weder Tabellen noch neue `user_version`.
  - `textKey('  FLÜGEL  schlag ') === 'flügel schlag'`.
- [ ] **Step 3:** `npx vitest run tests/unit` → FAIL (Module fehlen).
- [ ] **Step 4:** Implementieren. Migrationen nach Nummer in je einer Transaktion, Stand in `user_version`. `GET /healthz` prüft `SELECT 1` und antwortet `200 {"ok":true}`, sonst `503 {"ok":false}`.
- [ ] **Step 5:** Tests → PASS. Commit `feat: Gerüst, Konfiguration und Datenbank`.

### Task 2: Anmeldung und Konten

**Files:** Create: `src/lib/server/auth/oidc.ts`, `src/lib/server/auth/session.ts`, `src/hooks.server.ts`, `src/routes/auth/{login,callback,logout}/+server.ts`, `tests/support/oidc.ts`, `scripts/dev-oidc.ts`. Test: `tests/unit/session.test.ts`, `tests/e2e/login.spec.ts`

**Interfaces – Consumes:** `Config`, `openDb`. **Produces:**
```ts
accountFor(db, issuer: string, sub: string): number          // legt bei Bedarf an
createSession(db, accountId: number, now: Date): string      // 32 Zufallsbytes base64url, gespeichert als SHA-256
accountForSession(db, token: string, now: Date): number | null
deleteSession(db, token: string): void
event.locals.accountId: number | null
startOidc(port: number, users: string[]): Promise<{ issuer: string; stop(): Promise<void> }>  // Testdienst
```

- [ ] **Step 1:** Fehlschlagende Tests:
  - `accountFor` liefert für gleiches `(issuer, sub)` dieselbe, für gleichen `sub` bei anderem Issuer eine andere ID.
  - Sitzung gilt nach 29 Tagen, nach 30 Tagen nicht mehr; nach `deleteSession` nicht mehr; der Klartext steht nicht in der DB.
  - Browsertest: `/spiele` leitet zur Anmeldung und danach zurück nach `/spiele`; nach Abmelden leitet `/spiele` wieder zur Anmeldung.
  - `/auth/login?next=https://evil.example` führt nach der Anmeldung zu `/spiele`.
  - Callback mit falschem `state` ergibt 400 und keine Sitzung.
- [ ] **Step 2:** Tests laufen lassen → FAIL.
- [ ] **Step 3:** Implementieren: Authorization Code mit PKCE, `state` und `nonce`, Scope `openid`. Der Zwischenzustand liegt 10 Minuten in einem mit `SESSION_SECRET` signierten Cookie. Sitzungscookie `HttpOnly`, `SameSite=Lax`, `Secure` bei HTTPS, 30 Tage. `next` nur, wenn es mit genau einem `/` beginnt. `hooks.server.ts` schützt alles unter `(app)`; `/auth`, `/healthz`, `/api`, `/mcp` und `/.well-known` regeln ihren Zugang selbst. `npm run dev:oidc` startet den Testdienst mit zwei Nutzern.
- [ ] **Step 4:** Tests → PASS. Commit `feat: Anmeldung über OpenID Connect`.

### Task 3: Zugänge für KI und kleinster MCP-Server

**Files:** Create: `src/lib/server/auth/keys.ts`, `src/lib/server/auth/bearer.ts`, `src/lib/server/mcp.ts`, `src/routes/mcp/+server.ts`, `src/routes/.well-known/oauth-protected-resource/[...path]/+server.ts`. Test: `tests/unit/bearer.test.ts`, `tests/e2e/mcp-auth.spec.ts`

**Interfaces – Consumes:** `accountFor`. **Produces:**
```ts
interface Caller { accountId: number; readOnly: boolean }
createKey(db, accountId, name: string, readOnly: boolean): { id: number; secret: string }  // "bsp_" + 32 Bytes base64url
listKeys(db, accountId): { id; name; readOnly; createdAt; lastUsedAt }[]
revokeKey(db, accountId, id): void
authenticateBearer(db, config, header: string | null): Promise<Caller | null>
buildMcpServer(db, config, caller: Caller): McpServer
```

- [ ] **Step 1:** Fehlschlagende Tests für `authenticateBearer`:
  - gültiger Schlüssel ergibt sein Konto; widerrufen, unbekannt oder leer ergibt `null`; `key_hash` enthält nicht das Geheimnis.
  - Gültiges JWT des Testdienstes ergibt dasselbe Konto wie der Web-Login. Falscher Aussteller, falscher Empfänger, abgelaufen, fremde Signatur und `alg: none` ergeben je `null`.
  - Ein nicht als JWT lesbares Token ergibt `null`, keinen Serverfehler.
  - `POST /mcp` ohne Token: 401 mit `WWW-Authenticate: Bearer resource_metadata="<ORIGIN>/.well-known/oauth-protected-resource/mcp"`.
  - Dieses Dokument enthält `resource: "<ORIGIN>/mcp"` und `authorization_servers: ["<OIDC_ISSUER>"]`.
  - Ein MCP-Client mit Schlüssel sieht `verbindung_pruefen`; der Aufruf ergibt `{ ok: true, schreiben: true }`, beim Nur-lesen-Schlüssel `schreiben: false`.
- [ ] **Step 2:** Tests → FAIL.
- [ ] **Step 3:** Implementieren. JWT-Prüfung mit jose gegen das JWKS aus der Discovery, `aud` muss in `mcpAudiences` liegen. MCP zustandslos über Streamable HTTP, je Anfrage ein Server. Den `Origin`-Header prüfen: fehlt er oder entspricht er `ORIGIN` oder `https://claude.ai`, zulassen, sonst 403.
- [ ] **Step 4:** Tests → PASS. Commit `feat: MCP-Zugang mit OAuth und Schlüsseln`.

### Task 4: Container und Verbindungsprobe mit Claude

**Files:** Create: `Dockerfile`, `.dockerignore`, `docs/betrieb.md`

- [ ] **Step 1:** Mehrstufiges Image auf Node-24-Basis, Nutzer ohne Root-Rechte, Volume `/data`, Port 3000, Healthcheck auf `/healthz`. Auf dem Entwicklungsrechner gibt es kein Docker: Build in einer Umgebung mit Docker prüfen, sonst als offen melden. Ersatzweise muss `npm run build && node build` mit gesetzten Variablen `200` auf `/healthz` liefern.
- [ ] **Step 2:** `docs/betrieb.md` beschreibt Variablen, Volume und die Anforderungen an einen beliebigen OIDC-Client, dazu authentik als Beispiel: vertraulich, Zugriffstoken als JWT, Scopes `openid offline_access`, RS256-Signatur, Redirect-Adressen `<ORIGIN>/auth/callback` und `https://claude.ai/api/mcp/auth_callback`.
- [ ] **Step 3:** Commit `feat: Container und Betriebsanleitung`.
- [ ] **Step 4 – nur mit dem Auftraggeber:** Adresse und Erreichbarkeit von authentik erfragen, Zustimmung zur Auslieferung einholen. Danach in Claude den Connector `<ORIGIN>/mcp` mit Client-ID und Geheimnis eintragen und `verbindung_pruefen` in Web und Handy-App aufrufen. Erwartet: `ok: true` und dasselbe Konto wie im Web. Ergebnis in `docs/betrieb.md` festhalten.

Fehlt die Adresse noch, mit Task 5 weitermachen und die Probe als offen führen. Scheitert die Probe, den Auftraggeber fragen; der Weg über Schlüssel und Claude Code bleibt.

### Task 5: Standorte, Mitspieler und Spiele

**Files:** Create: `src/lib/games/types.ts`, `src/lib/server/domain/{errors,locations,players,games}.ts`. Test: `tests/unit/{locations,players,games}.test.ts`

**Interfaces – Produces:**
```ts
class DomainError extends Error { code: 'not_found' | 'invalid' | 'conflict'; field?: string }
type Complexity = 'leicht' | 'mittel' | 'schwer'
type Estimable = 'minPlayers' | 'maxPlayers' | 'minMinutes' | 'maxMinutes' | 'complexity' | 'tags'
interface GameInput { title: string; locationId: number; minPlayers?, maxPlayers?, minMinutes?, maxMinutes?: number | null;
  complexity?: Complexity | null; tags?: string[]; note?: string | null; color?: number | null;
  playedBefore?: boolean | null; bggId?: number | null; estimated?: Estimable[] }
interface Game extends Required<Omit<GameInput,'locationId'>> { id: number; locationId: number | null; imageId: string | null; archivedAt: string | null }
gameInputSchema: ZodType<GameInput>       // gemeinsam für Formular, REST, MCP, Import
listLocations(db, acc): { id; name; isMain; gameCount }[]
createLocation(db, acc, name): number; renameLocation(db, acc, id, name); setMainLocation(db, acc, id); deleteLocation(db, acc, id)
listPlayers(db, acc): { id; name }[]; createPlayer(db, acc, name): number; renamePlayer(db, acc, id, name); deletePlayer(db, acc, id)
createGame(db, acc, input: GameInput): Game; getGame(db, acc, id): Game
searchGames(db, acc, q: { text?; locationId?; players?; maxMinutes?; complexity?; tag?; archived? }): Game[]
updateGame(db, acc, id, patch: Partial<GameInput>): Game
setPlayedBefore(db, acc, ids: number[], value: boolean | null): number      // bis 200, alles oder nichts
archiveGame(db, acc, id); restoreGame(db, acc, id, locationId?: number); deleteGame(db, acc, id)
```

Grenzen: Titel und Namen 1–200 Zeichen, Spieler 1–99, Minuten 1–6000, Notiz bis 2000 Zeichen, bis 20 Schlagwörter zu je 40 Zeichen.

- [ ] **Step 1:** Fehlschlagende Tests:
  - Konto `b` erhält bei jeder Funktion mit einer ID von `a` `not_found`, auch bei `createGame` mit Standort von `a`.
  - `minPlayers: 5, maxPlayers: 2` ergibt `invalid` mit `field: 'maxPlayers'`, ebenso für Minuten; auch wenn ein Patch nur eine Seite ändert.
  - Standort „Zuhause“ und „ZUHAUSE “ ergeben `conflict`.
  - `updateGame` mit `{ maxPlayers: 4 }` nimmt `maxPlayers` aus `estimated`, andere Markierungen bleiben; mit `{ maxPlayers: 4, estimated: ['maxPlayers'] }` bleibt sie.
  - `setPlayedBefore` mit einer fremden ID ergibt `not_found` und ändert kein Spiel.
  - Löschen eines Spiels mit Partie ergibt `conflict`, ohne Partie gelingt es.
  - Standort mit Spiel löschen ergibt `conflict`; nur mit archiviertem Spiel gelingt es, dessen `locationId` ist dann `null`, und `restoreGame` ohne Standort ergibt `invalid`.
  - Erster Standort ist Hauptstandort; nach seiner Löschung der älteste andere.
- [ ] **Step 2:** Tests → FAIL. **Step 3:** Implementieren. **Step 4:** Tests → PASS.
- [ ] **Step 5:** Commit `feat: Spiele, Standorte und Mitspieler`.

### Task 6: Partien und Statistik

**Files:** Create: `src/lib/server/domain/{plays,stats}.ts`. Test: `tests/unit/{plays,stats}.test.ts`

**Interfaces – Produces:**
```ts
todayInBerlin(now: Date): string                              // YYYY-MM-DD
interface PlayInput { gameId: number; playedOn?: string; locationId?: number | null; playerIds?: number[]; newPlayers?: string[]; note?: string | null; requestId?: string }
interface Play { id; game: { id; title }; playedOn: string; locationName: string | null; players: { id; name }[]; note: string | null }
createPlay(db, acc, input: PlayInput, now: Date): Play
listPlays(db, acc, q: { gameId?: number; from?: string; to?: string; limit?: number }): Play[]   // neueste zuerst
updatePlay(db, acc, id, patch: Partial<PlayInput>): Play; deletePlay(db, acc, id)
statistics(db, acc, today: string): { mostPlayed: { game; count; rank }[]; longestAgo: { game; lastPlayed; days; rank }[]; neverPlayed: Game[]; noPlayYet: Game[] }
gameRank(db, acc, gameId): { rank: number; of: number; count: number } | null
```

- [ ] **Step 1:** Fehlschlagende Tests:
  - `todayInBerlin(new Date('2026-12-18T23:30:00Z')) === '2026-12-19'`, `new Date('2026-07-01T22:30:00Z')` ergibt `2026-07-02`.
  - Ohne Datum und Standort gelten heute und der Standort des Spiels; `locationId: null` bleibt leer.
  - Zwei `createPlay` mit gleicher `requestId` ergeben dieselbe ID und eine Zeile; ohne `requestId` zwei.
  - `playedOn: '2026-02-30'` ist `invalid`, ein Datum nach heute ebenfalls.
  - `newPlayers: ['anna']` nutzt die vorhandene „Anna“.
  - Umzug des Spiels ändert `locationName` alter Partien nicht; nach Löschen des Standorts bleibt der Name.
  - Partienzahlen 5, 3, 3, 1 ergeben die Plätze 1, 2, 2, 4.
  - Archivierte Spiele stehen nur in `mostPlayed`. `neverPlayed` enthält nur `playedBefore === false`, `noPlayYet` den Rest ohne Partie.
- [ ] **Step 2:** Tests → FAIL. **Step 3:** Implementieren. **Step 4:** Tests → PASS.
- [ ] **Step 5:** Commit `feat: Tagebuch und Statistik`.

### Task 7: Regale, Filter und Empfehlung

**Files:** Create: `src/lib/games/{effective,rating,shelves}.ts`. Test: `tests/unit/shelves.test.ts`

**Interfaces – Produces (rein, ohne Datenbank):**
```ts
type Votes = Record<string, { best: number; recommended: number; notRecommended: number }>   // Schlüssel "1".."n", "4+"
interface BggValues { minPlayers; maxPlayers; minMinutes; maxMinutes; averageWeight: number | null; votes: Votes }
type Source = 'own' | 'bgg' | 'estimate' | null
effective(game: Game, bgg: BggValues | null): { minPlayers; maxPlayers; minMinutes; maxMinutes; complexity; source: Record<Estimable, Source> }
rating(votes: Votes | null, players: number): 'best' | 'recommended' | 'not' | null
bestWith(votes: Votes | null): number[]
interface ShelfGame { game: Game; eff: ReturnType<typeof effective>; votes: Votes | null }
buildShelves(games: ShelfGame[], f: { text: string; players: number | null; minutes: number | null; locationId: number | null }):
  { key: 'kurz' | 'mittel' | 'lang' | 'unbekannt'; title: string; games: ShelfGame[] }[]    // leere Bretter entfallen
```
Titel: „Bis 30 min“, „30 bis 60 min“, „Über 1 Stunde“, „Angaben fehlen“. Reihenfolge der Quellen: eigene Angabe, BGG, Schätzung. BGG-Gewicht unter 2,0 ist leicht, unter 3,0 mittel, sonst schwer. Dauer ist `maxMinutes ?? minMinutes`.

- [ ] **Step 1:** Fehlschlagende Tests:
  - 30, 31, 60 und 61 min landen in `kurz`, `mittel`, `mittel`, `lang`; ohne Dauer in `unbekannt`.
  - Bei 4 Personen: 2–4 bleibt, 5–8 entfällt, ohne Angabe in `unbekannt`, nur `maxPlayers: 3` entfällt.
  - Bei 60 Minuten entfällt 61; ohne Dauer bleibt es in `unbekannt`.
  - Stimmen 10/5/1 ergeben `best`; Gleichstand 5/5/0 und keine Stimmen `null`. `"4+"` wird für 4 nicht herangezogen.
  - Reihenfolge bei gewählter Personenzahl: `best`, dann `recommended` und `null` gemeinsam, dann `not`, jeweils alphabetisch nach deutscher Sortierung.
  - Eigene Angabe schlägt BGG, BGG schlägt Schätzung.
- [ ] **Step 2:** Tests → FAIL. **Step 3:** Implementieren. **Step 4:** Tests → PASS.
- [ ] **Step 5:** Commit `feat: Regale nach Dauer und Empfehlung`.

### Task 8: Sammelimport

**Files:** Create: `src/lib/server/domain/import.ts`. Test: `tests/unit/import.test.ts`

**Interfaces – Produces:**
```ts
type ImportRow = Omit<GameInput, 'locationId'> & { location: string }      // Name des Standorts
interface ImportResult { dryRun: boolean; rows: { index: number; title: string; status: 'created' | 'created_elsewhere' | 'duplicate' | 'error'; message?: string; gameId?: number }[] }
importGames(db, acc, rows: unknown[], dryRun: boolean): ImportResult
```

- [ ] **Step 1:** Fehlschlagende Tests:
  - 201 Zeilen ergeben `invalid`, 200 gelingen.
  - Probelauf und echter Lauf liefern dieselben Status; nach dem Probelauf ist die Zahl der Spiele unverändert.
  - Mit „Flügelschlag“ im Bestand sind „FLÜGELSCHLAG“ und „Flügelschlag “ am selben Ort `duplicate`, am anderen Ort `created_elsewhere`.
  - Derselbe Titel zweimal in einer Anfrage: zweite Zeile `duplicate`.
  - Unbekannter Standort ergibt `error` mit der Meldung „Standort ‚Keller‘ gibt es nicht. Lege ihn zuerst an.“; gültige Zeilen werden angelegt.
  - Ein simulierter Datenbankfehler in der letzten Zeile hinterlässt kein neues Spiel.
- [ ] **Step 2:** Tests → FAIL. **Step 3:** Implementieren, alles in einer Transaktion. **Step 4:** Tests → PASS.
- [ ] **Step 5:** Commit `feat: Sammelimport mit Probelauf`.

### Task 9: REST und MCP vollständig

**Files:** Create: `src/routes/api/v1/**/+server.ts`, `src/lib/server/api.ts`. Modify: `src/lib/server/mcp.ts`. Test: `tests/e2e/{rest,mcp}.spec.ts`

**Interfaces – Consumes:** alle Funktionen aus Task 5, 6, 8; `authenticateBearer`.

| REST unter `/api/v1` | MCP-Werkzeug |
|---|---|
| `GET /games`, `GET /games/:id` | `spiele_suchen`, `spiel_lesen` |
| `POST /games`, `PATCH /games/:id` | `spiel_anlegen`, `spiel_aendern` (auch umziehen) |
| `POST /games/:id/archive`, `/restore` | `spiel_archivieren`, `spiel_wiederherstellen` |
| `POST /games/played-before` mit `{ ids, value }` | `vorher_gespielt_setzen` |
| `POST /games/import` mit `{ dryRun, rows }` | `spiele_importieren` (`probelauf` Standard `true`) |
| `GET`, `POST /locations`, `/players` | `standorte_auflisten`, `standort_anlegen`, `mitspieler_auflisten`, `mitspieler_anlegen` |
| `GET`, `POST /plays`, `PATCH`, `DELETE /plays/:id` | `partien_auflisten`, `partie_eintragen`, `partie_aendern`, `partie_loeschen` |
| `GET /statistics` | `statistik` |

- [ ] **Step 1:** Fehlschlagende Tests:
  - Tabellengetrieben über jede Zeile: ohne Token 401; mit Token von `b` auf Daten von `a` 404 oder leere Liste; Nur-lesen-Schlüssel bei Schreibzugriff 403 und im MCP ein Fehler.
  - Fehlerformat `{ "error": { "code", "message", "field"? } }` mit 400 `invalid`, 404 `not_found`, 409 `conflict`.
  - Ein Sitzungscookie allein genügt für `/api/v1` nicht.
  - `spiel_lesen` und `GET /games/:id` für ein Spiel mit BGG-Daten enthalten bei `BGG_AI_ALLOWED=false` nur eigene Angaben und keine Stimmen.
  - `DELETE /games/:id` und `DELETE /locations/:id` ergeben 405.
- [ ] **Step 2:** Tests → FAIL.
- [ ] **Step 3:** Implementieren. Lesende MCP-Werkzeuge mit `readOnlyHint`, `partie_loeschen` mit `destructiveHint`. Die Beschreibung von `spiele_importieren` gibt den Ablauf vor: Titel vom Foto lesen, geschätzte Felder in `estimated` nennen, Probelauf zeigen, erst nach Zustimmung importieren.
- [ ] **Step 4:** Tests → PASS. Commit `feat: REST-API und MCP-Werkzeuge`.

### Task 10: Theme und allgemeine Bausteine

**Files:** Create: `src/lib/ui/theme.css`, `src/lib/ui/base.css`, `src/lib/ui/{AppShell,Button,Field,Segmented,Toggle,Sheet,Toast,EmptyState}.svelte`, `src/routes/(app)/+layout.svelte`, `static/manifest.webmanifest`, Symbole, Archivo als WOFF2 mit Breiten- und Gewichtsachse samt Lizenzdatei. Test: `tests/unit/theme.test.ts`, `tests/e2e/shell.spec.ts`

**Interfaces – Produces:**
```ts
AppShell   { title: string; nav: { href: string; label: string }[]; children; detail?: Snippet }
Segmented  { label: string; options: { value: T; label: string }[]; value: T (bindable) }   // Radiogruppe
Toggle     { label: string; pressed: boolean (bindable) }
Sheet      { open: boolean (bindable); title: string; children }   // <dialog>, unten bis 719 px, sonst mittig
Field      { label: string; hint?: string; error?: string; children }
EmptyState { title: string; text: string; action?: Snippet }
showToast(text: string): void
```
Variablennamen und Werte aus Abschnitt 1 des Prototyps, hell und dunkel. Die Farben der Schachteln heißen im Theme `--accent-1` bis `--accent-6`, je mit `--on-accent-n`.

- [ ] **Step 1:** Fehlschlagende Tests:
  - Aus `theme.css` gelesen: `--ink` und `--muted` auf `--bg` und `--surface`, `--on-action` auf `--action`, `--on-accent-n` auf `--accent-n` erreichen in beiden Varianten 4,5:1.
  - Außerhalb von `theme.css` enthält `src/lib/ui` keine Hex-, `rgb(`- oder `hsl(`-Farben und keinen Treffer für `/spiel|partie|standort/i`.
  - Im Browser: Navigation bei 390 px unten, bei 768 und 1280 px links; `Sheet` fängt den Fokus, schließt mit Escape und gibt ihn zurück; eine Meldung bleibt bei offenem `Sheet` sichtbar.
- [ ] **Step 2:** Tests → FAIL. **Step 3:** Implementieren. Navigation: Spiele, Tagebuch, Statistik, Mehr. **Step 4:** Tests → PASS.
- [ ] **Step 5:** Commit `feat: Theme und Bausteine`.

### Task 11: Spieleansicht

**Files:** Create: `src/lib/games/{motifs.ts,Box.svelte,Shelf.svelte,GameDetail.svelte,GameForm.svelte}`, `src/routes/(app)/spiele/**`. Test: `tests/unit/motifs.test.ts`, `tests/e2e/spiele.spec.ts`

**Interfaces – Consumes:** `buildShelves`, `effective`, `rating`, `bestWith`, `gameRank`, Bausteine. **Produces:** `motifFor(tags: string[]): string` (SVG-Pfade; Zuordnung und Zeichnungen aus `M` im Prototyp, sonst Plättchen), `boxColor(game: Game): number` (`color`, sonst `id % 6 + 1`), Komponenten oben.

- [ ] **Step 1:** Fehlschlagende Tests:
  - `motifFor(['Stichspiel'])` liefert Karten, `motifFor([])` Plättchen.
  - Leere Sammlung: erst „Standort anlegen“, danach „Spiel hinzufügen“.
  - 5 Personen und 1 Std. zeigen genau die passenden Spiele, mit „Zu fünft am besten“ oben und „Zu fünft eher nicht“ unten.
  - Der Schalter „Nur Spiele am Standort Zuhause“ (mit dem Namen des Hauptstandorts) fehlt bei einem Standort und erscheint ab zwei.
  - Filter stehen in der Adresse und überstehen Neuladen und Zurück.
  - Umziehen mit einem Tipp in den Details; Meldung „Azul steht jetzt hier: Standort 2“.
  - Geschätzte Werte tragen „geschätzt“ und einen Knopf „Stimmt so“, der die Markierung entfernt.
  - „Was spielen wir?“ öffnet ein Blatt mit „Vorschläge kommen im nächsten Schritt. Bis dahin helfen dir die Filter.“
  - Bei 1280 px erscheinen Details in der rechten Spalte, bei 390 px als Blatt.
- [ ] **Step 2:** Tests → FAIL. **Step 3:** Implementieren; Schachtelhöhe 46, 56 oder 70 px nach Komplexität, ohne Angabe 46. **Step 4:** Tests → PASS.
- [ ] **Step 5:** Commit `feat: Spieleansicht`.

### Task 12: Partie eintragen und Tagebuch

**Files:** Create: `src/lib/games/PlayForm.svelte`, `src/routes/(app)/tagebuch/**`. Test: `tests/e2e/tagebuch.spec.ts`

**Interfaces – Consumes:** `createPlay`, `listPlays`, `updatePlay`, `deletePlay`, `listPlayers`. **Produces:** `PlayForm { gameId?: number; play?: Play }`.

- [ ] **Step 1:** Fehlschlagende Tests:
  - Von der Spieleansicht ist eine Partie mit drei Tipps eingetragen: Schachtel, „Partie eintragen“, „Partie eintragen“.
  - Zwei schnelle Klicks auf Speichern ergeben eine Partie.
  - Neuer Mitspieler lässt sich im Formular anlegen und ist danach ausgewählt.
  - Sitzung serverseitig löschen, Formular absenden: Nach der Anmeldung ist das Formular mit Datum, Mitspielern und Notiz wieder da.
  - Einträge stehen nach Monat („Dezember 2026“), neueste zuerst; ändern geht; löschen fragt „Partie löschen?“ nach.
- [ ] **Step 2:** Tests → FAIL.
- [ ] **Step 3:** Implementieren. `requestId` entsteht beim Öffnen des Formulars. Der Entwurf liegt in `sessionStorage` und wird nach Erfolg gelöscht.
- [ ] **Step 4:** Tests → PASS. Commit `feat: Tagebuch`.

### Task 13: Statistik und Mehr

**Files:** Create: `src/routes/(app)/statistik/**`, `src/routes/(app)/mehr/**`, `src/lib/server/domain/export.ts`. Test: `tests/e2e/{statistik,mehr}.spec.ts`, `tests/unit/export.test.ts`

**Interfaces – Produces:** `exportAccount(db, acc): { version: 1; exportedAt: string; locations; players; games; plays }`

- [ ] **Step 1:** Fehlschlagende Tests:
  - Jede Liste zeigt fünf Spiele, „Alle 16 Spiele anzeigen“ öffnet alle; ein Tipp öffnet die Details. Balkenbreite bei 3 von 9 Partien ist 33 % (±1).
  - In „Noch keine Partie eingetragen“ lassen sich mehrere Spiele auswählen und gemeinsam als „Schon gespielt“ oder „Noch nie gespielt“ markieren.
  - Details zeigen „6-mal, Platz 3 von 16“.
  - „Mehr“ enthält in dieser Reihenfolge: Spiel hinzufügen, Standorte, Mitspieler, Archivierte Spiele, Zugänge für KI und API, Daten exportieren, Abmelden.
  - Neuer Schlüssel wird einmal gezeigt, nach Neuladen nicht mehr; widerrufen wirkt sofort auf `/api/v1`.
  - Export enthält alle eigenen und keine fremden Datensätze, keine Schlüssel, Sitzungen und BGG-Werte.
- [ ] **Step 2:** Tests → FAIL. **Step 3:** Implementieren. **Step 4:** Tests → PASS.
- [ ] **Step 5:** Commit `feat: Statistik und Verwaltung`.

### Task 14: Eigene Bilder

**Files:** Create: `src/lib/server/images.ts`, `src/routes/(app)/spiele/[id]/bild/+server.ts`. Modify: `Box.svelte`, `GameDetail.svelte`, `GameForm.svelte`. Test: `tests/unit/images.test.ts`, `tests/e2e/bilder.spec.ts`

**Interfaces – Produces:**
```ts
saveImage(db, config, acc, gameId, bytes: Uint8Array): Promise<string>   // 1200 px und 160 px breit, WebP, unter DATA_DIR/images/<acc>/
readImage(db, config, acc, gameId, size: 'gross' | 'klein'): Promise<Buffer>
removeImage(db, config, acc, gameId): Promise<void>
```

- [ ] **Step 1:** Fehlschlagende Tests:
  - JPEG mit GPS-Angaben wird WebP ohne Metadaten und richtig gedreht.
  - Über 10 MB und über 50 Megapixel ergeben `invalid`.
  - HEIC, SVG und eine umbenannte Textdatei ergeben „Dieses Format geht nicht. Nimm ein JPEG, PNG oder WebP.“; das alte Bild bleibt.
  - Konto `b` erhält für ein Bild von `a` 404.
  - Mit Bild ersetzt es das Motiv in Schachtel und Details, nach dem Entfernen kehrt das Motiv zurück.
- [ ] **Step 2:** Tests → FAIL. **Step 3:** Implementieren; Format am Inhalt erkennen, Antwort mit `Cache-Control: private` und `X-Content-Type-Options: nosniff`, Body-Limit in der Anwendung auf 11 MB. **Step 4:** Tests → PASS.
- [ ] **Step 5:** Commit `feat: eigene Bilder`.

### Task 15: Empfohlene Spielerzahl als eigene Angabe, BGG entfernen

Ersetzt die frühere BGG-Anbindung (Entscheidung des Auftraggebers vom 19.12.2026). Frühere Tasks erwähnen BGG noch; dieser Task geht vor.

**Files:** Create: `migrations/0002_empfohlene_spielerzahl.sql`. Delete: `src/lib/server/domain/bgg-data.ts`, `tests/unit/bgg-data.test.ts`. Modify: `src/lib/games/{types,effective,rating,shelves,format,form}.ts`, `GameDetail.svelte`, `GameForm.svelte`, `src/lib/server/{config,mcp,operations}.ts`, `src/lib/server/domain/{games,import,export}.ts`, `src/env.ts`, `.env.example`, `docs/betrieb.md` und die zugehörigen Tests.

**Interfaces – Produces:**
```ts
type Estimable = 'minPlayers' | 'maxPlayers' | 'bestPlayers' | 'poorPlayers' | 'minMinutes' | 'maxMinutes' | 'complexity' | 'tags'
GameInput: bestPlayers?: number[]; poorPlayers?: number[]      // aufsteigend, ohne Doppelte, je 1–99, höchstens 20 Einträge
rating(game: Pick<Game,'bestPlayers'|'poorPlayers'>, players: number): 'best' | 'poor' | null
buildShelves(games: Game[], f): Shelf[]                        // ShelfGame, Votes, BggValues und effective entfallen
```

- [ ] **Step 1:** Fehlschlagende Tests:
  - Migration auf einer Datenbank mit Stand 1 und Spielen samt Partien und Schätzmarken: alle Daten bleiben, `bgg_data` und `games.bgg_id` sind weg, die neuen Listen sind leer.
  - `bestPlayers: [4, 3, 4]` wird `[3, 4]`. Eine Zahl in beiden Listen ergibt `invalid` mit Feld `poorPlayers`. Eine Zahl außerhalb bekannter Grenzen ergibt `invalid` am jeweiligen Feld, auch wenn ein Patch nur die Grenzen oder nur eine Liste ändert.
  - Bei 5 Personen steht `bestPlayers: [5]` oben, `poorPlayers: [5]` unten, der Rest alphabetisch dazwischen.
  - Import und MCP nehmen beide Listen und ihre Schätzmarken an; `spiele_suchen` liefert sie mit; Export enthält sie.
  - Details zeigen „2–4, am besten 3 oder 4, eher nicht 2“; das Formular ändert beide Listen; „Stimmt so“ gilt für beide.
  - `grep -rniE "bgg|boardgamegeek" src tests .env.example Dockerfile docs/betrieb.md` findet nichts.
- [ ] **Step 2:** Tests → FAIL. **Step 3:** Implementieren. Die Beschreibungen von `spiele_importieren`, `spiel_anlegen` und `spiel_aendern` bitten die KI, beide Listen zu füllen, nur soweit sie es weiß, und sie in `estimated` zu nennen. **Step 4:** Tests → PASS.
- [ ] **Step 5:** Commit `feat: empfohlene Spielerzahl als eigene Angabe`.

### Task 16: Sicherung und Abnahme

**Files:** Create: `src/lib/server/backup.ts`, `scripts/restore.ts`, `tests/e2e/{abnahme,layout}.spec.ts`, `README.md`. Modify: `docs/betrieb.md`, `src/hooks.server.ts`. Test: `tests/unit/backup.test.ts`

**Interfaces – Produces:** `runBackup(db, config, now: Date): Promise<string>` (Ordner `YYYY-MM-DD` mit `app.db` und `images/`, letzte 14 behalten), `npm run restore -- <Ordner>`.

- [ ] **Step 1:** Fehlschlagende Tests:
  - Sicherung während eines Schreibvorgangs ist lesbar (`PRAGMA integrity_check` = `ok`); Wiederherstellen in ein leeres Verzeichnis ergibt gleiche Zahlen für Spiele, Partien und Bilder.
  - `restore` bricht ab, wenn das Ziel Daten enthält. Die 15. Sicherung entfernt die älteste; ein Fehlschlag entfernt keine.
  - Abnahme: anmelden, Standort und Spiel anlegen, umziehen, Partie eintragen, in Statistik wiederfinden. Derselbe Nutzer sieht die Daten über REST und MCP, der zweite nirgends.
  - Layout: alle vier Bereiche mit 100 Spielen bei 320, 390, 768 und 1280 px, hell und dunkel: `scrollWidth <= clientWidth`, sichtbare Bedienelemente mindestens 44 px hoch, keine axe-Verstöße gegen WCAG AA (`@axe-core/playwright`). Bildschirmfotos ablegen und ansehen.
  - Protokolle des Abnahmelaufs enthalten weder Schlüssel noch Mitspielernamen noch Notiztext.
- [ ] **Step 2:** Tests → FAIL. **Step 3:** Implementieren; die Sicherung nutzt die Backup-Funktion von better-sqlite3, läuft täglich um 04:00 Uhr in Berlin und holt einen verpassten Lauf beim Start nach.
- [ ] **Step 4:** `npm run check && npx vitest run && npx playwright test` → alles PASS. Commit `feat: Sicherung und Abnahme`.
- [ ] **Step 5 – nur mit dem Auftraggeber:** Nach seiner Zustimmung ausliefern. Anmeldung mit beiden echten Konten prüfen, ein echtes Regalfoto mit Claude importieren, eine Sicherung vom Server testweise zurückspielen. Ergebnisse in `docs/betrieb.md`.

### Task 17: Motiv und acht Plakatfarben in den Daten

Entscheidung des Auftraggebers vom 19.12.2026: Richtung „Plakat“. Dieser Task legt nur Daten und Zeichenlogik an, das Aussehen folgt in Task 18 und 19.

**Files:** Create: `migrations/0003_motiv.sql`, `src/lib/games/poster.ts`, `src/lib/games/scenes.ts`, `tests/unit/poster.test.ts`. Modify: `src/lib/games/{types,form}.ts`, `GameForm.svelte`, `src/lib/server/domain/{games,import,export}.ts`, `src/lib/server/mcp.ts` und die zugehörigen Tests. Vorlage der Szenen: `b.js` und `core.js` im Arbeitsordner unter `plakat/`.

**Interfaces – Produces:**
```ts
// types.ts
MOTIFS = ['berge','vogel','planet','mars','fliesen','fabrik','burg','insel','agenten','pyramide','krone','baum','wuerfel','stift','figuren','globus','kessel','feld','mond','edelstein','zug'] as const
type MotifName = (typeof MOTIFS)[number]
GameInput: motif?: MotifName | null          // nicht in ESTIMABLE
GameInput.color: 1 bis 8
// poster.ts, rein, auch im Browser
interface Palette { sky; accent; middle; dark; light; ink; button; onButton: string }   // Reihenfolge wie PAL in b.js
PALETTES: readonly Palette[]                 // 8 Einträge, Werte wie PAL in b.js
sceneOf(game: Pick<Game,'motif'|'tags'>): MotifName
paletteOf(game: Pick<Game,'id'|'motif'|'color'>): Palette
posterSvg(game: Pick<Game,'id'|'title'|'motif'|'tags'|'color'>): string   // vollständiges <svg viewBox="0 0 300 400" … aria-hidden="true">
```

- [ ] **Step 1:** Fehlschlagende Tests:
  - Migration auf einer Datenbank mit Stand 2 und Spielen samt Partien, Bildern und Schätzmarken: alle übrigen Daten bleiben, `motif` ist leer. Gewählte Farben werden umgesetzt: 1 Rot → 3, 2 Gelb → 1, 3 Grün → 5, 4 Blau → 4, 5 Violett → 8, 6 Türkis → 7, leer bleibt leer. Die Datenbank lehnt Farbe 9 und ein unbekanntes Motiv ab.
  - `motif: 'kessel'` wird über Formular, REST, MCP und Import gespeichert und von Suche, Export und Detail geliefert; `motif: 'drache'` ergibt `invalid` mit Feld `motif` und nennt alle 21 erlaubten Werte; `null` leert es.
  - `sceneOf`: gesetztes Motiv gewinnt; sonst bestimmt das erste bekannte Schlagwort die Szene nach `ERSATZ` in `b.js`, erkannt wie bisher am Wortanfang über `textKey`; sonst `figuren`.
  - `paletteOf`: gewählte Farbe gewinnt; sonst die Farbe des gesetzten Motivs nach `PF`; sonst fest nach `id`.
  - `posterSvg`: zweimal dasselbe Spiel ergibt denselben Text; alle 21 Szenen in allen acht Farbsätzen enthalten weder `NaN` noch `undefined`; ein Titel wie `"><script>` und ebensolche Schlagwörter kommen im Ergebnis nicht vor.
  - Jeder Farbsatz: `ink` auf `sky` und `onButton` auf `button` mindestens 4,5:1.
- [ ] **Step 2:** Tests → FAIL. **Step 3:** Implementieren. Die Szenen als lesbaren, typisierten Code übernehmen, nicht als minifizierte Zeilen. Das Formular bekommt eine Auswahl „Motiv“ (erster Eintrag „Automatisch nach der Art“) mit verständlichen deutschen Namen, etwa „Würfel“ und „Edelstein“, und acht Farben: Gelb, Hellblau, Orange, Nachtblau, Hellgrün, Rosa, Petrol, Flieder. Die Beschreibungen von `spiele_importieren`, `spiel_anlegen` und `spiel_aendern` bitten die KI, das Motiv zu wählen, das am besten zum Thema des Spiels passt, und es wegzulassen, wenn keines passt. **Step 4:** Tests → PASS.
- [ ] **Step 5:** Commit `feat: Motiv und Plakatfarben`.

### Task 18: Plakat – Theme, Rahmen, Sammlung und Spielseite

**Files:** Create: `src/lib/games/Poster.svelte`, `src/lib/games/PosterTile.svelte`, `src/lib/games/PosterWall.svelte`. Delete: `Box.svelte`, `Shelf.svelte`, `Motif.svelte`, `motifs.ts` samt Test, Paket `@fontsource-variable/archivo`. Modify: `src/lib/ui/*`, `src/app.html`, Manifest und Symbole (`scripts/render-icons.ts`), `GameDetail.svelte`, `src/routes/(app)/+layout.svelte`, `DetailColumn.svelte`, `detail.svelte.ts`, `src/routes/(app)/spiele/(liste)/**` und die zugehörigen Tests. Neue Pakete: `@fontsource/caprasimo`, `@fontsource-variable/instrument-sans`.

Verbindlich für das Aussehen ist `docs/design/plakat.html` mit `plakat/b.css`; Vergleichsbilder liegen in `.superpowers/design/screens/b-*`.

- [ ] **Step 1:** Fehlschlagende Tests:
  - Farben, Schriften und Radien kommen nur aus `theme.css`, in Hell und Dunkel mit den Werten aus `b.css`; die acht Farbsätze bleiben in `poster.ts`. `src/lib/ui/` enthält weiterhin keine Brettspielbegriffe.
  - Navigation: bis 719 px unten mit Symbol und Text, ab 720 px oben mit „Brettspiele“ links und den Bereichen rechts. Die Symbole übergibt die App dem Rahmen, sie stehen nicht in `AppShell`.
  - Sammlung: zwei Plakate nebeneinander bei 390 px, sechs bei 1280 px; Titel, Personen, Dauer, Empfehlung und fremder Standort stehen unter dem Plakat, nie darauf. Ein eigenes Bild füllt dieselbe Form; lädt es nicht, erscheint das Plakat.
  - „Was spielen wir?“ ist die rote Fläche oben mit drei Plakaten aus der eigenen Sammlung (bei weniger Spielen feste Beispielszenen) und öffnet weiter nur das Hinweisblatt; die Unterzeile verspricht nichts, was es noch nicht gibt.
  - Spielseite: bei jeder Breite bildschirmfüllend in den Farben des Plakats, Plakat oben, ab 720 px links. Schließen, Escape und Zurück führen an dieselbe Stelle der Sammlung; der Fokus kehrt zum Plakat zurück. Die feste rechte Spalte entfällt. Alle bisherigen Angaben und Aktionen bleiben erreichbar, auch „Stimmt so“, Umziehen, Bearbeiten, Archivieren und Löschen.
  - Fehler- und Gefahrentexte sind auf allen acht Farbsätzen lesbar (mindestens 4,5:1).
  - 100 Spiele: die Sammlung bleibt flüssig; Plakate außerhalb des Bildschirms kosten keine Darstellung (`content-visibility` oder gleichwertig), und Suche und Sprung zum gewählten Spiel funktionieren weiter.
- [ ] **Step 2:** Tests → FAIL. **Step 3:** Implementieren. Bestehende Tests nur anpassen, wo sich Aufbau oder Wortlaut absichtlich ändert; `layout.spec.ts` (kein seitliches Scrollen, 44 px, axe) bleibt in seiner Strenge. **Step 4:** Tests → PASS; Bildschirmfotos bei 320, 390, 768 und 1280 px in Hell und Dunkel neben die Vergleichsbilder legen und ansehen.
- [ ] **Step 5:** Commit `feat: Plakat-Design für Sammlung und Spielseite`.

### Task 19: Plakat – Tagebuch, Statistik, Formulare und Mehr

**Files:** Create: `src/lib/games/MonthCalendar.svelte`. Modify: `src/routes/(app)/{tagebuch,statistik,mehr}/**`, `src/routes/(app)/spiele/neu`, `src/routes/(app)/spiele/[id]/bearbeiten`, `src/lib/games/{GameForm,PlayForm,NameForm,PickList,PictureField,RankList}.svelte`, `diary.ts`, Anmelde- und Fehlerseite, `README.md` und die zugehörigen Tests.

- [ ] **Step 1:** Fehlschlagende Tests:
  - Tagebuch: je Monat ein Kalender, Montag zuerst; Tage mit Partien zeigen das kleine Plakat, heute ist umrandet. Bei mehreren Partien am Tag steht die neueste im Kalender. Der Kalender ist für Vorleseprogramme ausgeblendet, denn die Liste daneben enthält alles. Februar im Schaltjahr und Monate, die am Sonntag beginnen, stimmen.
  - Statistik: Das meistgespielte Spiel steht groß in seinen Farben; teilen sich mehrere Platz 1, steht das erste groß und die übrigen behalten in der Liste „1.“. Danach Plätze mit kleinem Plakat und Balken. Alle bisherigen Listen, Plätze, „Alle … anzeigen“ und die Mehrfachauswahl bleiben.
  - Partie-Formular trägt oben die Farben des Spiels. Im Spielformular zeigt eine Vorschau das Plakat und folgt Titel, Art, Motiv und Farbe sofort.
  - Standorte, Mitspieler, Archiv, Zugänge, Export, Anmeldung, Fehlerseite und alle Leerzustände benutzen die neuen Bausteine; nirgends bleiben Schachtel, Regal oder alte Farben (`grep -rniE "schachtel|regalbrett|archivo|--accent-" src` findet nichts; „Regalfoto“ und die Schachtelangabe zur Spielerzahl in Kommentaren sind erlaubt).
- [ ] **Step 2:** Tests → FAIL. **Step 3:** Implementieren. **Step 4:** Tests → PASS; Bildschirmfotos wie in Task 18, zusätzlich alle Formulare und Leerzustände.
- [ ] **Step 5:** Commit `feat: Plakat-Design für Tagebuch, Statistik und Verwaltung`.

## Was auf den Auftraggeber wartet

| Wann | Was | Ohne das |
|---|---|---|
| Task 4 | öffentliche Adresse, Erreichbarkeit und Client in authentik | Risiko bleibt offen, Task 5 bis 14 gehen weiter |
| Task 16 | Zustimmung zur Auslieferung, Regalfoto, Zugang für den Freund | App läuft nur lokal |
