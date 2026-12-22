# Boardrobe #75: usability and accessibility review

Reviewed: commit e23ccd0 (includes PR #74), local production build, headless Chromium 161, 22 December 2026.
Standard: WCAG 2.2 AA. No app code was changed. Sharing (#42) and the forgiving title search (#62) were left out.

**1 blocks, 12 make a task much harder, 17 minor.** All are observed unless marked *suspected*.
"Focus on BODY" means that the focus is lost: the browser starts again at the top of the page or, in a dialog, nowhere.
Sizes: small = fix in #75, large = own issue. "Look" = the fix changes what sighted people see, so show variants first.

## Overview

| ID | Severity | Finding | Where | WCAG | Size | Look |
|---|---|---|---|---|---|---|
| B1 | Blocks | In a low window the bars of the games list cover the focused game | games list, PageBar, AppShell | 1.4.10, 2.4.11 | small to medium | yes, low windows only |
| H1 | Much harder | Spaces missing in accessible names ("DieSiedlervonCatan") | Words, GameForm summary | 1.3.1, 4.1.2 | small | no |
| H2 | Much harder | Focus lost after delete, retire, merge and marking games | diary, NamedList, LabelPage, players, stats | 2.4.3 | small | no |
| H3 | Much harder | Focus lost when an action fails, because the button is disabled while sending | Sender and its buttons | 2.4.3 | small | no |
| H4 | Much harder | "That didn't work" is off-screen, behind the header, or not announced | GameForm, PlayForm, ExpansionForm, NameForm | 4.1.3 | small | slightly |
| H5 | Much harder | Confirmation question is not tied to the focused button | Confirm, RotateKey | 1.3.1 | small | no |
| H6 | Much harder | Back discards a play that is being logged, without asking | LinkedSheet | usability | small to medium | no, existing question |
| H7 | Much harder | Leaving the game form discards changes without asking | GameForm, new/edit pages | usability | medium | existing question in a new place |
| H8 | Much harder | Saving a play from the diary jumps to the top; the focused row is off-screen | diary | 2.4.3, usability | small | no |
| H9 | Much harder | Merging categories or tags cannot be undone, but is not confirmed | LabelPage | 3.3.4 (good practice) | small | yes, existing question |
| H10 | Much harder | At 200% text, labels overlap in the bottom bar and in the choice of AI | AppShell, Segmented | 1.4.4 | medium | yes, large text only |
| H11 | Much harder | Messages vanish after 5 s, even errors and even while focused | Toast | 2.2.1, 2.4.3 | small | slightly |
| H12 | Much harder | Filters disappear from under the focus; one is unreachable by Tab in a low window | games list | 2.1.1, 2.4.3 | medium | possibly |
| M1 | Minor | A message is announced twice when a sheet opens and closes | Toast | 4.1.3 | small | no |
| M2 | Minor | A typed name left with Tab is not offered as winner | TokenField | usability | small | slightly |
| M3 | Minor | "Jonas added." does not say whether guest or new person | TokenField, texts | usability | small | no |
| M4 | Minor | Field error stays after the field was corrected | Sender, forms | usability | small | slightly |
| M5 | Minor | Only one error is reported per attempt | server validation | 3.3.1 (met) | large | no |
| M6 | Minor | Required fields are not marked; "optional" is used inconsistently | GameForm, PlayForm | 3.3.2 | small | yes |
| M7 | Minor | Focus does not return to where a game or play was opened from | stats, game page, suggestion | 2.4.3 | medium | no |
| M8 | Minor | Panel with the new key gets the focus but has no role or name | access | 4.1.2 | small | no |
| M9 | Minor | Leaving the page while a new key is shown loses it without warning | access | usability | small | existing question |
| M10 | Minor | Hint on complexity is inserted together with its live region (*suspected* silent) | GameForm | 4.1.3 | small | no |
| M11 | Minor | Escape does not cancel a question; in a sheet it closes the whole sheet | Confirm, RotateKey | usability | small | no |
| M12 | Minor | Focus lost after "Remove picture" | PictureField | 2.4.3 | small | no |
| M13 | Minor | After adding the first location: no message, focus lost | games list, empty account | 2.4.3, 4.1.3 | small | no |
| M14 | Minor | "Show older" focuses a play outside the visible area at 390 px | diary | 2.4.7 | small | no |
| M15 | Minor | High contrast, light: icon of the current section is invisible | AppShell | 1.4.11 | small | only in high contrast |
| M16 | Minor | English titles are partly marked as German | Words | 3.1.2 | medium | hyphenation may change |
| M17 | Minor | Opening a game while offline ends on the browser's error page | whole app | usability | large | yes |

## Blocks

### B1 Bars cover the games in a low window
- **Task, place:** find and open a game. `src/routes/(app)/games/(list)/+layout.svelte` (slim row, l.186-211), `src/lib/ui/PageBar.svelte` l.70-107, `src/lib/ui/AppShell.svelte` l.74-83 and l.154-168.
- **Steps:** window of 320 x 256 px (1280 x 1024 at 400% zoom), 30 games, press Tab until the first games.
- **Observed:** title and search 112 px, slim filter row about 64 px and bottom bar 63 px stay in place, about 17 px remain for games. 20 to 25 of 25 test points of a focused tile are covered. At 640 x 360 (phone on its side) it is 15 of 25. At 844 x 390 the desktop layout applies and only 5 of 25 are covered.
- **Expected:** a focused game is visible and the list can be read.
- **Fix:** below a height of about 500 px, let title, search and filter row scroll away with the page, and reduce scroll-padding accordingly. Possibly also the bottom bar.
- **Evidence:** `shots/list-tab-320.png`, `log-filters-320x256.txt`, `log-filters-640x360.txt`.

## Makes a task much harder

### H1 Spaces missing in accessible names
- **Place:** `src/lib/games/Words.svelte` l.31 (used by game tiles, stats and archive rows, the suggestion's heading), `src/lib/games/GameForm.svelte` l.491-496.
- **Observed:** Chromium's accessibility tree says "DieSiedlervonCatan 2–4 players", "TickettoRide", "Spiel12", "links1 filled in". The space is a text node of its own next to Svelte's comment nodes and is dropped. The same happens in a minimal page without the app. Playwright's own snapshots do show the space, so existing tests cannot see it.
- **Expected:** "Die Siedler von Catan".
- **Fix:** put the space inside the preceding `span`; in the minimal page this gives the right name. Check line breaking, since some words are `inline-block`. Test it with CDP `Accessibility.getFullAXTree`.
- **Open:** what TalkBack and NVDA really say (device check).

### H2 Focus lost after successful actions
- **Steps and places:** delete a play from the diary (`diary/[id]/+page.svelte`); delete a location or person, retire a person, merge a category (`more/NamedList.svelte` l.57-63, `more/players/+page.svelte`, `more/LabelPage.svelte` l.38-64); mark games in the statistics (`stats/+page.svelte` l.54-66).
- **Observed:** focus on BODY at 390 and 1280 px. The next Tab reaches the skip link, or "Dismiss message" at the end of the page.
- **Expected:** focus on the neighbouring row, the heading or `#content`. Archiving, restoring and revoking a key already do this.
- **Fix:** if the opener is gone when a sheet closes, focus `#content`. In the statistics, focus the next checkbox or the heading.

### H3 Focus lost when an action fails
- **Place:** `src/lib/games/sender.svelte.ts` l.24-55 and every `disabled={…busy}`.
- **Steps:** "More" > locations > edit a location that holds games > Delete > Yes, delete.
- **Observed:** the alert appears, but focus is on BODY and still is after the next Tab. The browser drops the focus when the button is disabled. It is timing-dependent: with a very quick failure (offline) the button usually keeps it, though the expansion form at 390 px lost it even then.
- **Fix:** `Sender` already ignores a second submit, so use `aria-disabled` instead of `disabled`, or restore the focus after a failure without a field.

### H4 General failure message is not seen or heard
- **Place:** `GameForm.svelte` l.344, `PlayForm.svelte` l.177, `ExpansionForm.svelte` l.69, `NameForm.svelte` l.60 with `sender.svelte.ts` l.34-38.
- **Steps:** go offline, change something, submit with the button at the end of the form.
- **Observed:** in the game form the message is 1551 px above the visible area (390 px; 1108 px at 1280). In the play sheet at 390 px it is behind the sheet's header. Seen with the eyes, nothing happens (`shots/offline-edit-game-390.png`, `shots/offline-log-play-390.png`). When adding a location it is visible at the field, but it is no live region and the focus stays on the button, so nothing is announced.
- **Expected:** visible next to the button and announced. The key form does this right.
- **Fix:** show the general message directly above the buttons, or scroll to it and focus it; in `NameForm`, use `role="alert"` for messages without a field.

### H5 Confirmation question is not announced
- **Place:** `src/lib/ui/Confirm.svelte` l.30-43, `more/access/RotateKey.svelte` l.31-37.
- **Observed:** "Delete" is replaced by a question and the focus moves to "Cancel". The question is a plain paragraph without any relation to it, so a screen reader is expected to say only "Cancel, button". What will be deleted, and that games lose a category, goes unheard.
- **Fix:** `role="group"` with `aria-labelledby` pointing to the question. What is spoken is part of the device check.

### H6 Back discards a play being logged
- **Place:** `src/routes/(app)/LinkedSheet.svelte`.
- **Observed:** Escape and Close ask "Discard entries?"; the browser's Back (the back gesture on a phone) closes the sheet at once. Forward shows an empty form.
- **Fix:** ask in `beforeNavigate` too, or keep the draft and offer it again.

### H7 Leaving the game form discards changes
- **Place:** `src/lib/games/GameForm.svelte` l.647, `games/new`, `games/[id]/edit`.
- **Observed:** after changing the title, Cancel, the back arrow and links in the navigation leave at once. On returning, the old title is there. This is the longest form of the app, and the short play sheet does ask.
- **Fix:** the same question whenever something was changed. Share the solution with H6.

### H8 Saving a play jumps to the top
- **Place:** `diary/[id]/+page.svelte` l.30, `diary/new/+page.svelte` l.49.
- **Steps:** 390 px, scroll down the diary, open a play, change and save it.
- **Observed:** scroll position 851 becomes 0; the focus is on the right row, but off-screen.
- **Fix:** pass `reset: false` to `goto`, as the links there already do. Observed for editing; the same call for a new play was only read.

### H9 Merging is not confirmed
- **Place:** `src/routes/(app)/more/LabelPage.svelte` l.38-64.
- **Observed:** the hint says it can't be undone, and one press on "Merge" does it. Deleting, which is no worse, asks.
- **Fix:** use the existing `Confirm` and name both categories. WCAG 3.3.4 strictly covers other kinds of data; this is a usability finding.

### H10 Overlapping labels at 200% text
- **Place:** `src/lib/ui/AppShell.svelte` l.84-97 and l.143-149, `src/lib/ui/Segmented.svelte` l.45-72 (access page), game facts.
- **Steps:** 390 or 320 px wide, root font size 200%. The app follows the phone's text size (`text-scale` in `app.html`), so this concerns people with large text on the phone.
- **Observed:** "Tagebuch" and "Statistik" run into each other and the icon is cut at the top. "Claude", "Claude Code", "Codex", "Andere" overlap. Facts break inside words ("unbek-annt"); a visually hidden or clipped rank text was also flagged by the script but not confirmed by eye. The edit form scrolls sideways by 9 px (19 px at 320) and the access page by 7 px (18 px).
- **Fix:** let the bar grow and shorten or stack its labels, and give the AI choice fewer columns when its text does not fit.
- **Evidence:** `shots/s1.png`. Text spacing (1.4.12) caused no overflow.

### H11 Messages vanish after 5 seconds
- **Place:** `src/lib/ui/Toast.svelte` l.9 and l.18-29.
- **Observed:** also for messages one has to act on ("Select some games first."). Pointing at the message or focusing its button does not stop the timer; when it ends, or after dismissing it by keyboard, the focus is on BODY. At 1280 px the message covered the "Played before" button it was about (`shots/statspick-1280.png`).
- **Fix:** pause while hovered or focused, return the focus afterwards, and show errors and instructions at their place without a timer.

### H12 Filters disappear from under the focus
- **Place:** `src/routes/(app)/games/(list)/+layout.svelte` l.186-214.
- **Observed:**
  - 320 x 256: Tab to "Only <location>" scrolls it to a place where the filters become `inert`. Focus goes to BODY, the next Tab to the first game. The switch cannot be reached by Tab, and the slim row does not offer it.
  - 390 x 800: focus the switch, scroll with the wheel: focus lost, the next Tab continues at the first game.
  - 390 x 800: choose 7 players in the slim row so that nothing matches. The page gets short, the slim row is removed, focus is on BODY.
- **Fix:** do not swap while the focus is in either part, or move it to the matching control. B1's fix may remove the first case.

## Minor

- **M1 Message announced twice.** Add a location, then open and close a sheet within 5 s: "“Neu” has been added." is written into the status region again. `Toast.svelte` l.43-50. Fix: remember spoken messages by id, whichever outlet is showing them.
- **M2 Typed name stays plain text.** Type a name in "Who played?" and press Tab: no chip, and the person is not offered under "Who won?", but is saved as a guest. `TokenField.svelte` l.214. Fix: turn it into a chip on leaving the field, or count it for the winners.
- **M3 "Jonas added."** does not say that Jonas is a guest or was added to the people. Fix: two sentences.
- **M4 Old error stays.** Submit a play without a game, choose one: "Choose a game." and `aria-invalid` stay until the next submit. Fix: clear the message when that field changes.
- **M5 One error at a time.** The server stops at the first error, so three mistakes take three attempts. Large; own issue if wanted.
- **M6 Required fields.** Title and location (game form) and game (play form) are not marked in the text or by `aria-required`. "(optional)" is on a few fields only, although nearly all are optional. `GameForm.svelte` l.349-380. Fix: mark the required ones.
- **M7 Way back.** Returning from a game opened in the statistics: focus on BODY. Closing "Log a play" opened on the game page: focus on the back arrow. Suggestion > "Let's play this" > Escape: the game's page rather than the suggestion.
- **M8 Panel with the new key** is a `div tabindex="-1"` without role or name (`more/access/+page.svelte` l.171). Fix: `role="group"` and `aria-labelledby`.
- **M9 New key lost.** Leave the page by the navigation while the key is shown: no warning, and Back does not show it again. The key can be rotated, so it is repairable.
- **M10 Complexity hint.** `GameForm.svelte` l.442-455 adds the live region together with its text. *Suspected:* not announced. Fix: keep an empty region in the page.
- **M11 Escape and questions.** On a page nothing happens; in a sheet the whole sheet closes. Fix: Escape cancels the question first.
- **M12 "Remove picture"** replaces the button by "Keep"; focus on BODY. `PictureField.svelte` l.119-128. Fix: focus the new button, as `discard` does with the field.
- **M13 First location.** In an empty account, adding it replaces the form by "Noch nichts im Regal". Focus on BODY and nothing is announced. Fix: focus the heading.
- **M14 "Show older"** (more than 100 plays) focuses the first new play with `preventScroll`; at 390 x 800 it starts at y = 1026. `diary/+layout.svelte` l.37-43. Fix: scroll it into view.
- **M15 High contrast, light.** The current section's icon is white on white; its label is visible and underlined. `AppShell.svelte` l.117 and l.225-229. Fix: `color: LinkText` or `CanvasText` for the icon.
- **M16 Language of titles.** For hyphenation, capitalised words from five letters get `lang="de"`. In the English interface "Terraforming" and "Expedition" are marked German and "Mars" is not. *Suspected:* the voice changes within a title. `Words.svelte` l.23-28. Decide after the device check.
- **M17 Offline.** Pressing a game while offline leaves the app for the browser's error page. Fix: stay and show a message; own issue.

Advisory only: links that open a new tab do not say so; the statistics sheet does not change the page title.

## What was fine

- **Keyboard:** sensible Tab order on 22 pages, a visible focus ring everywhere, working skip link, no trap. Sheets and the game page keep the focus inside, start at Back or Close and return to the tile or row.
- **After saving:** adding, editing, archiving and deleting a game, expansions (add, edit, delete), "Looks right", moving a game between locations, creating, copying, rotating and revoking keys, choosing the language, export.
- **Escape and Back** close the game page and sheets and restore the position. Escape clears the search.
- **Live regions:** match count, suggestion and most messages once and in the interface language.
- **Errors at fields:** linked by `aria-describedby`, marked by `aria-invalid`, focused, also in closed groups.
- **Structure:** headings, landmarks, page titles, `html lang`, states of switches and radio buttons. The calendar is hidden from screen readers; the list beside it says the same.
- **Contrast** (computed from the theme): text at least 4.5:1, focus ring at least 9.5:1 on page and bar in light and dark, 3.28:1 (light) and 4.55:1 (dark) next to the red card, field borders at least 3.4:1. The surface colour alone has only 1.14:1 to the page, but the buttons are recognisable by their text.
- **High contrast:** selected filters, switches, colour choice and suggestions are recognisable; exception M15.
- **Reduced motion:** all animations and transitions run for 0.01 ms.
- **WCAG 2.2 additions:** nothing needs dragging; the app has no help to place consistently; drafts avoid entering things again; sign-in belongs to the external provider. Focus not obscured: B1.
- **Empty states and missing pages** have a heading and a way on. An expired session leads to the sign-in.
- **400% zoom:** apart from the games list, all pages and sheets checked are usable at 320 x 256.

## What was not checked

- Real screen readers; see `geraete-check.md`. Everything about speech is derived from the accessibility tree and live-region changes.
- Firefox, Safari and iOS, real phones, voice control and switch devices.
- The real sign-in page of the provider, and the way AIs connect on their side.
- Whether entries return after signing in again when a session had expired.
- Error handling with damaged or oversized pictures, and picture upload failing half-way.
- Real Windows high contrast themes and real browser zoom: both were emulated (forced colours, small window). 200% text was simulated by the root font size.
- Contrast on people's own pictures and of every poster colour; the ring was looked at on three.
- One observation could not be repeated in the direct way: after adding a game and going back and forward, the focused tile was outside the visible area at 390 px. Closing directly after adding works.
- Findings marked *suspected*: M10 and M16, plus what is spoken in H1, H5 and M8.

Scripts (`*.rev.ts`), logs (`log-*.txt`) and screenshots (`shots/`) are in this folder.
