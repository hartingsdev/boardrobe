# Betrieb

Diese Anleitung ist für dich, wenn du die Brettspiele-App auf einem eigenen Server betreibst. Sie läuft als ein Container hinter einem Reverse-Proxy, der HTTPS bereitstellt. Die Daten liegen in einer SQLite-Datenbank auf einem Volume. Die Anmeldung läuft über einen beliebigen OpenID-Connect-Anbieter (OIDC); authentik dient unten nur als Beispiel.

Alle Adressen in diesem Dokument sind Platzhalter: `spiele.example.org` für die App und `id.example.org` für den Anmeldedienst.

## Image bauen und starten

Im Repository liegt ein mehrstufiges `Dockerfile` auf Basis von `node:24-bookworm-slim`. Es baut die Anwendung, installiert nur die Laufzeitpakete und startet `node build` als Nutzer `node` (uid 1000), nicht als root. Der Server lauscht auf Port 3000, Daten liegen unter `/data`. Das Image muss auf einer glibc-Basis (Debian) laufen: `better-sqlite3` und `sharp` (für eigene Bilder) bringen ihre nativen Dateien je Plattform und libc mit.

```sh
docker build -t brettspiele .
docker run -d --name brettspiele --restart unless-stopped \
  --env-file brettspiele.env \
  -p 127.0.0.1:3000:3000 \
  -v brettspiele-data:/data \
  -v brettspiele-backup:/backup \
  brettspiele
```

Als Compose-Datei:

```yaml
services:
  brettspiele:
    build: .
    restart: unless-stopped
    env_file: brettspiele.env
    ports:
      - 127.0.0.1:3000:3000
    volumes:
      - data:/data
      - backup:/backup
volumes:
  data:
  backup:
```

Die Datei `brettspiele.env` legst du neu an. Kopiere nicht `.env.example`: Diese Vorlage ist für die Entwicklung gedacht, ihre Pfade (`./data`) überschreiben die Pfade des Images, und der Container könnte dort nicht schreiben. Für den Betrieb genügen dieser Block, in dem du die Werte mit `<…>` ersetzt, und das Sitzungsgeheimnis aus dem Befehl darunter:

```sh
ORIGIN=https://spiele.example.org
DATA_DIR=/data
BACKUP_DIR=/backup
OIDC_ISSUER=https://id.example.org/application/o/brettspiele/
OIDC_CLIENT_ID=<Client-ID aus dem Anmeldedienst>
OIDC_CLIENT_SECRET=<Client-Geheimnis aus dem Anmeldedienst>
```

```sh
echo "SESSION_SECRET=$(openssl rand -base64 48)" >> brettspiele.env
```

Führe den Befehl nur einmal aus, damit `SESSION_SECRET` genau einmal in der Datei steht. Weitere Variablen stehen im nächsten Abschnitt. Schreibe die Werte ohne Anführungszeichen, denn `docker run --env-file` wertet sie nicht aus. `BACKUP_DIR=/backup` passt zum zweiten Volume oben; mit nur einem Volume lässt du die Zeile weg, dann gilt `/data/backup` (siehe „Volume und Sicherung“). Veröffentliche Port 3000 nicht ins Netz, sondern nur auf `127.0.0.1` oder in einem internen Docker-Netz; der Reverse-Proxy ist der einzige Weg von außen.

### Fertiges Image aus der Registry

Bei jedem Push führt GitHub die Tests aus, baut das Image und startet es zur Probe (`.github/workflows/image.yml`). Von `main` lädt es das Image danach nach `ghcr.io/<Besitzer>/<Repository>`. Der Tag besteht aus Datum und Commit; die Zusammenfassung des Laufs nennt ihn mit Digest, so wie er in die Compose-Datei gehört:

```yaml
    image: ghcr.io/<Besitzer>/<Repository>:<Datum>-<Commit>@sha256:<Digest>
```

Diese Zeile ersetzt `build: .`. Bei einem privaten Repository ist auch das Image privat: Der Server braucht dann einmalig `docker login ghcr.io` mit einem Token, das nur Pakete lesen darf (`read:packages`). Gebaut wird für x86-64.

## Umgebungsvariablen

Die App prüft alle Variablen beim Start. Ist eine fehlerhaft, startet sie nicht: Der Prozess endet mit einem Fehlercode, und im Protokoll stehen die Namen der fehlerhaften Variablen, nie ihre Werte.

| Variable | Pflicht | Standard | Bedeutung |
|---|---|---|---|
| `ORIGIN` | ja | – | Öffentliche Adresse der App, zum Beispiel `https://spiele.example.org`. Nur Schema, Host und gegebenenfalls Port, kein Pfad. Daraus bilden sich die Redirect-Adresse der Anmeldung, die Cookies, der Schutz vor fremden Formularen und die Adresse `<ORIGIN>/mcp`. |
| `DATA_DIR` | ja | `/data` (Image) | Ordner für die Datenbank `app.db` und die Bilder. |
| `BACKUP_DIR` | ja | `/data/backup` (Image) | Ordner für die täglichen Sicherungen, siehe „Volume und Sicherung“. Die App legt ihn an, wenn er fehlt. Er darf nicht in `DATA_DIR/images` liegen. |
| `OIDC_ISSUER` | ja | – | Aussteller des Anmeldedienstes. Er muss dieselbe Adresse sein wie der Eintrag `issuer` im Discovery-Dokument. Hat die Adresse einen Pfad, zählt jedes Zeichen, auch der Schrägstrich am Ende (`…/brettspiele/` ist nicht `…/brettspiele`); bei einer Adresse ohne Pfad ist er gleichgültig. Die Tokens tragen den `issuer` des Dokuments unverändert in `iss`. Alles Weitere liest die App unter `<OIDC_ISSUER>/.well-known/openid-configuration`. `https` ist Pflicht; `http` gilt nur für `localhost` und `127.0.0.1`. |
| `OIDC_CLIENT_ID` | ja | – | Kennung des OIDC-Clients. |
| `OIDC_CLIENT_SECRET` | ja | – | Geheimnis des OIDC-Clients. |
| `SESSION_SECRET` | ja | – | Signiert die kurzlebigen Anmelde-Cookies. Mindestens 32 Zeichen, zufällig, geheim, zum Beispiel aus `openssl rand -base64 48`. Einen Platzhalter, der mit `<` beginnt, lehnt die App ab. Wechselst du den Wert, brechen nur laufende Anmeldungen ab; bestehende Sitzungen bleiben gültig. |
| `MCP_AUDIENCES` | nein | Client-ID und `<ORIGIN>/mcp` | Erlaubte Empfänger (`aud`) für Zugriffstokens von KI-Programmen, kommagetrennt. Setzt du die Variable, ersetzt sie beide Standardwerte. Zum ID-Token siehe „Anforderungen an den OIDC-Client“. |

Für den Node-Server (adapter-node) gelten diese Variablen. Die Voreinstellungen des Images sind für den Betrieb hinter einem Proxy gedacht:

