> **Historical document.** It predates later features such as German i18n and key expiry. See [README](../../../README.md) and [docs/operations.md](../../operations.md) for the current state.

> Originally written in German under the working title “Brettspiele”.

# Boardrobe, step 1: collection and diary

As of 2026-12-18, approved by the client. Changed on 2026-12-19: the connection to BoardGameGeek is dropped, and the AI enters the recommended player count. [Brief]

Labels: **[Brief]** was decided this way by the client. **[Proposal]** is a decision by Claude that nobody has explicitly agreed to yet.

## Why

Before game nights there is a long discussion about what to play. In the end the app should settle that discussion with a fitting suggestion. For that it needs to know which games exist, where they are kept and what was played when. Step 1 creates this foundation and is useful on its own.

Starting point: about 100 games, recorded nowhere so far. There are probably two locations, with 99% of the games at one of them. A game at the other location is out of reach on the night.

## Goals

- The collection can be recorded with the help of an AI through an interface, instead of typing in 100 games. [Brief]
- On a phone it is quick to see which games are at a location and suit the group.
- A play is logged in a few seconds.
- The design works on a phone first and is reusable. [Brief]

## Not in step 1

- Suggestions in a conversation, rejections and their statistics: step 2 [Brief]; a simple suggestion by rules came before it (#26)
- Image recognition in the app: the AI that accesses the app through the interface takes care of that. [Brief]
- Shared collections: accounts stay separate for now. [Brief]
- An AI of its own or AI keys in the app
- Connection to BoardGameGeek or other game databases: the AI enters the details through the interface. [Brief]
- Scores, expansions as a type of their own, offline use [Proposal]

The app would have failed if recording or logging is a chore or if an account sees another's data.

## Users and sign-in

- There are two accounts to begin with, the client and a friend with a collection of their own. [Brief]
- Sign-in works through standard OpenID Connect and is not tailored to one provider. The client uses their existing authentik for it. [Brief] Authorization code with PKCE is used.
- The friend gets an account at the same provider, authentik here. Who may use the app is regulated only there. [Proposal]
- The account is created automatically at the first sign-in. The keys are `issuer` and `sub`, not the email address. [Proposal]
- Players are names within the respective account and need no access. [Brief]
- There are no roles and no administration interface.

## Data

Every record belongs to exactly one account. Every access is restricted to it on the server; records of others behave as if they did not exist.

| Object | Required | Optional |
|---|---|---|
| Location | Name (unique within the account) | |
| Game | Title, location | Players min/max, best with (player counts), not great with (player counts), playing time min/max in minutes, complexity (light, medium, heavy), tags (several keywords), note, motif (otherwise by the tags), poster colour (otherwise automatic), own picture, played before the app (yes, no, unknown) |
| Player | Name (unique within the account) | |
| Play | Game, date | Location (pre-filled with that of the game), players, note |

Rules [Proposal]:

- One entry stands for one copy. Whoever owns a game twice creates it twice.
- Only title and location are required. Missing details are shown as unknown. If the classification or the selection by player count and time therefore does not fit, these games appear separately under “Missing details”.
- Details estimated by the AI carry the mark “estimated” per field. It disappears as soon as you change or confirm the field in the interface.
- Games with plays are archived instead of deleted, so that the diary stays complete. Games without plays can be deleted.
- A location can only be deleted once no game is kept there any more. Earlier plays keep its name.
- “Played before” (played before the app) is unknown if nothing is given. It can be set in the form, in the import and through the interfaces, also for many games at once. Individual earlier plays do not have to be entered after the fact.
- A move changes only the current location, not earlier plays.
- A play has a date without a time of day, in the time zone Europe/Berlin. Several plays on the same day are possible. The app additionally stores the time of entry.

## Recommended player count

The app shows with how many people a game works well. [Brief] The design is a [Proposal].

- Every game can carry two lists of player counts: “best with” and “not great with”. Both are optional, can be estimated and can be changed in the form.
- The AI enters them at import or later and names them as estimated as long as nobody has confirmed them.
- No number is in both lists. If the allowed player count is known, all numbers lie within it.
- When you pick a player count, games with “best with” are at the top of each shelf and those with “not great with” at the bottom, each with text under the poster. Games are only filtered out by the allowed player count.

## Artwork

- Every game has artwork that fits the game. [Brief] Without a picture of its own this is a drawn poster: one of 21 scenes (such as mountains, castle, cauldron, train) in one of eight colour sets. The same game always has the same poster. [Brief: direction “Poster”]
- The scene is determined by the field “Motif”. The AI sets it when recording, to fit the game, and it can be changed in the form. If it is missing, a fallback scene according to the tags applies. The motif is decoration and not a detail, so it carries no “estimated” mark. [Proposal]
- Optionally, a picture of your own can be uploaded: large in the detail view, small in the collection, in the same place and the same shape as the poster. Text never lies directly on the picture. [Brief: optional; design is a Proposal]
- JPEG, PNG and WebP up to 10 MB, shrunk and re-encoded by the server, without metadata, retrievable only in the own account and part of the backup. No embedding of foreign picture addresses.

## Interface

The interface is in English. (The German original said German; the project switched to English when the app was renamed Boardrobe.) The clickable prototype `docs/design/poster.html` shows the look and structure; its code is throwaway code.

- **Games:** divided by playing time: up to 30 min, over 30 to 60 min, over 1 hour, last “Missing details”. The longest given playing time counts. Within a section alphabetical, with a chosen player count first by recommended player count. In addition there is the search by title, the choice “How many of you?” (all, 1 to 7), the choice “How much time do you have?” (any, up to 30 min, up to 1 h, up to 2 h) [Brief] and a switch for games at the main location (“Only <main location>”). The switch appears only from two locations; which one is the main location is set under “My stuff”. Games at other locations carry the location under the poster. Filters by complexity and tags are dropped in the interface; the interfaces support them. [Proposal after criticism of the first filter logic] The detail view shows details and latest plays; moving a game works there with one tap.
- **What shall we play?:** the button at the top of the games view. [Brief] It opens a sheet that suggests exactly one game by simple rules, without AI (#26); step 2 (#9) adds the conversation and can build on these rules (`src/lib/games/suggest.ts`).
  - The sheet asks for players and time, taking over the choices of the games view, and answers at once below them: poster, title and the reason in one line (“Fits four players, up to 45 min. Not played for three months.”). “Let’s play this” opens the form for a play, “Another one” shows the next game. A game that was passed over does not come again until the sheet is closed. Answers in the sheet do not filter the collection.
  - From two locations, the sheet also asks where you are: one of your locations or any. It starts with the main location, whatever the games view shows. [Brief: choice from the locations instead of a switch]
  - Order: games that fit for certain before those for which an answer depends on a missing detail, which the sheet points out; within both, “best with” first and “not great with” last; within these groups by chance. The chance grows with the days since the last play, up to a year; never played counts like a year.
  - If nothing fits, the sheet names the fewest conditions that already rule out every game.
- **Add game:** was under “More” at first. [Brief] The games view offers it directly: in its empty state, and once the collection has games as a quiet link “+ Add game” next to the search and as a quiet tile after the last game, shaped like a game without a poster (dashed outline, “?”), so that it does not compete with “What shall we play?”. [Changed after issue #1] When a search finds no game, “No game fits” offers to add the searched title, and the form opens with it filled in. [Issue #8]
- **Diary:** plays by month, newest first. Log, edit, delete. The date is today, the location is that of the game, players are optional and can be created right there.
- **Stats:** Each statistic shows the actual games, first the top five, all on request. A tap opens the game. [Brief] The rank is shown in front of each game, except for never played games; with the same count, games share a rank. The detail view names the rank by plays. Who won a play is not recorded. [Proposal] The lists are: most played, not played for a long time (last play the longest ago), never played. Under “never played” are only games without a play that are marked as not played before. Games without a play marked “yes” or “unknown” are under “no play logged yet”. Bars are proportional to the count. Title and value are above the bar. Archived games count only under “most played”.
- **My stuff** (called “More” until #14): three groups in plain language. Your shelf: “Where your games are” (locations), “Categories”, “Archive” (archive). Your people: “Who you play with”. Your account: “Connect agent” (a guide in three steps, with the keys for programs at the bottom under “For developers”), “Save a copy” (export as JSON), “Sign out”.
- **Title bar** (#14): below 720 px, every page has a bar at the top that is set apart and stays in place while scrolling, with the title and, where there is one, the way back. In the games view it contains the search; the filters scroll away. The page of a game has a bar in the colour of the poster that shows the title once the heading has scrolled away. From 720 px the navigation is the fixed bar.
- **Motion** (#15): answers a tap, shows what changed and is short. A poster grows into the page of its game and returns to its place; buttons, posters and entries give way when pressed; the mark in the bar glides to the next section; a logged play is announced with a hopping meeple; the bars in Stats grow once. Nothing moves by itself, and with “reduce motion” nothing moves at all. Drawn posters have the grain of paper and a slight shadow.

On first start, an empty state leads to creating the first location and then the first game.

## Theme and layout

The brief is a theme and layout that is usable “always”. Assumption: for all further steps of this app and transferable to other projects of your own. [Proposal]

**Three separate layers:**

1. **Theme:** colours, type, spacing and radii as CSS variables in one file, with a light and a dark variant following the system setting. For another project, you change only this file.
2. **General building blocks:** app shell, button, field, filter button, sheet/dialog, message, empty state. They contain no board game terms and no fixed look outside the theme.
3. **Board game specific:** the posters.

A package or repository of its own is created only when a second project needs it.

**Guiding idea:** Every game gets a drawn poster. The collection is a gallery, one section per playing time; the single game is a full page in the colours of its poster. Everything else stays calm. [Brief: choice of 2026-12-19 from three directions]

**Type:** Caprasimo for headings, Instrument Sans for everything else. Both are shipped with the app and not loaded from Google.

**Layout by width:**

| Width | Navigation | Content | Game | Forms |
|---|---|---|---|---|
| up to 719 px | bar at the bottom | two posters side by side | full page, poster on top | sheet from below, game form as a page |
| from 720 px | bar at the top | as many posters as fit | full page, poster left, details right | dialog, game form as a page |
| from 1100 px | bar at the top | entry and filters side by side, posters below | as from 720 px | as from 720 px |

**Quality:** no sideways scrolling from 320 px, tap targets at least 44 px, contrast to WCAG AA, fully operable by keyboard, reduced motion is respected. Colour is never the only carrier of information. The app can be put on the home screen.

## Interfaces

REST and MCP use the same business logic as the interface, with the same checks and account boundaries. [Brief: interface for AI; design is a Proposal]

**Functions:** search, create, change, move and archive games; import games in bulk; list and create locations and players; list, log, change and delete plays; query stats. Permanently deleting games and locations is only possible in the interface.

**Bulk import:**

- up to 200 games per call, location and estimated fields per game
- dry run that only shows the result and saves nothing
- The same title, ignoring upper and lower case, at the same location counts as a duplicate and is skipped; at another location it is created and reported.
- Faulty rows are reported; either everything valid is saved or, on a technical error, nothing.

Typical flow: the AI gets a shelf photo, recognises titles, adds details, shows the list and, after approval, starts the import.

**Access:**

- **Claude (web, desktop, phone):** MCP over HTTP with OAuth through the same OIDC provider. A client is set up there permanently, and its credentials are entered in Claude. Automatic registration is not assumed, because its availability in the free authentik version is unclear. The app checks issuer, recipient and expiry of the token and assigns it to the account through `sub`.
- **REST, scripts and MCP programs with a fixed key:** personal keys, created under “My stuff”. They are shown once, stored only as a hash, can be named and revoked, and optionally are read-only.

The connection Claude, authentik and app is the biggest technical risk. It is tried out first, with a minimal function without real data. For that, app and authentik must be reachable from the internet, because Claude connects from the cloud. If it fails or reachability is not wanted, the way with a personal key through Claude Code remains. Photo import on the phone is then dropped.

## Technology and operation

The client wanted an independent consideration without a look at their existing repos. Everything here is a [Proposal]:

- one application in TypeScript with SvelteKit for interface, REST and MCP
- SQLite with versioned migrations
- delivery as one container behind the existing HTTPS access, database on a persistent volume
- configuration through environment variables: public address, OIDC issuer, client data, allowed token recipients, session secret
- daily consistent database backup into a configured directory; taking it away belongs to the server infrastructure
- endpoint for the health check; logs without tokens, names and notes

**Open, decision of the client:** under which public address the app is to run and whether authentik is reachable from the internet. Both are needed already for the connection test at the start. The rest of development runs locally with a test sign-in service. Changes to authentik and to the server are made only with explicit approval.

## Done when

1. Sign-in through OpenID Connect works, tried out with authentik, and two accounts are demonstrably kept apart across interface, REST and MCP.
2. A real shelf photo leads, with Claude, to imported games at the right location.
3. A play without players is logged from the games view with at most three taps.
4. The four areas have been checked at 320, 390, 768 and 1280 px in light and dark.
5. Business rules, import and account separation are covered by automated tests; the path sign in, create game, move, log play is covered by a browser test.
6. A data backup has been restored successfully once.

## Outlook on step 2

A conversation in the app suggests exactly one game each time. [Brief] Rules filter by location, group and time, the AI chooses and gives reasons. Rejections with or without a reason apply for the evening and feed into a statistic. Step 1 contains only the entry button for this, but no unused tables; the structured game data and the diary are enough as a foundation.
