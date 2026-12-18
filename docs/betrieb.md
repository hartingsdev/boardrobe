# Betrieb

Diese Anleitung ist für dich, wenn du die Brettspiele-App auf einem eigenen Server betreibst. Sie läuft als ein Container hinter einem Reverse-Proxy, der HTTPS bereitstellt. Die Daten liegen in einer SQLite-Datenbank auf einem Volume. Die Anmeldung läuft über einen beliebigen OpenID-Connect-Anbieter (OIDC); authentik dient unten nur als Beispiel.

Alle Adressen in diesem Dokument sind Platzhalter: `spiele.example.org` für die App und `id.example.org` für den Anmeldedienst.

## Image bauen und starten

Im Repository liegt ein mehrstufiges `Dockerfile` auf Basis von `node:24-bookworm-slim`. Es baut die Anwendung, installiert nur die Laufzeitpakete und startet `node build` als Nutzer `node` (uid 1000), nicht als root. Der Server lauscht auf Port 3000, Daten liegen unter `/data`.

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

Die Datei `brettspiele.env` legst du neu an. Kopiere nicht `.env.example`: Diese Vorlage ist für die Entwicklung gedacht, ihre Pfade (`./data`) überschreiben die Pfade des Images, und der Container könnte dort nicht schreiben. Für den Betrieb genügt dieser Block, in dem du die Werte mit `<…>` ersetzt:

```sh
ORIGIN=https://spiele.example.org
DATA_DIR=/data
BACKUP_DIR=/backup
OIDC_ISSUER=https://id.example.org/application/o/brettspiele/
OIDC_CLIENT_ID=<Client-ID aus dem Anmeldedienst>
OIDC_CLIENT_SECRET=<Client-Geheimnis aus dem Anmeldedienst>
SESSION_SECRET=<Ausgabe von: openssl rand -base64 48>
```

Das Geheimnis hängst du am einfachsten so an: `echo "SESSION_SECRET=$(openssl rand -base64 48)" >> brettspiele.env`. Weitere Variablen stehen im nächsten Abschnitt. Schreibe die Werte ohne Anführungszeichen, denn `docker run --env-file` wertet sie nicht aus. `BACKUP_DIR=/backup` passt zum zweiten Volume oben; mit nur einem Volume lässt du die Zeile weg, dann gilt `/data/backup` (siehe „Volume und Sicherung“). Veröffentliche Port 3000 nicht ins Netz, sondern nur auf `127.0.0.1` oder in einem internen Docker-Netz; der Reverse-Proxy ist der einzige Weg von außen.

## Umgebungsvariablen

Die App prüft alle Variablen beim Start. Ist eine fehlerhaft, startet sie nicht: Der Prozess endet mit einem Fehlercode, und im Protokoll stehen die Namen der fehlerhaften Variablen, nie ihre Werte.