| Variable | Standard | Bedeutung |
|---|---|---|
| `HOST` | `0.0.0.0` (Image) | Adresse, auf der der Server lauscht. Ändere sie nicht: Der Healthcheck im Image fragt `127.0.0.1` ab. |
| `PORT` | `3000` (Image) | Port des Servers im Container. |
| `BODY_SIZE_LIMIT` | `11M` (Image) | Größte erlaubte Anfrage des Node-Servers, für alle Routen gemeinsam: Eigene Bilder dürfen bis 10 MB haben, dazu kommt etwas Spielraum. Alle Anfragen außer dem Hochladen eines Bildes begrenzt die App selbst auf 512 KB (REST, MCP und Formulare); daran ändert dieser Wert nichts. Ohne die Variable gilt der Standard des Servers, 512 KB, und kein Bild über 512 KB lässt sich hochladen. Setzt du sie niedriger als `10M`, scheitern größere Bilder mit der Meldung, das Bild sei zu groß. Fehlt die Variable oder ist sie zu klein, steht beim Start im Protokoll `Bilder: BODY_SIZE_LIMIT fehlt …` oder `… ist zu klein …`; die App läuft trotzdem. |
| `SHUTDOWN_TIMEOUT` | nicht gesetzt (30 s) | So lange wartet der Server beim Beenden auf offene Anfragen. `docker stop` wartet nur 10 Sekunden, bevor es den Container hart beendet. |
| `ADDRESS_HEADER`, `XFF_DEPTH` | nicht gesetzt | Würden die Adresse des Besuchers aus einem Header wie `X-Forwarded-For` lesen. Die App braucht sie bisher nicht; setze die Variablen nur, wenn dein Proxy den Header selbst setzt und nicht von außen durchreicht. |

Setze nicht `PROTOCOL_HEADER`, `HOST_HEADER` und `PORT_HEADER`. Solange `ORIGIN` gesetzt ist, legt allein `ORIGIN` die öffentliche Adresse fest, und die Header von außen werden ignoriert. So kann niemand der App über einen gefälschten `Host` oder `X-Forwarded-Proto` eine andere Adresse unterschieben. Ohne `ORIGIN` würde der Server die Adresse aus den Headern ableiten; die App verlangt `ORIGIN` deshalb in jedem Fall.

## Volume und Sicherung

`/data` enthält die Datenbank `app.db` mit den Hilfsdateien `app.db-wal` und `app.db-shm` und die Bilder (siehe „Eigene Bilder“). Lege dafür ein Volume an, sonst gehen die Daten mit dem Container verloren. Das Volume muss auf einem lokalen Dateisystem liegen, nicht auf NFS oder SMB, weil SQLite im WAL-Modus arbeitet.

Der Prozess läuft als uid 1000. Ein benanntes Docker-Volume übernimmt die Rechte aus dem Image. Bei einem eingehängten Ordner (Bind-Mount) setzt du sie selbst: `chown 1000:1000 /pfad/zum/ordner`.

`BACKUP_DIR` ist der Ordner für die täglichen Sicherungen. Der Standard `/data/backup` liegt auf demselben Volume wie die Daten. Das schützt vor Fehlern in der App, aber nicht vor dem Verlust des Volumes. Hänge deshalb ein zweites Volume ein (`-v brettspiele-backup:/backup`, `BACKUP_DIR=/backup`), am besten auf einem anderen Datenträger. Das Image legt `/backup` mit den richtigen Rechten an.

Kopiere die Datei `app.db` nicht im laufenden Betrieb, denn Teile der Daten stehen dann noch in `app.db-wal`. Die Sicherung der App berücksichtigt das.

### Tägliche Sicherung

Die App sichert jeden Tag um 04:00 Uhr Berlin, auch nach dem Wechsel zwischen Sommer- und Winterzeit. Wurde der Termin verpasst, etwa weil der Container stand, holt sie die Sicherung beim nächsten Start nach. Jede Sicherung ist ein Ordner mit dem Datum als Namen:

```
/backup/2026-12-19/
├── app.db      die Datenbank, eine einzige Datei
└── images/     die eigenen Bilder (leer, solange es noch keine gibt)
```

- **Sie ist beim Lesen vollständig und stimmig.** Die Datenbank wird mit der Sicherungsfunktion von SQLite kopiert, auch während die App schreibt, und danach geprüft (`integrity_check`). Die Bilder werden danach kopiert, sodass jedes Bild, auf das die Datenbank zeigt und das noch existiert, dabei ist. Vorläufige Dateien eines Uploads (`.tmp-…`, siehe „Eigene Bilder“) bleiben draußen. Datenbank und Bilder werden auf den Datenträger geschrieben, bevor die Sicherung ihren Namen bekommt, ebenso die Ordner, soweit das Dateisystem es zulässt: Manche (Netzlaufwerke, einige Bind-Mounts) lehnen das bei Ordnern ab, das gilt nicht als Fehler. Bei Dateien ist es einer. Liegt in `images/` ein Verweis oder eine Sonderdatei, scheitert die Sicherung mit `BackupUnsupportedEntry`, statt sie stillschweigend wegzulassen; entferne sie, die Sicherung versucht es stündlich neu.
- **Eine halbe Sicherung gibt es nicht.** Sie entsteht im Arbeitsordner `.in-arbeit-<Kennung>` (die Kennung ist je Prozess neu) und bekommt ihren Namen erst, wenn sie fertig ist. Läuft an einem Tag eine zweite, ersetzt sie die erste erst, wenn sie selbst gelungen ist. Reste eines abgestürzten Laufs räumt die App ab, wenn sie älter als einen Tag sind; sie fasst dabei nur Ordner an, deren Name genau `.in-arbeit` oder `.in-arbeit-` mit acht Hexadezimalzeichen lautet. Dafür darf nur **eine** Instanz der App dieselbe `BACKUP_DIR` benutzen; zwei liefen einander in die Arbeitsordner.
- **Es bleiben die letzten 14.** Danach löscht die App die ältesten. Sie löscht nur Ordner, deren Name ein Kalendertag ist (`JJJJ-MM-TT`), und nach einem Fehlschlag nichts; ihre eigenen Arbeitsordner (`.in-arbeit-…`, `.ersetzt-…`) sind die Ausnahme. Was du sonst in `BACKUP_DIR` ablegst, rührt sie nicht an. Scheitert nur das Aufräumen alter Sicherungen (etwa wegen Rechten), steht das im Protokoll; die neue Sicherung gilt als gelungen und wird nicht wiederholt, und der nächste Lauf räumt mit auf.
- **Fehlschläge stehen im Protokoll**, mit dem Namen des Fehlers und ohne Pfade oder Inhalte, zum Beispiel `Sicherung fehlgeschlagen: Error ENOSPC. Neuer Versuch in höchstens einer Stunde.` Sie wird jede Stunde wiederholt, bis sie gelingt. Erfolge melden `Sicherung 2026-12-19 ist fertig.`
- **Beim Start prüft die App `BACKUP_DIR`** und schreibt es ins Protokoll, wenn etwas nicht stimmt; die App läuft trotzdem weiter. Liegt der Ordner in `DATA_DIR/images`, würde die Sicherung die Bilder in sich selbst kopieren, und es gibt keine Sicherungen, bis du `BACKUP_DIR` änderst und neu startest. Ist er nicht beschreibbar (meist Rechte: der Prozess läuft als uid 1000), wird es stündlich neu versucht.

