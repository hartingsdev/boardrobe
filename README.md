# Brettspiele

Eine kleine Web-App für die eigene Spielesammlung, gebaut für den Gebrauch am Handy. Sie hält fest, welche Spiele es gibt und an welchem Standort sie stehen, zeigt jedes als gezeichnetes Plakat, nach Dauer gegliedert, und kennt Personenzahl, Komplexität und die empfohlene Spielerzahl. Eine Partie ist in wenigen Tipps eingetragen (Tagebuch), die Statistik zeigt, was oft, lange nicht oder nie auf dem Tisch lag. Jede Person hat ihr eigenes Konto; fremde Daten sind nirgends zu sehen.

Die Sammlung füllt man nicht von Hand, sondern mit Hilfe einer KI: Sie liest Spiele vom Foto eines Regals und legt sie über die Schnittstelle an. Die Anmeldung läuft über einen beliebigen OpenID-Connect-Anbieter. SvelteKit, SQLite, ein Container.

Der Entwurf steht in `docs/superpowers/specs/`, der Betrieb in [`docs/betrieb.md`](docs/betrieb.md).

## Entwickeln

Voraussetzung: Node 24.

```sh
npm ci
cp .env.example .env     # SESSION_SECRET eintragen: openssl rand -base64 48
npm run dev:oidc         # Test-Anmeldedienst; nennt die Werte für OIDC_ISSUER, OIDC_CLIENT_ID, OIDC_CLIENT_SECRET
npm run dev              # in einem zweiten Terminal; die App läuft auf http://localhost:5173
```

Die drei `OIDC_…`-Werte kommen aus der Ausgabe von `npm run dev:oidc` in die `.env`. Auf der Anmeldeseite des Testdienstes stehen die Nutzer „anna“ und „ben“, zwei getrennte Konten. Daten und Bilder liegen unter `./data`. Der Entwicklungsserver sichert nicht und räumt keine Bilder auf.

## Tests

```sh
npm run test:e2e:setup   # einmalig: lädt den Browser (Chromium) für Playwright
npm run check            # Typen und Svelte
npx vitest run           # Unit-Tests
npx playwright test      # Browsertests; baut die App und startet sie samt Testdienst mit frischen Daten
```

`npm test` führt Unit- und Browsertests nacheinander aus. Die Browsertests belegen die Ports 4173, 4174 und 4176. Zwei Dateien prüfen die Abnahme: `tests/e2e/abnahme.spec.ts` (der ganze Weg, REST und MCP, zwei getrennte Konten, ein Protokoll ohne Vertrauliches) und `tests/e2e/layout.spec.ts` (alle Seiten, Blätter und Formulare mit 100 Spielen, dazu Leerzustände, Meldungen an Feldern und Fehlerseiten bei 320, 390, 768 und 1280 px, hell und dunkel: kein seitliches Scrollen, Tippflächen ab 44 px, keine axe-Verstöße gegen WCAG 2.1 A und AA). `LAYOUT_SCREENSHOTS=<Ordner>` legt dazu Bildschirmfotos ab.

## Bauen und betreiben

```sh
npm run build                                                # erzeugt build/
PORT=5173 BODY_SIZE_LIMIT=11M node --env-file=.env build    # startet den Server mit der .env von oben
```

`PORT` muss zu `ORIGIN` passen, sonst scheitert die Anmeldung: Ohne die Variable lauscht der Server auf 3000, die Vorlage nennt aber `http://localhost:5173`. Beende vorher `npm run dev`, das denselben Port belegt; `npm run dev:oidc` muss laufen.

`BODY_SIZE_LIMIT=11M` gehört dazu: Ohne die Variable nimmt der Node-Server nur Anfragen bis 512 KB an, und kein eigenes Bild über 512 KB lässt sich hochladen (der Server meldet es beim Start). Das Image setzt sie selbst. `node build` liest keine `.env`; `--env-file` tut es.

Für den Betrieb gibt es ein `Dockerfile`. Variablen, Volumes, Reverse-Proxy, tägliche Sicherung, Wiederherstellung (`npm run restore -- <Ordner>`), die Anforderungen an den OIDC-Client und ein Beispiel für authentik stehen in [`docs/betrieb.md`](docs/betrieb.md).

## Theme und Bausteine für andere Projekte

Die Oberfläche hat drei getrennte Ebenen:

1. **Theme** – `src/lib/ui/theme.css` (mit `base.css`): Farben, Schrift, Abstände und Radien als CSS-Variablen, hell und dunkel nach Systemeinstellung. Alles Aussehen kommt von hier. Caprasimo und Instrument Sans werden als Pakete ausgeliefert, nichts wird von fremden Servern geladen.
2. **Allgemeine Bausteine** – `src/lib/ui/`: App-Rahmen, Schaltfläche, Feld, Filterknopf, Blatt/Dialog, ganze Seite, Meldung, Leerzustand und mehr. Sie kennen keine Brettspielbegriffe und importieren nichts aus `src/lib/games/` oder `src/lib/server/`.
3. **Brettspielspezifisch** – `src/lib/games/`: Plakate, Spielseite, Kalender, Listen, Formulare.

Für ein anderes Projekt kopierst du `src/lib/ui/` und tauschst nur `theme.css` aus; nach einer Änderung der Farben führt `node scripts/render-icons.ts` die Symbole nach, und `app.html`, `src/error.html` (Fehler außerhalb der Seiten) und das Manifest brauchen dieselben Farben (`tests/unit/theme.test.ts` prüft das). Eine Testseite mit allen Bausteinen liegt in `tests/support/ui/` (`npx vite --config tests/support/ui/vite.config.ts --port 4176`).

## Eine KI verbinden

Zwei Wege, beide unter `<ORIGIN>`, der öffentlichen Adresse der App:

- **Claude (Web, Desktop, Handy):** Lege einen eigenen Connector mit der Adresse `<ORIGIN>/mcp` an und trage Client-ID und Geheimnis des OIDC-Clients ein (Anforderungen dazu in `docs/betrieb.md`). Die Anmeldung läuft über denselben Anbieter und dasselbe Konto wie im Browser. Danach ruft Claude das Werkzeug `verbindung_pruefen` auf; es meldet `ok: true`.
- **Persönlicher Schlüssel** für Skripte und KI-Programme: unter „Mehr“ → „Zugänge für KI und API“ anlegen. Er erscheint einmal, lässt sich widerrufen und auf Wunsch nur lesend anlegen. Er geht als `Authorization: Bearer bsp_…` an MCP (`<ORIGIN>/mcp`) und REST (`<ORIGIN>/api/v1/…`), zum Beispiel `claude mcp add --transport http brettspiele <ORIGIN>/mcp --header "Authorization: Bearer bsp_…"`.

**Schreibende REST-Anfragen brauchen `Content-Type: application/json`**, auch ohne Body (POST, PATCH, DELETE). Sonst hält SvelteKit sie für ein fremdes Formular und antwortet mit `403`, bevor die App den Schlüssel prüft.

Der übliche Ablauf: Foto vom Regal an die KI, sie legt mit `standort_anlegen` den Standort an und zeigt per Probelauf von `spiele_importieren` die Liste mit geschätzten Angaben und empfohlener Spielerzahl; nach deiner Zustimmung importiert sie echt. Alles Geschätzte ist in der App gekennzeichnet, bis du es mit „Stimmt so“ bestätigst. Eigene Bilder lassen sich nur in der Oberfläche hochladen; über REST und MCP erfährt man nur, ob ein Spiel eines hat.