| Variable | Pflicht | Standard | Bedeutung |
|---|---|---|---|
| `ORIGIN` | ja | – | Öffentliche Adresse der App, zum Beispiel `https://spiele.example.org`. Nur Schema, Host und gegebenenfalls Port, kein Pfad. Daraus bilden sich die Redirect-Adresse der Anmeldung, die Cookies, der Schutz vor fremden Formularen und die Adresse `<ORIGIN>/mcp`. |
| `DATA_DIR` | ja | `/data` (Image) | Ordner für die Datenbank `app.db` und die Bilder. |
| `BACKUP_DIR` | ja | `/data/backup` (Image) | Ordner für die täglichen Sicherungen, siehe unten. |
| `OIDC_ISSUER` | ja | – | Aussteller des Anmeldedienstes. Er muss dieselbe Adresse sein wie der Eintrag `issuer` im Discovery-Dokument. Hat die Adresse einen Pfad, zählt jedes Zeichen, auch der Schrägstrich am Ende (`…/brettspiele/` ist nicht `…/brettspiele`); bei einer Adresse ohne Pfad ist er gleichgültig. Die Tokens tragen den `issuer` des Dokuments unverändert in `iss`. Alles Weitere liest die App unter `<OIDC_ISSUER>/.well-known/openid-configuration`. `https` ist Pflicht; `http` gilt nur für `localhost` und `127.0.0.1`. |
| `OIDC_CLIENT_ID` | ja | – | Kennung des OIDC-Clients. |
| `OIDC_CLIENT_SECRET` | ja | – | Geheimnis des OIDC-Clients. |
| `SESSION_SECRET` | ja | – | Signiert die kurzlebigen Anmelde-Cookies. Mindestens 32 Zeichen, zufällig, geheim, zum Beispiel aus `openssl rand -base64 48`. Wechselst du den Wert, brechen nur laufende Anmeldungen ab; bestehende Sitzungen bleiben gültig. |
| `MCP_AUDIENCES` | nein | Client-ID und `<ORIGIN>/mcp` | Erlaubte Empfänger (`aud`) für Zugriffstokens von KI-Programmen, kommagetrennt. Setzt du die Variable, ersetzt sie beide Standardwerte. Zum ID-Token siehe „Anforderungen an den OIDC-Client“. |
| `BGG_TOKEN` | nein | – | Token für die BoardGameGeek-API. Ohne Token läuft die App ohne BGG-Daten. |
| `BGG_AI_ALLOWED` | nein | `false` | Nur der Wert `true` erlaubt, BGG-Werte und -Treffer an KI-Programme und die REST-Schnittstelle zu liefern. |

Für den Node-Server (adapter-node) gelten diese Variablen. Die Voreinstellungen des Images sind für den Betrieb hinter einem Proxy gedacht:

| Variable | Standard | Bedeutung |
|---|---|---|
| `HOST` | `0.0.0.0` (Image) | Adresse, auf der der Server lauscht. Ändere sie nicht: Der Healthcheck im Image fragt `127.0.0.1` ab. |
| `PORT` | `3000` (Image) | Port des Servers im Container. |
| `BODY_SIZE_LIMIT` | nicht gesetzt (512 KB) | Größte erlaubte Anfrage. Das Image ändert den Standard nicht; mit der Funktion für eigene Bilder (bis 10 MB) wird ein höherer Wert nötig, dann wird diese Anleitung ergänzt. |
| `SHUTDOWN_TIMEOUT` | nicht gesetzt (30 s) | So lange wartet der Server beim Beenden auf offene Anfragen. `docker stop` wartet nur 10 Sekunden, bevor es den Container hart beendet. |
| `ADDRESS_HEADER`, `XFF_DEPTH` | nicht gesetzt | Würden die Adresse des Besuchers aus einem Header wie `X-Forwarded-For` lesen. Die App braucht sie bisher nicht; setze die Variablen nur, wenn dein Proxy den Header selbst setzt und nicht von außen durchreicht. |

Setze nicht `PROTOCOL_HEADER`, `HOST_HEADER` und `PORT_HEADER`. Solange `ORIGIN` gesetzt ist, legt allein `ORIGIN` die öffentliche Adresse fest, und die Header von außen werden ignoriert. So kann niemand der App über einen gefälschten `Host` oder `X-Forwarded-Proto` eine andere Adresse unterschieben. Ohne `ORIGIN` würde der Server die Adresse aus den Headern ableiten; die App verlangt `ORIGIN` deshalb in jedem Fall.

## Volume und Sicherung

`/data` enthält die Datenbank `app.db` mit den Hilfsdateien `app.db-wal` und `app.db-shm` und später die Bilder. Lege dafür ein Volume an, sonst gehen die Daten mit dem Container verloren. Das Volume muss auf einem lokalen Dateisystem liegen, nicht auf NFS oder SMB, weil SQLite im WAL-Modus arbeitet.

Der Prozess läuft als uid 1000. Ein benanntes Docker-Volume übernimmt die Rechte aus dem Image. Bei einem eingehängten Ordner (Bind-Mount) setzt du sie selbst: `chown 1000:1000 /pfad/zum/ordner`.