**Schütze die Sicherungen wie die Datenbank selbst.** Sie enthalten alle Daten: Spiele, Notizen, Mitspielernamen, Partien und die Hashes der Schlüssel für KI und API (nicht die Schlüssel selbst). Wer eine Sicherung lesen kann, kennt den ganzen Haushalt. Die App legt ihre Ordner nur für den eigenen Nutzer lesbar an (Rechte `700`); gib sie nicht weiter, und verschlüssele sie, wenn sie den Server verlassen. Die Anmeldungen (Sitzungen) stehen nicht darin: Nach dem Wiederherstellen müssen sich alle neu anmelden.

### Wiederherstellen

Das geht mit dem Skript `npm run restore -- <Ordner>`. Es läuft auch im Image. Du brauchst dafür keine laufende App, sie muss sogar gestoppt sein. Das Skript

- prüft die Datenbank der Sicherung (`integrity_check`) und lehnt eine ab, die von einer neueren Version der App stammt;
- **bricht ab, wenn das Ziel schon Daten enthält** (`app.db`, `app.db-wal`, `app.db-shm`, `app.db-journal` oder Dateien in `images/`) und überschreibt nie etwas. Das Ziel wird kurz vor dem Umbenennen noch einmal geprüft, und die Datenbank kommt mit einem Link an ihren Platz, der nie überschreibt (wo das Dateisystem keine harten Links kennt, etwa FAT, mit einer neuen Datei gleichen Inhalts, die ebenfalls nie überschreibt). Ist sie an ihrem Platz, nimmt ein späterer Fehler nichts mehr weg;
- **lehnt eine Sicherung ab, neben deren `app.db` ein nicht leeres `app.db-wal` oder `app.db-journal` liegt.** Eine Sicherung der App enthält das nie; sonst fehlten die Änderungen darin stillschweigend. Die Meldung sagt, was du tun kannst (die Datenbank einmal mit `sqlite3` öffnen, damit sie in `app.db` landen, oder die Datei löschen);
- **lehnt eine Sicherung ab, in deren `images/` ein Verweis oder eine Sonderdatei liegt**, und übernimmt vorläufige Dateien (`.tmp-…`) nicht;
- kopiert zuerst in einen Arbeitsordner im Ziel und rückt erst dann alles an seinen Platz, damit nie eine halbe Wiederherstellung dort liegt;
- nennt am Ende die Zahl der Spiele, Partien und Bilder, die du mit deinen Erwartungen vergleichst (ein Bild zählt einmal, nicht mit seiner kleinen Kopie), und beendet sich bei jedem Fehler mit einem Fehlercode.

Das Ziel ist `DATA_DIR`. Im Image ist das `/data`. So stellst du die Sicherung vom 19.12.2026 her:

```sh
docker stop brettspiele
docker run --rm \
  -v brettspiele-data:/data \
  -v brettspiele-backup:/backup \
  brettspiele npm run restore -- /backup/2026-12-19
docker start brettspiele
```

Mit Compose: `docker compose stop`, dann `docker compose run --rm brettspiele npm run restore -- /backup/2026-12-19`, dann `docker compose up -d`. Der Container für die Wiederherstellung ist neu und leer, nur die Volumes sind dieselben; es braucht kein zweites Image.

Liegt in `/data` noch eine (defekte) Datenbank, weigert sich das Skript. Lösche sie nicht, sondern lege sie beiseite:

```sh
docker run --rm -v brettspiele-data:/data brettspiele sh -c \
  'mkdir /data/defekt && for f in app.db app.db-wal app.db-shm app.db-journal images; do [ -e /data/$f ] && mv /data/$f /data/defekt/; done; ls /data'
```

Der Ordner `defekt` zählt nicht als Daten; lösche ihn erst, wenn die wiederhergestellte App läuft. Liegt `BACKUP_DIR` im Standard `/data/backup` in `DATA_DIR`, zählt auch der Ordner `backup` nicht als Daten, und das Skript liest die Sicherung von dort.

Ohne Docker (Entwicklung) setzt du `DATA_DIR` selbst: `DATA_DIR=./data npm run restore -- ./data/backup/2026-12-19`.

Prüfe danach, dass `GET /healthz` `200` meldet und die Anmeldung funktioniert; die Spiele und Partien müssen den Zahlen entsprechen, die das Skript genannt hat. Die App wendet fehlende Migrationen beim Start an, auch auf einer älteren Sicherung. Das Aufräumen verwaister Bilder beim Start (siehe „Eigene Bilder“) verliert dabei nichts: Es löscht nie ein Bild, auf das ein Spiel der wiederhergestellten Datenbank zeigt, und die wiederhergestellten Dateien zählen als neu, also frühestens nach einem Tag; übrig bleiben nur Bilder von Spielen, die es in dieser Sicherung noch nicht gab.

Den Abtransport der Sicherungen auf einen anderen Rechner übernimmst du mit deiner Server-Infrastruktur; die App erledigt ihn nicht.

## Eigene Bilder

Zu jedem Spiel lässt sich ein eigenes Bild hochladen (im Formular des Spiels; am Handy auch als Foto). Es steht dann am Platz des gezeichneten Plakats: klein in der Sammlung, groß auf der Seite des Spiels. Über REST und MCP lässt sich noch kein Bild hochladen; sie nennen bei einem Spiel nur `hasImage` (ja oder nein), nie die Kennung des Bildes.

- **Was angenommen wird:** JPEG, PNG und WebP bis 10 MB und 50 Megapixel. Das Format erkennt die App am Inhalt, nicht an Endung oder angegebenem Typ; HEIC, SVG, GIF, TIFF und alles andere lehnt sie ab. Von mehreren Bildern in einer Datei zählt nur das erste. Größe und Pixelzahl werden geprüft, bevor das Bild entpackt wird. **Über 25 Megapixel** lehnt die App PNG mit Interlace, progressive JPEG und alles mit mehr als 8 Bit je Farbe ab, mit der Meldung, das Bild brauche zu viel Speicher und solle kleiner gespeichert werden: Die Bibliothek muss solche Bilder beim Verkleinern ganz im Speicher halten (siehe „Rechenaufwand und Arbeitsspeicher“). Gewöhnliche Bilder gehen bis 50 Megapixel.
- **Was gespeichert wird:** zwei WebP-Dateien, 1200 und 160 Pixel breit (kleinere Bilder werden nicht vergrößert), nach der Drehung der Aufnahme. Alle Metadaten (Aufnahmeort, Kamera, Zeit, Farbprofile) entfallen. Das Original bleibt nicht erhalten.
- **Wo:** `/data/images/<Kontonummer>/<Kennung>-gross.webp` und `…-klein.webp`. Die Kennung ist zufällig und steht in der Datenbank beim Spiel (`games.image_id`). Jedes neue Bild bekommt eine neue Kennung, und damit eine neue Adresse: Der Browser darf ein Bild deshalb beliebig lange behalten (`Cache-Control: private, max-age=31536000, immutable`), ein ersetztes erscheint sofort. Die Bilder sind Teil der Sicherung (siehe „Tägliche Sicherung“).
- **Wer sie sieht:** nur das Konto, dem das Spiel gehört (angemeldet im Browser). Jedes andere Konto bekommt „gibt es nicht“ (404). Der Export der Daten nennt nur, ob ein Spiel ein Bild hat. Beim Abmelden weist die App den Browser an, seinen Zwischenspeicher zu leeren (`Clear-Site-Data: "cache"`), damit auf einem geteilten Gerät keine Bilder zurückbleiben. Das ist eine Bitte, keine Zusage: Nicht jeder Browser befolgt sie (die Kopfzeile oder gerade der Wert `"cache"` ist nicht überall umgesetzt, und ältere Browser ignorieren sie), und auf Adressen ohne HTTPS gilt sie nur für `localhost`. Wo sie nicht wirkt, bleiben die Bilder im Zwischenspeicher des Browsers, bis er sie verwirft; wer sie dort ansehen will, braucht dann den Zugriff auf das Gerät, nicht auf die App. Auf einem Gerät, das andere benutzen, öffne die App deshalb in einem privaten Fenster. In welchen Browsern es wirkt, ist hier nicht geprüft.
- **Löschen und Archivieren:** Wer ein Spiel löscht, löscht seine Bilddateien mit, nachdem die Datenbank geändert ist. Archivierte Spiele behalten ihr Bild.
- **Ersetzen:** Die App schreibt die neuen Dateien zuerst unter einem vorläufigen Namen, benennt sie um, ändert dann die Datenbank und löscht danach die alten. Ein Absturz dazwischen lässt höchstens Dateien übrig, auf die nichts zeigt. Beim Start löscht die App solche Dateien, wenn sie älter als einen Tag sind. Sie fasst dabei nur Dateien mit ihren eigenen Namen unter `images/<Kontonummer>/` an, nichts sonst; Ordner von Konten, die es in der Datenbank nicht gibt, bleiben, und kennt die Datenbank kein einziges Spiel (neu angelegt, zurückgesetzt), geschieht gar nichts. Im Protokoll steht `Bilder: 3 verwaiste Dateien entfernt.`
- **Rechenaufwand und Arbeitsspeicher:** Es wird immer nur **ein** Bild umgewandelt; bis zu zehn weitere warten (jedes hält bis zu 10 MB im Speicher), jedes darüber hinaus bekommt „503“ mit der Meldung, es würden gerade viele Bilder verarbeitet; man soll es in einer Minute noch einmal versuchen. Gemessen auf dem Entwicklungsrechner (zusätzlicher Arbeitsspeicher der Umwandlung, nur ein Bild gleichzeitig):

  | Bild | Dauer | zusätzlich |
  |---|---|---|
  | JPEG, 49 Megapixel | 0,1 s | 15 MB |
  | PNG ohne Interlace, 49 Megapixel | 0,2 s | 47 MB |
  | PNG ohne Interlace, 8 Bit mit Durchsicht (RGBA), 25 Megapixel | 0,3 s | 72 MB |
  | PNG ohne Interlace, 8 Bit mit Durchsicht (RGBA), 49 Megapixel | 0,4 s | 83 MB |
  | WebP mit Verlust, 25 und 49 Megapixel | 0,2 s | 22 und 23 MB |
  | WebP mit Verlust und Durchsicht, 25 Megapixel | 0,4 s | 68 MB |
  | WebP mit Verlust und Durchsicht, 49 Megapixel | 0,4 s | 105 MB |
  | WebP ohne Verlust (lossless), 25 Megapixel (mit und ohne Durchsicht) | 0,2 s | 102 bis 105 MB |
  | WebP ohne Verlust (lossless), 49 Megapixel (mit und ohne Durchsicht; schwerster gewöhnlicher Fall) | 0,3 s | 196 MB |
  | PNG, 16 Bit, 49 Megapixel (**wird abgelehnt**; ohne die Grenze gemessen) | 0,6 s | 87 MB |
  | progressives JPEG, 25 Megapixel (größtes erlaubtes) | 0,2 s | 91 MB |
  | PNG mit Interlace, 25 Megapixel (größtes erlaubtes) | 0,3 s | 97 MB |
  | PNG mit Interlace, 16 Bit, mit Durchsicht, 25 Megapixel (schwerster erlaubter Fall) | 0,7 s | 254 MB |
  | dasselbe mit 49 Megapixel (**wird abgelehnt**; ohne die Grenze gemessen) | 1,3 s | 465 MB |

  Die Zeilen zu PNG mit Durchsicht und zu WebP hat eine Messung am 19.12.2026 ergänzt, je in einem frischen Prozess und mit denselben Schritten wie die App (wiederholt schwankten sie um 2 MB). Das Ergebnis: Keines dieser Bilder ist schwerer als der schwerste erlaubte Fall, und die Grenze für Interlace, progressiv und 16 Bit braucht keine Entsprechung für WebP. Am meisten braucht verlustfreies WebP mit 196 MB bei 49 Megapixel: Die Bibliothek legt das ganze Bild mit 4 Byte je Pixel an (49 Megapixel sind 196 MB). Der Speicher richtet sich deshalb nach Pixelzahl und Format, nicht nach dem Inhalt; die Testbilder waren glatte Verläufe.

  Plane für den Container **mindestens 768 MB Arbeitsspeicher** ein, besser 1 GB: Die App selbst belegte im Leerlauf rund 100 MB, ein schweres Bild kommt mit bis zu 260 MB hinzu, und die wartenden Uploads (bis zu 100 MB) und die Sicherung brauchen Platz. Mit weniger kann das System den Container bei einem schweren Bild beenden (`OOMKilled` in `docker inspect`); Docker startet ihn dann neu, und das Bild ist nicht gespeichert.
- **Größe der Anfragen:** Der Node-Server hat nur ein Limit für alle Routen (`BODY_SIZE_LIMIT`, im Image `11M`). Die App begrenzt alle anderen Anfragen als das Hochladen eines Bildes selbst auf 512 KB. Auch dein Reverse-Proxy muss Bilder durchlassen (siehe „Reverse-Proxy“).

## Zustandsprüfung

Beim Start öffnet die App Konfiguration und Datenbank und wendet fehlende Migrationen an. Gelingt das nicht, startet der Server gar nicht: Der Prozess endet sofort mit einem Fehlercode, und das Protokoll nennt den Grund. Bei der Konfiguration sind das die Namen der fehlerhaften Variablen, nie ihre Werte. Mit `restart: unless-stopped` startet Docker den Container danach immer wieder neu; `docker ps` zeigt `Restarting`, und `docker logs brettspiele` zeigt die Meldung.

`GET /healthz` antwortet mit `200` und `{"ok":true}`, wenn die Datenbank antwortet, sonst mit `503` und `{"ok":false}`. Das kommt nur vor, wenn die Datenbank erst im laufenden Betrieb ausfällt, etwa weil das Volume verschwindet. Der Grund steht dann im Protokoll. Die Abfrage braucht keine Anmeldung und nennt keine Einzelheiten.

Das Image hat einen Healthcheck darauf (`docker ps` zeigt `healthy` oder `unhealthy`). Er benutzt `node`, weil das Image kein `curl` enthält. Fehlt die native Bibliothek `better-sqlite3` oder `sharp`, bricht schon der Bau des Images ab (zwei Zeilen im `Dockerfile`; die zu `sharp` liest ein JPEG, ein PNG und ein WebP und schreibt ein WebP), und ein Server ohne sie startet nicht.