`BACKUP_DIR` ist der Ordner für die tägliche, konsistente Sicherung der Datenbank. Diese Sicherung ist noch nicht gebaut; sie entsteht in einem späteren Schritt, die Variable ist schon vorgesehen. Bis dahin legt nichts den Ordner an: Die App erzeugt nur `DATA_DIR`, das Image nur `/data` und `/backup`. Der Standard `/data/backup` existiert also noch nicht, und `/backup` ist leer.

Der Standard läge außerdem auf demselben Volume wie die Daten. Das schützt vor Fehlern in der App, aber nicht vor dem Verlust des Volumes. Hänge deshalb ein zweites Volume ein (`-v brettspiele-backup:/backup`, `BACKUP_DIR=/backup`), am besten auf einem anderen Datenträger. Das Image legt `/backup` mit den richtigen Rechten an. Den Abtransport der Sicherungen auf einen anderen Rechner übernimmst du mit deiner Server-Infrastruktur; die App erledigt ihn nicht.

Kopiere die Datei `app.db` nicht im laufenden Betrieb, denn Teile der Daten stehen dann noch in `app.db-wal`.

## Zustandsprüfung

Beim Start öffnet die App Konfiguration und Datenbank und wendet fehlende Migrationen an. Gelingt das nicht, startet der Server gar nicht: Der Prozess endet sofort mit einem Fehlercode, und das Protokoll nennt den Grund. Bei der Konfiguration sind das die Namen der fehlerhaften Variablen, nie ihre Werte. Mit `restart: unless-stopped` startet Docker den Container danach immer wieder neu; `docker ps` zeigt `Restarting`, und `docker logs brettspiele` zeigt die Meldung.

`GET /healthz` antwortet mit `200` und `{"ok":true}`, wenn die Datenbank antwortet, sonst mit `503` und `{"ok":false}`. Das kommt nur vor, wenn die Datenbank erst im laufenden Betrieb ausfällt, etwa weil das Volume verschwindet. Der Grund steht dann im Protokoll. Die Abfrage braucht keine Anmeldung und nennt keine Einzelheiten.

Das Image hat einen Healthcheck darauf (`docker ps` zeigt `healthy` oder `unhealthy`). Er benutzt `node`, weil das Image kein `curl` enthält. Fehlt die native Bibliothek `better-sqlite3`, bricht schon der Bau des Images ab, und ein Server ohne sie startet nicht.

## Reverse-Proxy

Der Proxy stellt `ORIGIN` unter HTTPS bereit und gibt alles an den Container weiter:

- **HTTPS mit gültigem Zertifikat.** Claude verbindet sich nur über HTTPS. Bei einem `https`-`ORIGIN` trägt das Sitzungscookie das Präfix `__Host-` und `Secure`. Der Browser nimmt es nur über HTTPS an; liefert der Proxy trotzdem über `http` aus, scheitert die Anmeldung. TLS endet am Proxy, vom Proxy zum Container geht es unverschlüsselt über `127.0.0.1` oder ein internes Netz.
- **Alle Pfade durchreichen**, besonders `/mcp`, `/.well-known/oauth-protected-resource/` und `/auth/`. Setze vor `/mcp` und `/.well-known/` keine eigene Anmeldung (Basic-Auth, Forward-Auth, SSO-Schutz des Proxys): Claude kann sie nicht durchlaufen, und die App prüft den Zugang selbst. Nur `/healthz` darfst du nach Belieben einschränken.
- **Aus dem Internet erreichbar**, wenn du Claude benutzen willst. Claude verbindet sich aus der Cloud mit `<ORIGIN>/mcp`. Auch der Anmeldedienst muss dann von dort erreichbar sein.
- **Größe der Anfragen:** Lass mindestens 11 MB zu, weil Bilder bis 10 MB vorgesehen sind (nginx: `client_max_body_size 11m;`). Das Limit des Node-Servers selbst steht oben unter `BODY_SIZE_LIMIT`.
- **Zeitlimits und Puffer:** Die App antwortet mit gewöhnlichem JSON, ohne Websockets und ohne Ereignisströme. Die üblichen Zeitlimits (60 Sekunden) genügen, besondere Einstellungen gegen Pufferung brauchst du nicht.
- **Header:** `Host` und `X-Forwarded-*` darfst du setzen, die App wertet sie nicht aus (siehe `ORIGIN`).