## Reverse-Proxy

Der Proxy stellt `ORIGIN` unter HTTPS bereit und gibt alles an den Container weiter:

- **HTTPS mit gültigem Zertifikat.** Claude verbindet sich nur über HTTPS. Bei einem `https`-`ORIGIN` trägt das Sitzungscookie das Präfix `__Host-` und `Secure`. Der Browser nimmt es nur über HTTPS an; liefert der Proxy trotzdem über `http` aus, scheitert die Anmeldung. TLS endet am Proxy, vom Proxy zum Container geht es unverschlüsselt über `127.0.0.1` oder ein internes Netz.
- **Alle Pfade durchreichen**, besonders `/mcp`, `/.well-known/oauth-protected-resource/` und `/auth/`. Setze vor `/mcp` und `/.well-known/` keine eigene Anmeldung (Basic-Auth, Forward-Auth, SSO-Schutz des Proxys): Claude kann sie nicht durchlaufen, und die App prüft den Zugang selbst. Nur `/healthz` darfst du nach Belieben einschränken.
- **Aus dem Internet erreichbar**, wenn du Claude benutzen willst. Claude verbindet sich aus der Cloud mit `<ORIGIN>/mcp`. Auch der Anmeldedienst muss dann von dort erreichbar sein.
- **Größe der Anfragen:** Lass mindestens 11 MB zu, weil Bilder bis 10 MB hochgeladen werden (nginx: `client_max_body_size 11m;`; die Voreinstellung von nginx ist 1 MB, und dann scheitert jedes größere Bild mit „413“). Das gilt für den ganzen Server, ein zweites Limit nur für `/spiele/<Nummer>/bild` brauchst du nicht: Die App begrenzt alle anderen Anfragen selbst auf 512 KB. Das Limit des Node-Servers steht oben unter `BODY_SIZE_LIMIT`.
- **Zeitlimits und Puffer:** Die App antwortet mit gewöhnlichem JSON, ohne Websockets und ohne Ereignisströme. Die üblichen Zeitlimits (60 Sekunden) genügen, besondere Einstellungen gegen Pufferung brauchst du nicht.
- **Header:** `Host` und `X-Forwarded-*` darfst du setzen, die App wertet sie nicht aus (siehe `ORIGIN`).

- **Antwort-Header:** Setze `Content-Security-Policy: frame-ancestors 'none'` und `X-Content-Type-Options: nosniff` wie im Beispiel; die App schickt den ersten nie und den zweiten nur bei Bildern. Bei nginx gilt: Steht in `location` ein eigenes `add_header`, gelten dort die aus `server` nicht mehr.

Beispiel für nginx:

```nginx
server {
    listen 443 ssl;
    server_name spiele.example.org;
    # ssl_certificate und ssl_certificate_key wie bei deinen anderen Seiten

    client_max_body_size 11m;

    # Keine fremde Seite darf die App einrahmen, und der Browser rät keine Dateitypen.
    add_header Content-Security-Policy "frame-ancestors 'none'" always;
    add_header X-Content-Type-Options "nosniff" always;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

## Anforderungen an den OIDC-Client

Die App kennt keinen bestimmten Anbieter. Jeder Dienst, der diese Punkte erfüllt, genügt:

1. **Standard-OpenID-Connect mit Discovery.** Unter `<OIDC_ISSUER>/.well-known/openid-configuration` liegt ein Dokument, dessen `issuer` genau `OIDC_ISSUER` entspricht. Es nennt Authorization-, Token-Endpunkt und `jwks_uri`. Die Adressen sind `https` (außer lokal beim Entwickeln).
2. **Ein Client für Web und Claude.** Beide Zugänge gehören zum selben Konto, nur wenn Aussteller (`iss`) und Person (`sub`) übereinstimmen. Bei zwei getrennten Clients können Anbieter verschiedene Werte liefern, und dieselbe Person bekäme zwei Konten. Jede Installation hat genau einen Anbieter.
3. **Vertraulicher Client** (mit Geheimnis), der sich am Token-Endpunkt mit `client_secret_basic` anmeldet. Das ist das Verfahren aus RFC 6749 und bei jedem Anbieter möglich. Eine automatische Registrierung von Clients (Dynamic Client Registration) braucht die App nicht.
4. **Redirect-Adressen**, genau so eingetragen:
   - `<ORIGIN>/auth/callback` für die Anmeldung im Browser
   - `https://claude.ai/api/mcp/auth_callback` für Claude
5. **Authorization-Code-Ablauf mit PKCE (S256)**, `state` und `nonce`.
6. **Scopes `openid` und `offline_access`.** `offline_access` liefert Claude ein Refresh-Token, damit die Verbindung nicht nach kurzer Zeit abreißt.
7. **Zugriffstokens als JWT.** Die App prüft Signatur, Aussteller, Empfänger und Ablauf selbst anhand des `jwks_uri`; sie fragt den Anbieter nicht bei jeder Anfrage. Undurchsichtige Tokens (Opaque Tokens) kann sie nicht prüfen. Das Token enthält `iss` (genau wie im Discovery-Dokument), `sub`, `aud` und `exp`.
8. **Signatur mit RS256** (oder einem anderen asymmetrischen Verfahren wie ES256 oder EdDSA). `none` und HMAC-Verfahren wie HS256 lehnt die App ab, weil sie auch jemand ohne den Schlüssel des Anbieters erzeugen könnte.
9. **Gleiches `sub` in ID-Token und Zugriffstoken.** Sonst entstehen zwei Konten für eine Person.
10. **Empfänger (`aud`):** Das Zugriffstoken trägt die Client-ID oder die Adresse `<ORIGIN>/mcp`, oder einen Wert aus `MCP_AUDIENCES`.

**Hinweis zum ID-Token:** Die App unterscheidet Zugriffstokens von ID-Tokens an `typ: at+jwt` (RFC 9068) und am Fehlen von `at_hash`. Ein ID-Token mit `at_hash` lehnt sie ab. Ein ID-Token ohne `at_hash`, das denselben Empfänger trägt wie erlaubt (meist die Client-ID), lässt sich nicht von einem Zugriffstoken unterscheiden und wird ebenfalls angenommen. Das ID-Token einer Anmeldung öffnet dann also auch `/mcp`. Wenn dein Anbieter es erlaubt, stelle deshalb Zugriffstokens mit einem eigenen Empfänger aus, zum Beispiel `<ORIGIN>/mcp`, und setze `MCP_AUDIENCES` nur darauf. Das ersetzt beide Standardwerte (Client-ID und `<ORIGIN>/mcp`); danach gilt das ID-Token mit der Client-ID als Empfänger nicht mehr, aber auch jedes Zugriffstoken mit der Client-ID als Empfänger nicht.

Erfüllt dein Anbieter Punkt 7 nicht, funktioniert die Anmeldung im Browser trotzdem. KI-Programme greifen dann mit persönlichen Schlüsseln zu (unter „Mehr“ erzeugt) statt über Claudes Anmeldung.

In Claude legst du einen eigenen Connector mit der Adresse `<ORIGIN>/mcp` an und trägst in den erweiterten Einstellungen Client-ID und Geheimnis ein. Danach ruft Claude das Werkzeug `verbindung_pruefen` auf. Es muss `ok: true` melden, und zwar für dasselbe Konto wie im Browser.

## Beispiel: authentik

So richtest du den Client in authentik ein. Die Namen der Felder stammen aus der englischen Oberfläche und können sich je nach Version ein wenig unterscheiden.

1. **Anwendung anlegen:** Applications → Applications → Create with Provider. Name zum Beispiel „Brettspiele“, Slug `brettspiele`. Als Provider-Typ wählst du **OAuth2/OpenID Provider**.
2. **Provider einstellen:**
   - **Client type:** `Confidential`.
   - **Client ID** und **Client Secret:** übernimm sie nach dem Speichern in `OIDC_CLIENT_ID` und `OIDC_CLIENT_SECRET`.
   - **Redirect URIs/Origins:** zwei Einträge im Modus *Strict*, genau `https://spiele.example.org/auth/callback` und `https://claude.ai/api/mcp/auth_callback`.
   - **Signing Key:** ein RSA-Schlüssel, zum Beispiel das mitgelieferte „authentik Self-signed Certificate“. Das ergibt RS256. Ohne Schlüssel signiert authentik mit HS256 und dem Client-Geheimnis, und die App lehnt solche Tokens ab.
   - **Scopes:** `openid` und `offline_access` (die Zuordnungen „authentik default OAuth Mapping: OpenID 'openid'“ und „…'offline_access'“). Weitere Scopes wie `profile` oder `email` braucht die App nicht und liest sie nicht.
   - **Subject mode** und **Issuer mode:** lass die Voreinstellungen (Hashed User ID, Aussteller je Anwendung). Ändere den Subject mode später nicht mehr, denn sonst bekommt jede Person ein neues Konto.
3. **Zugang beschränken:** Verknüpfe die Anwendung unter *Policy / Group / User Bindings* mit den Personen oder Gruppen, die sie benutzen dürfen.
4. **App einstellen:** Der Aussteller steht in der Übersicht des Providers unter *OpenID Configuration Issuer*, bei authentik mit Schrägstrich am Ende:

   ```
   OIDC_ISSUER=https://id.example.org/application/o/brettspiele/
   OIDC_CLIENT_ID=<Client ID aus authentik>
   OIDC_CLIENT_SECRET=<Client Secret aus authentik>
   ```

5. **Prüfen:** Öffne die *OpenID Configuration URL* des Providers. `issuer` muss `OIDC_ISSUER` entsprechen, `id_token_signing_alg_values_supported` muss `RS256` enthalten, und `jwks_uri` muss erreichbar sein.

authentik stellt Zugriffstokens als JWT aus und nennt als Empfänger die Client-ID; das gilt mit den Standardwerten von `MCP_AUDIENCES` ohne weitere Einstellung. Das ID-Token trägt dieselbe Client-ID, siehe den Hinweis oben. Setzt du `MCP_AUDIENCES`, fällt die Client-ID als Standard weg: Dann lehnt die App die Zugriffstokens von authentik ab, solange die Client-ID nicht in der Liste steht.

## Zugang für Skripte und KI-Programme

Unter „Mehr“ → „Zugänge für KI und API“ erzeugt jede Person Schlüssel (`bsp_…`); sie erscheinen einmal, lassen sich widerrufen und auf Wunsch nur lesend anlegen. Mit einem Schlüssel erreichen Skripte die REST-Schnittstelle unter `<ORIGIN>/api/v1/…` und KI-Programme den MCP-Zugang `<ORIGIN>/mcp`, beide mit dem Kopf `Authorization: Bearer bsp_…`. Das Sitzungscookie der Weboberfläche genügt dort nie.

**Schreibende REST-Anfragen brauchen `Content-Type: application/json`, auch ohne Body.** Bei POST, PUT, PATCH und DELETE ohne diesen Kopf (oder mit einem Formulartyp wie `application/x-www-form-urlencoded`) antwortet SvelteKit mit `403` und dem Text `Cross-site POST form submissions are forbidden`, noch bevor die App den Schlüssel prüft: Das ist sein Schutz vor fremden Formularen, und eine Anfrage ohne Inhaltstyp sieht für ihn wie ein Formular aus. Es liegt nicht am Schlüssel. Beispiel:

```sh
curl -X POST https://spiele.example.org/api/v1/games/12/archive \
  -H "Authorization: Bearer $SCHLUESSEL" \
  -H "Content-Type: application/json"
```

Lesende Anfragen (GET) brauchen den Kopf nicht. Auch beim Reverse-Proxy gilt: Er darf `Content-Type` und `Authorization` nicht entfernen.

## Zugang einer Person beenden

Wer die App benutzen darf, regelt der Anmeldedienst. Nimmst du einer Person dort den Zugang, kann sie sich nicht neu anmelden. **Was schon besteht, beendet das nicht:** Ihre Sitzung im Browser gilt bis zu 30 Tage nach der letzten Anmeldung, und ihre Schlüssel für KI und API gelten, bis jemand sie widerruft. Das erledigst du von Hand, ohne die App zu stoppen:

1. Sperre die Person zuerst beim Anmeldedienst und beende dort auch ihre Sitzungen und Refresh-Tokens, sonst meldet sie sich (oder Claude für sie) gleich wieder an. Ein Zugriffstoken, das Claude schon hat, gilt noch, bis es abläuft; die Laufzeit bestimmt der Anmeldedienst. Mach erst danach weiter.
2. Finde die Nummer ihres Kontos. Die App kennt keine Namen, nur die Kennung beim Anmeldedienst (`sub`); Datum und Zahl der Spiele helfen beim Zuordnen:

   ```sh
   docker exec brettspiele node -e '
     const db = require("better-sqlite3")(process.env.DATA_DIR + "/app.db", { fileMustExist: true });
     console.table(db.prepare("SELECT id AS Konto, sub, created_at AS angelegt, (SELECT count(*) FROM games WHERE account_id = accounts.id) AS Spiele FROM accounts").all());
   '
   ```

3. Wähle einen der beiden Wege. Die `2` am Ende steht für die Nummer des Kontos.

**Nur den Zugang beenden.** Das löscht die Sitzungen und Schlüssel, die Daten bleiben. Darf die Person sich später wieder anmelden, findet sie alles vor und legt neue Schlüssel an.

```sh
docker exec brettspiele node -e '
  const id = Number(process.argv[1]);
  const db = require("better-sqlite3")(process.env.DATA_DIR + "/app.db", { fileMustExist: true });
  console.log("Sitzungen gelöscht:", db.prepare("DELETE FROM sessions WHERE account_id = ?").run(id).changes);
  console.log("Schlüssel gelöscht:", db.prepare("DELETE FROM api_keys WHERE account_id = ?").run(id).changes);
' 2
```

**Das Konto mit allen Daten löschen.** Das löscht unwiderruflich auch Spiele, Standorte, Mitspieler, Partien und eigene Bilder dieser Person. Prüfe die Nummer genau und lege vorher eine Sicherung an (siehe „Aktualisieren“).