Beispiel für nginx:

```nginx
server {
    listen 443 ssl;
    server_name spiele.example.org;
    # ssl_certificate und ssl_certificate_key wie bei deinen anderen Seiten

    client_max_body_size 11m;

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

## Aktualisieren

1. Sichere das Volume `/data`.
2. Baue das neue Image und starte den Container neu (`docker compose up -d --build`).
3. Die App wendet fehlende Datenbank-Migrationen beim Start an. Jede läuft in einer eigenen Transaktion; schlägt eine fehl, startet die App nicht (der Prozess endet mit einem Fehlercode) und der Fehler steht im Protokoll.

## Wenn etwas nicht geht

| Beobachtung | Mögliche Ursache |
|---|---|
| Der Container startet immer wieder neu (`Restarting`) | Der Server bricht beim Start ab: Variable fehlt oder ist fehlerhaft, `/data` ist nicht beschreibbar (Rechte für uid 1000), die Datenbank ist beschädigt, eine Migration schlägt fehl oder `better-sqlite3` lässt sich nicht laden. `docker logs brettspiele` nennt den Grund. |
| `/healthz` antwortet mit 503 | Die Datenbank antwortet im laufenden Betrieb nicht mehr, zum Beispiel weil das Volume nicht mehr da ist. Das Protokoll nennt den Grund. |
| Anmeldung meldet, der Anmeldedienst sei nicht erreichbar | `OIDC_ISSUER` falsch, Discovery-Dokument nennt einen anderen `issuer` (bei einem Pfad auch der Schrägstrich am Ende), oder der Container erreicht den Anbieter nicht. Auch ein falsches Client-Geheimnis zeigt sich so. |
| Anmeldung bleibt im Kreis oder bricht nach dem Anbieter ab | `ORIGIN` stimmt nicht mit der Adresse im Browser überein, die Redirect-Adresse ist beim Anbieter nicht eingetragen, oder der Browser bekommt die Seite ohne HTTPS. |
| Claude meldet 401 mit `invalid_token` | Zugriffstoken ist kein JWT, mit HS256 signiert oder hat einen anderen Empfänger als in `MCP_AUDIENCES`. |
| Eine Person hat zwei Konten | `sub` oder `iss` unterscheiden sich zwischen Web und Claude, etwa bei zwei getrennten Clients oder geändertem Subject mode. |

## Stand der Verbindungsprobe

- **Image-Bau:** Auf dem Entwicklungsrechner gibt es kein Docker. Das `Dockerfile` ist noch nicht gebaut worden. Ersatzweise ist geprüft, dass die Stufen sich auf dem Rechner nachbilden lassen: eine frische Installation nur der Laufzeitpakete, `npm run build` ohne gesetzte Variablen und `node build` mit allen Variablen. Dabei antwortete `/healthz` mit `200`. Ohne die Binärdatei von `better-sqlite3` startet der Server nicht (Fehlercode beim Start).
- **Claude und authentik:** offen. Die Angaben zu authentik oben sind noch an keiner echten Instanz bestätigt. Dafür braucht es die öffentliche Adresse der App, einen aus dem Internet erreichbaren Anmeldedienst und deine Zustimmung zur Auslieferung. Danach folgen der Connector `<ORIGIN>/mcp` in Claude (Web und Handy-App) und der Aufruf von `verbindung_pruefen`. Das Ergebnis trägst du hier ein.