```sh
docker exec brettspiele node -e '
  const id = Number(process.argv[1]);
  const db = require("better-sqlite3")(process.env.DATA_DIR + "/app.db", { fileMustExist: true });
  db.pragma("foreign_keys = ON");
  const { changes } = db.prepare("DELETE FROM accounts WHERE id = ?").run(id);
  if (changes) require("node:fs").rmSync(process.env.DATA_DIR + "/images/" + id, { recursive: true, force: true });
  console.log(changes ? "Konto " + id + " ist gelöscht." : "Dieses Konto gibt es nicht.");
' 2
```

Nimm dafür diesen Befehl und nicht ein `DELETE` mit dem Programm `sqlite3`: Das beachtet die Verweise zwischen den Tabellen nur nach `PRAGMA foreign_keys = ON`, sonst bleiben die Daten ohne Konto zurück. Auch die Bilder löscht nur der Befehl; die App selbst rührt Ordner von Konten, die es nicht mehr gibt, nie an. Mit einem noch gültigen Zugriffstoken entstünde beim nächsten Aufruf ein neues, leeres Konto; sieh deshalb später noch einmal in die Liste aus Schritt 2.

In den Sicherungen stehen die Daten und die Hashes der Schlüssel weiter, bis die Sicherungen gelöscht sind (die App behält die letzten 14, eigene löschst du selbst). Stellst du eine davon wieder her, gelten die Schlüssel erneut: Wiederhole dann diesen Schritt.

Mit Compose heißt es jeweils `docker compose exec brettspiele node -e …`.

## Aktualisieren

Lege **unmittelbar vor dem Start einer neuen Version** eine Sicherung an. Verlass dich nicht auf die Sicherung, die die App beim Start nachholt: Sie läuft erst nach den Migrationen und enthält schon den neuen Stand. Zurück zur alten Version geht es nur mit einer Sicherung von vorher, denn eine ältere Version startet nicht auf einer Datenbank, die eine neuere schon migriert hat, und `npm run restore` nimmt keine Sicherung aus einer neueren Version an.

1. Lege die Sicherung an, solange die alte Version noch läuft:

   ```sh
   docker exec brettspiele node -e '
     const { cpSync, existsSync, mkdirSync } = require("node:fs");
     const Database = require("better-sqlite3");
     const { DATA_DIR, BACKUP_DIR } = process.env;
     const target = BACKUP_DIR + "/vor-update-" + new Date().toISOString().slice(0, 19).replaceAll(":", "-");
     mkdirSync(target, { recursive: true, mode: 0o700 });
     new Database(DATA_DIR + "/app.db", { fileMustExist: true }).backup(target + "/app.db").then(() => {
       const copy = new Database(target + "/app.db");
       copy.pragma("journal_mode = DELETE");
       copy.exec("DELETE FROM sessions; VACUUM");
       if (copy.pragma("integrity_check", { simple: true }) !== "ok") throw new Error("Die Kopie ist beschädigt.");
       copy.close();
       if (existsSync(DATA_DIR + "/images")) cpSync(DATA_DIR + "/images", target + "/images", { recursive: true });
       console.log("Sicherung fertig: " + target);
     });
   '
   ```

   Mach nur weiter, wenn am Ende `Sicherung fertig: …` steht. Der Ordner lässt sich mit `npm run restore` zurückspielen wie eine tägliche Sicherung. Die App löscht ihn nie; räume ihn selbst weg, wenn die neue Version läuft.
2. Baue das neue Image und starte den Container neu (`docker compose up -d --build`). Nutzt du das fertige Image, trage stattdessen den neuen Tag mit Digest ein und führe `docker compose up -d` aus.
3. Die App wendet fehlende Datenbank-Migrationen beim Start an. Jede läuft in einer eigenen Transaktion; schlägt eine fehl, startet die App nicht (der Prozess endet mit einem Fehlercode) und der Fehler steht im Protokoll.
4. Eine ältere Version startet auf der migrierten Datenbank nicht mehr, sondern endet mit einem Fehlercode. Willst du zurück, stelle die Sicherung aus Schritt 1 mit der alten Version wieder her (siehe „Wiederherstellen“).

## Wenn etwas nicht geht

| Beobachtung | Mögliche Ursache |
|---|---|
| Der Container startet immer wieder neu (`Restarting`) | Der Server bricht beim Start ab: Variable fehlt oder ist fehlerhaft, `/data` ist nicht beschreibbar (Rechte für uid 1000), die Datenbank ist beschädigt, eine Migration schlägt fehl oder `better-sqlite3` lässt sich nicht laden. `docker logs brettspiele` nennt den Grund. |
| Im Protokoll steht `Die Datenbank stammt aus einer neueren Version der App …` | Du hast eine ältere Version auf einer Datenbank gestartet, die eine neuere schon migriert hat; die Meldung nennt beide Stände. Starte die neuere Version, oder stelle mit der älteren die Sicherung von vor der Aktualisierung wieder her. |
| `/healthz` antwortet mit 503 | Die Datenbank antwortet im laufenden Betrieb nicht mehr, zum Beispiel weil das Volume nicht mehr da ist. Das Protokoll nennt den Grund. |
| Im Protokoll steht `Sicherung: BACKUP_DIR liegt in DATA_DIR/images …` | `BACKUP_DIR` zeigt in den Ordner der Bilder. Wähle einen anderen Ordner (zum Beispiel `/backup` oder `/data/backup`) und starte neu; bis dahin gibt es keine Sicherungen. |
| Im Protokoll steht `Sicherung: In BACKUP_DIR lässt sich nichts schreiben …` oder `Sicherung fehlgeschlagen: Error EACCES` | Rechte: Der Prozess läuft als uid 1000 und muss in `BACKUP_DIR` schreiben dürfen. Bei einem Bind-Mount hilft `chown 1000:1000 /pfad/zum/ordner`. Die App versucht es stündlich neu. |
| Im Protokoll steht `Sicherung fehlgeschlagen: Error ENOSPC` | Der Datenträger von `BACKUP_DIR` ist voll. Schaffe Platz; die App versucht es stündlich neu. |
| Im Protokoll steht `Sicherung fehlgeschlagen: BackupUnsupportedEntry` | In `DATA_DIR/images` liegt ein Verweis oder eine Sonderdatei (weder Datei noch Ordner). Entferne sie; die Sicherung versucht es stündlich neu. |
| Im Protokoll steht `Sicherung: Das Aufräumen alter Sicherungen ist fehlgeschlagen` | Die neue Sicherung ist fertig; eine alte ließ sich nicht löschen, meist wegen Rechten in `BACKUP_DIR`. Behebe die Rechte; der nächste Lauf räumt mit auf. |
| `npm run restore` meldet eine nicht leere `app.db-wal` oder `app.db-journal` | Die Sicherung stammt nicht von der App oder ist unvollständig kopiert. Folge der Meldung (`sqlite3` einmal öffnen oder die Datei löschen). |
| `npm run restore` meldet, das Ziel enthalte schon Daten | Das Skript überschreibt nichts. Lege `app.db*` und `images/` im Ziel beiseite, siehe „Wiederherstellen“. |
| Ein Bild lässt sich nicht hochladen; die Meldung sagt, es sei zu groß, obwohl es unter 10 MB hat | Eine Grenze auf dem Weg ist niedriger als 11 MB: `BODY_SIZE_LIMIT` (ohne die Variable gelten 512 KB; das Image setzt `11M`) oder das Limit des Proxys (nginx: `client_max_body_size 11m;`). |
| Im Protokoll steht `Bilder: BODY_SIZE_LIMIT fehlt` oder `Bilder: BODY_SIZE_LIMIT ist zu klein` | Das Limit des Node-Servers reicht nicht für Bilder bis 10 MB. Setze `BODY_SIZE_LIMIT=11M` (das Image tut es von selbst) und starte neu. |
| Ein Bild lässt sich nicht hochladen; die Meldung sagt, es brauche zu viel Speicher | Das Bild hat Interlace, ist ein progressives JPEG oder hat 16 Bit und mehr als 25 Megapixel. Es kleiner speichern (höchstens 25 Megapixel) genügt. |
| Ein Bild lässt sich nicht hochladen; die Meldung sagt, es würden gerade viele Bilder verarbeitet (503) | Zehn Bilder warten schon. Es hilft, eine Minute zu warten. |
| Der Container wird beendet (`OOMKilled`), wenn jemand ein Bild hochlädt | Zu wenig Arbeitsspeicher, siehe „Eigene Bilder“: mindestens 768 MB. |
| Im Protokoll steht `Bilder: Eine Datei ließ sich nicht löschen (…)` oder `Bilder: Aufräumen fehlgeschlagen` | Rechte in `/data/images`: Der Prozess läuft als uid 1000 und muss dort schreiben und löschen dürfen. Die Dateien bleiben liegen; das nächste Aufräumen beim Start löscht sie nach einem Tag, sofern kein Spiel auf sie zeigt. |
| Anmeldung meldet, der Anmeldedienst sei nicht erreichbar | `OIDC_ISSUER` falsch, Discovery-Dokument nennt einen anderen `issuer` (bei einem Pfad auch der Schrägstrich am Ende), oder der Container erreicht den Anbieter nicht. Auch ein falsches Client-Geheimnis zeigt sich so. |
| Anmeldung bleibt im Kreis oder bricht nach dem Anbieter ab | `ORIGIN` stimmt nicht mit der Adresse im Browser überein, die Redirect-Adresse ist beim Anbieter nicht eingetragen, oder der Browser bekommt die Seite ohne HTTPS. |
| Claude meldet 401 mit `invalid_token` | Zugriffstoken ist kein JWT, mit HS256 signiert oder hat einen anderen Empfänger als in `MCP_AUDIENCES`. |
| Ein Skript bekommt bei POST, PUT, PATCH oder DELETE `403` mit `Cross-site … form submissions are forbidden` | Der Kopf `Content-Type: application/json` fehlt, auch bei Anfragen ohne Body, siehe „Zugang für Skripte und KI-Programme“. |
| Eine Person hat zwei Konten | `sub` oder `iss` unterscheiden sich zwischen Web und Claude, etwa bei zwei getrennten Clients oder geändertem Subject mode. |

## Stand der Verbindungsprobe

- **Image-Bau:** Auf dem Entwicklungsrechner gibt es kein Docker. Das `Dockerfile` ist noch nicht gebaut worden. Ersatzweise ist geprüft, dass die Stufen sich auf dem Rechner nachbilden lassen: eine frische Installation nur der Laufzeitpakete, `npm run build` ohne gesetzte Variablen und `node build` mit allen Variablen. Dabei antwortete `/healthz` mit `200`. Ohne die Binärdatei von `better-sqlite3` startet der Server nicht (Fehlercode beim Start). Dasselbe gilt für `sharp`: Die zwei Prüfzeilen des `Dockerfile` (wortgleich aus der Datei) gelangen in dieser Nachbildung durch, die Pakete `@img/sharp-linux-x64` und `@img/sharp-libvips-linux-x64` kamen mit `npm ci --omit=dev --ignore-scripts` ins `node_modules`, und ein Bild ließ sich über `node build` mit `BODY_SIZE_LIMIT=11M` hochladen und wieder lesen. Für arm64 und für die Prüfzeile im gebauten Image gilt das Gleiche wie für den Rest: offen, bis ein Docker-Bau stattgefunden hat.
- **Sicherung und Wiederherstellung:** In den automatischen Tests geprüft (Sicherung während Schreibvorgängen, Auswahl der letzten 14, Sommerzeit, Wiederherstellen in ein leeres Verzeichnis mit gleichen Zahlen für Spiele, Partien und Bilder). Der Server (`node build`) holt die Sicherung beim Start nach und beendet sich auf SIGTERM sofort, auch mit wartendem Timer. Das Wiederherstellungsskript lief in einer Nachbildung der Laufzeitstufe (nur Laufzeitpakete, `migrations/` und `scripts/restore.ts`, Aufruf über `npm run restore`). Offen: im gebauten Image (kein Docker auf dem Entwicklungsrechner) und das Zurückspielen einer Sicherung vom echten Server; beides gehört zur Auslieferung.
- **Eigene Bilder:** In den automatischen Tests geprüft (Umwandeln mit Drehung und ohne Metadaten, Grenzen, fremde Konten, Löschen und Archivieren, Aufräumen, Größe der Anfragen für Bild, REST, MCP und Formulare) und im Browser (Hochladen, Ersetzen, Entfernen, abgelaufene Anmeldung, früher Tipp). Dazu eine Messung des Arbeitsspeichers mit den schwersten Bildern (siehe „Eigene Bilder“). Offen: Das Hochladen vom echten Handy (Foto aufnehmen, HEIC vom iPhone) und hinter dem echten Proxy mit seinem Limit.
- **Abnahme und Layout:** In den automatischen Tests geprüft (`tests/e2e/abnahme.spec.ts`: Anmeldung über den Test-Anmeldedienst, Standort und Spiel mit eigenem Bild anlegen, umziehen, Partie eintragen, in Statistik und Tagebuch wiederfinden, dieselben Daten über REST, MCP mit Schlüssel und MCP mit Anmeldung, Sammelimport wie durch eine KI, ein zweites Konto sieht nirgends etwas, und das Protokoll des Servers enthält weder Schlüssel noch Tokens, Sitzungen, Mitspielernamen, Titel noch Notizen; `tests/e2e/layout.spec.ts`: alle Bereiche, Details, Formulare, Standorte und Schlüssel mit 100 Spielen bei 320, 390, 768 und 1280 px, hell und dunkel, ohne seitliches Scrollen, mit Tippflächen ab 44 px und ohne axe-Verstöße gegen WCAG 2.1 A und AA). Offen, weil sie nur mit dem Auftraggeber gehen: ein echtes Regalfoto mit Claude, die Anmeldung mit den echten Konten, das Zurückspielen einer Sicherung vom echten Server.
- **Claude und authentik:** offen. Die Angaben zu authentik oben sind noch an keiner echten Instanz bestätigt. Dafür braucht es die öffentliche Adresse der App, einen aus dem Internet erreichbaren Anmeldedienst und deine Zustimmung zur Auslieferung. Danach folgen der Connector `<ORIGIN>/mcp` in Claude (Web und Handy-App) und der Aufruf von `verbindung_pruefen`. Das Ergebnis trägst du hier ein.
