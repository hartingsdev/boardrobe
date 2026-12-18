# Brettspiele, Schritt 1: Sammlung und Tagebuch

Stand: 18.12.2026, vom Auftraggeber freigegeben.

Kennzeichnung: **[Auftrag]** hat der Auftraggeber so entschieden. **[Vorschlag]** ist eine Festlegung von Claude, der noch niemand ausdrücklich zugestimmt hat.

## Wozu

Vor Spieleabenden wird lange diskutiert, was gespielt wird. Am Ende soll die App diese Diskussion mit einem passenden Vorschlag beenden. Dafür muss sie wissen, welche Spiele es gibt, wo sie stehen und was wann gespielt wurde. Schritt 1 schafft diese Grundlage und ist auch allein nützlich.

Ausgangslage: etwa 100 Spiele, bisher nirgends erfasst. Vermutlich gibt es zwei Standorte, 99 % der Spiele stehen an einem davon. Ein Spiel am anderen Standort ist am Abend nicht erreichbar.

## Ziele

- Die Sammlung lässt sich mit Hilfe einer KI über eine Schnittstelle erfassen, statt 100 Spiele abzutippen. [Auftrag]
- Am Handy ist schnell zu sehen, welche Spiele an einem Standort stehen und zur Runde passen.
- Eine Partie ist in wenigen Sekunden eingetragen.
- Das Design funktioniert zuerst am Handy und ist wiederverwendbar. [Auftrag]

## Nicht in Schritt 1

- Vorschläge, Chat, Ablehnungen und deren Statistik: Schritt 2 [Auftrag]
- Bilderkennung in der App: Das übernimmt die KI, die über die Schnittstelle zugreift. [Auftrag]
- Geteilte Sammlungen: Konten bleiben vorerst getrennt. [Auftrag]
- Eigene KI oder KI-Schlüssel in der App
- Punktestände, Erweiterungen als eigener Typ, Offline-Betrieb [Vorschlag]

Misslungen wäre die App, wenn das Erfassen oder Eintragen lästig ist oder wenn ein Konto Daten eines anderen sieht.

## Nutzer und Anmeldung

- Es gibt zunächst zwei Konten, den Auftraggeber und einen Freund mit eigener Sammlung. [Auftrag]
- Die Anmeldung läuft über Standard-OpenID-Connect und ist nicht auf einen Anbieter zugeschnitten. Der Auftraggeber nutzt dafür sein vorhandenes authentik. [Auftrag] Verwendet wird Authorization Code mit PKCE.
- Der Freund erhält einen Zugang beim selben Anbieter, hier authentik. Wer die App nutzen darf, wird nur dort geregelt. [Vorschlag]
- Beim ersten Login entsteht das Konto automatisch. Schlüssel sind `issuer` und `sub`, nicht die E-Mail-Adresse. [Vorschlag]
- Mitspieler sind Namen im jeweiligen Konto und brauchen keinen Zugang. [Auftrag]
- Rollen und Verwaltungsoberfläche gibt es nicht.

## Daten

Jeder Datensatz gehört genau einem Konto. Jeder Zugriff wird serverseitig darauf eingeschränkt; fremde Datensätze verhalten sich wie nicht vorhandene.

| Objekt | Pflicht | Optional |
|---|---|---|
| Standort | Name (eindeutig im Konto) | |
| Spiel | Titel, Standort | Spieler min/max, Dauer min/max in Minuten, Komplexität (leicht, mittel, schwer), Art als mehrere Schlagwörter, Notiz, Schachtelfarbe (sonst automatisch), eigenes Bild, BGG-Kennung, schon vor der App gespielt (ja, nein, unbekannt) |
| Mitspieler | Name (eindeutig im Konto) | |
| Partie | Spiel, Datum | Standort (vorbelegt mit dem des Spiels), Mitspieler, Notiz |

Regeln [Vorschlag]:

- Ein Eintrag steht für ein Exemplar. Wer ein Spiel doppelt besitzt, legt es zweimal an.
- Nur Titel und Standort sind Pflicht. Fehlende Angaben werden als unbekannt gezeigt. Passt deshalb die Einordnung oder die Auswahl von Personenzahl und Zeit nicht, erscheinen diese Spiele getrennt unter „Angaben fehlen“.
- Von der KI geschätzte Angaben tragen pro Feld die Markierung „geschätzt“. Sie verschwindet, sobald man das Feld in der Oberfläche speichert oder bestätigt.
- Spiele mit Partien werden archiviert statt gelöscht, damit das Tagebuch vollständig bleibt. Spiele ohne Partien lassen sich löschen.
- Ein Standort lässt sich erst löschen, wenn dort kein Spiel mehr steht. Frühere Partien behalten seinen Namen.
- „Schon vor der App gespielt“ ist ohne Angabe unbekannt. Es lässt sich im Formular, im Import und über die Schnittstellen setzen, auch für viele Spiele auf einmal. Einzelne frühere Partien müssen nicht nachgetragen werden.
- Ein Umzug ändert nur den aktuellen Standort, nicht frühere Partien.
- Eine Partie hat ein Datum ohne Uhrzeit, in der Zeitzone Europe/Berlin. Mehrere Partien am selben Tag sind möglich. Den Zeitpunkt der Eingabe speichert die App zusätzlich.

## BoardGameGeek

Die App nutzt die von der BGG-Gemeinschaft empfohlene Spielerzahl. [Auftrag] Der Rest dieses Abschnitts ist [Vorschlag].

- Ein Spiel lässt sich mit seinem BGG-Eintrag verknüpfen: Suche nach Titel, Auswahl des Treffers. Auch KI und Import können Treffer abfragen und die Kennung setzen. Unklare Treffer werden nie still übernommen.
- Je Spielerzahl speichert die App die Stimmen für „Best“, „Recommended“ und „Not Recommended“. Die Einstufung mit den meisten Stimmen zählt; bei Gleichstand oder ohne Stimmen gibt es keine Aussage.
- Spielerzahl, Dauer und Komplexität von BGG füllen nur leere oder geschätzte Felder. Eigene Angaben haben Vorrang. BGG-Werte werden getrennt und unverändert gespeichert, weil die Bedingungen Veränderungen untersagen.
- Wählt man eine Personenzahl, stehen Spiele mit „am besten“ auf jedem Brett oben und mit „eher nicht“ unten, jeweils mit Text auf der Schachtel. Aussortiert wird nur nach der erlaubten Spielerzahl.
- Abgerufen wird auf dem Server, höchstens 20 Spiele je Anfrage, mit mindestens 5 Sekunden Abstand, und das Ergebnis wird gespeichert. Ohne Token oder bei Ausfall funktioniert die App normal weiter.
- BGG wird als Quelle genannt und mit dem Logo „Powered by BGG“ verlinkt.
- **Vorab nötig:** Der Auftraggeber registriert die App bei BGG und hinterlegt das Token auf dem Server.
- **Ungeklärt:** Die Originalseiten waren beim Schreiben nicht abrufbar, die Angaben stammen aus Suchergebnissen. Vor dem Bau sind dort zu prüfen: Dauer der Speicherung, Nutzung der Coverbilder und ob Daten als Eingabe an eine KI gehen dürfen. Das Training von KI ist untersagt. Bis zur Klärung geben MCP und Schritt 2 keine BGG-Werte weiter.

## Artwork

- Jedes Spiel hat ein Artwork passend zum Spiel. [Auftrag] Ohne eigenes Bild ist das ein gezeichnetes Motiv nach Art des Spiels, etwa Plättchen, Karten, Würfel oder Sechsecke. [Vorschlag]
- Optional lässt sich ein eigenes Bild hochladen: groß in der Detailansicht, klein links auf der Schachtel, am selben Platz wie das Motiv. Text liegt nie direkt auf dem Bild. [Auftrag: optional; Ausgestaltung Vorschlag]
- JPEG, PNG und WebP bis 10 MB, vom Server verkleinert und neu kodiert, ohne Metadaten, nur im eigenen Konto abrufbar und Teil der Sicherung. Keine Einbindung fremder Bildadressen.
- BGG-Cover kommen erst infrage, wenn die Rechte geklärt sind.

## Oberfläche

Die Oberfläche ist deutsch. Der klickbare Prototyp `docs/design/prototyp.html` zeigt Aussehen und Aufbau; sein Code ist Wegwerfcode.

- **Spiele:** nach Dauer gegliedert: bis 30 min, über 30 bis 60 min, über 1 Stunde, zuletzt „Angaben fehlen“. Maßgeblich ist die längste angegebene Dauer. Innerhalb eines Bretts alphabetisch, bei gewählter Personenzahl zuerst nach BGG-Empfehlung. Dazu gibt es die Suche nach Titel, die Auswahl „Wie viele seid ihr?“ (alle, 1 bis 7), die Auswahl „Wie viel Zeit habt ihr?“ (egal, bis 30 min, bis 1 Std., bis 2 Std.) [Auftrag] und einen Schalter für Spiele am Hauptstandort. Der Schalter erscheint erst ab zwei Standorten; welcher der Hauptstandort ist, legt man unter „Mehr“ fest. Spiele an anderen Standorten tragen den Ort auf der Schachtel. Filter nach Komplexität und Art entfallen in der Oberfläche, die Schnittstellen unterstützen sie. [Vorschlag nach Kritik an der ersten Filterlogik] Die Detailansicht zeigt Angaben und letzte Partien; umziehen geht dort mit einem Tipp.
- **Was spielen wir?:** Knopf oben in der Spieleansicht als Einstieg zur KI-Befragung. [Auftrag: schon jetzt vorsehen] In Schritt 1 öffnet er nur ein Blatt mit dem Hinweis, dass die Vorschläge mit Schritt 2 kommen; Schritt 2 ersetzt den Inhalt durch das Gespräch. [Vorschlag]
- **Spiel hinzufügen:** steht unter „Mehr“. [Auftrag] Nur bei leerer Sammlung bietet die Spieleansicht es direkt an. [Vorschlag]
- **Tagebuch:** Partien nach Monat, neueste zuerst. Eintragen, ändern, löschen. Datum ist heute, Standort der des Spiels, Mitspieler sind optional und lassen sich direkt neu anlegen.
- **Statistik:** Jede Statistik zeigt die konkreten Spiele, zunächst die ersten fünf, auf Wunsch alle. Ein Tipp öffnet das Spiel. [Auftrag] Davor steht der Platz, außer bei nie gespielten Spielen; bei gleicher Anzahl teilen sich Spiele einen Platz. Die Detailansicht nennt den Platz nach Partien. Wer eine Partie gewonnen hat, wird nicht erfasst. [Vorschlag] Die Listen sind: am häufigsten gespielt, lange nicht gespielt (letzte Partie am längsten her), noch nie gespielt. Unter „noch nie gespielt“ stehen nur Spiele ohne Partie, die als vorher nicht gespielt markiert sind. Spiele ohne Partie mit „ja“ oder „unbekannt“ stehen unter „noch keine Partie eingetragen“. Balken sind proportional zur Anzahl. Titel und Wert stehen über dem Balken. Archivierte Spiele zählen nur bei „am häufigsten gespielt“.
- **Mehr:** Spiel hinzufügen, Standorte, Mitspieler, Zugänge für KI und API, Export der eigenen Daten als JSON, Abmelden.

Beim ersten Start führt ein leerer Zustand zum Anlegen des ersten Standorts und danach des ersten Spiels.

## Theme und Layout

Auftrag ist ein Theme und Layout, das „immer“ nutzbar ist. Annahme: für alle weiteren Schritte dieser App und übertragbar auf andere eigene Projekte. [Vorschlag]

**Drei getrennte Ebenen:**

1. **Theme:** Farben, Schrift, Abstände und Radien als CSS-Variablen in einer Datei, mit heller und dunkler Variante nach Systemeinstellung. Für ein anderes Projekt ändert man nur diese Datei.
2. **Allgemeine Bausteine:** App-Rahmen, Schaltfläche, Feld, Filterknopf, Blatt/Dialog, Meldung, Leerzustand. Sie enthalten keine Brettspielbegriffe und kein festes Aussehen außerhalb des Themes.
3. **Brettspielspezifisch:** der Schachtelstapel.

Ein eigenes Paket oder Repository entsteht erst, wenn ein zweites Projekt es braucht.

**Leitidee:** Spiele liegen als farbige Schachteln gestapelt im Regal, ein Regalbrett je Spieldauer. Schwerere Spiele haben dickere Schachteln. Alles andere bleibt ruhig.

**Schrift:** Archivo, eine Familie; schmal geschnitten auf den Schachteln, normal im Text. Sie wird mit der App ausgeliefert und nicht von Google geladen.

**Layout nach Breite:**

| Breite | Navigation | Inhalt | Details und Formulare |
|---|---|---|---|
| bis 719 px | Leiste unten | eine Spalte | Blatt von unten |
| ab 720 px | Leiste links | Regale nebeneinander | Dialog |
| ab 1100 px | Leiste links | Regale nebeneinander | Spieldetails als feste rechte Spalte, Formulare als Dialog |

**Qualität:** ab 320 px ohne seitliches Scrollen, Tippflächen mindestens 44 px, Kontrast nach WCAG AA, vollständig per Tastatur bedienbar, reduzierte Bewegung wird respektiert. Farbe ist nie der einzige Informationsträger. Die App lässt sich auf den Startbildschirm legen.

## Schnittstellen

REST und MCP nutzen dieselbe Fachlogik wie die Oberfläche, mit denselben Prüfungen und Kontogrenzen. [Auftrag: Schnittstelle für KI; Ausgestaltung Vorschlag]

**Funktionen:** Spiele suchen, anlegen, ändern, umziehen, archivieren; Spiele gesammelt importieren; Standorte und Mitspieler auflisten und anlegen; Partien auflisten, eintragen, ändern, löschen; Statistik abfragen. Endgültiges Löschen von Spielen und Standorten geht nur in der Oberfläche.

**Sammelimport:**

- bis zu 200 Spiele je Aufruf, Standort und geschätzte Felder je Spiel
- Probelauf, der nur das Ergebnis zeigt und nichts speichert
- Gleicher Titel ohne Beachtung von Groß- und Kleinschreibung am selben Standort gilt als Dublette und wird übersprungen; am anderen Standort wird er angelegt und gemeldet.
- Fehlerhafte Zeilen werden gemeldet; gespeichert wird entweder alles Gültige oder bei einem technischen Fehler nichts.

Typischer Ablauf: Die KI bekommt ein Regalfoto, erkennt Titel, ergänzt Angaben, zeigt die Liste, startet nach Zustimmung den Import.

**Zugang:**

- **Claude (Web, Desktop, Handy):** MCP über HTTP mit OAuth über denselben OIDC-Anbieter. Dort ist ein Client fest angelegt, dessen Zugangsdaten in Claude eingetragen werden. Automatische Registrierung wird nicht vorausgesetzt, weil ihre Verfügbarkeit in der freien authentik-Version unklar ist. Die App prüft Aussteller, Empfänger und Ablauf des Tokens und ordnet es über `sub` dem Konto zu.
- **REST, Skripte und MCP-Programme mit festem Schlüssel:** persönliche Schlüssel, erzeugt unter „Mehr“. Sie werden einmal angezeigt, nur als Hash gespeichert, sind benennbar, widerrufbar und wahlweise nur lesend.

Die Verbindung Claude, authentik und App ist das größte technische Risiko. Sie wird als Erstes mit einer minimalen Funktion ohne echte Daten erprobt. Dafür müssen App und authentik aus dem Internet erreichbar sein, denn Claude verbindet sich aus der Cloud. Scheitert sie oder ist die Erreichbarkeit nicht gewünscht, bleibt der Weg mit persönlichem Schlüssel über Claude Code. Der Foto-Import am Handy entfällt dann.

## Technik und Betrieb

Der Auftraggeber wollte eine eigenständige Überlegung ohne Blick in seine vorhandenen Repos. Alles hier ist [Vorschlag]:

- eine Anwendung in TypeScript mit SvelteKit für Oberfläche, REST und MCP
- SQLite mit versionierten Migrationen
- Auslieferung als ein Container hinter dem vorhandenen HTTPS-Zugang, Datenbank auf einem dauerhaften Volume
- Konfiguration über Umgebungsvariablen: öffentliche Adresse, OIDC-Aussteller, Client-Daten, erlaubte Token-Empfänger, BGG-Token (optional), Sitzungsgeheimnis
- tägliche konsistente Datenbanksicherung in ein konfiguriertes Verzeichnis; der Abtransport gehört zur Server-Infrastruktur
- Endpunkt für Zustandsprüfung; Protokolle ohne Tokens, Namen und Notizen

**Offen, Entscheidung des Auftraggebers:** unter welcher öffentlichen Adresse die App laufen soll und ob authentik aus dem Internet erreichbar ist. Beides braucht schon die Verbindungsprobe am Anfang. Die übrige Entwicklung läuft lokal mit einem Test-Anmeldedienst. Änderungen an authentik und am Server erfolgen nur nach ausdrücklicher Zustimmung.

## Fertig, wenn

1. Anmeldung über OpenID Connect funktioniert, erprobt mit authentik, und zwei Konten nachweislich über Oberfläche, REST und MCP getrennt sind.
2. Ein echtes Regalfoto mit Claude zu importierten Spielen am richtigen Standort führt.
3. Eine Partie ohne Mitspieler aus der Spielansicht mit höchstens drei Tipps eingetragen ist.
4. Die vier Bereiche bei 320, 390, 768 und 1280 px in Hell und Dunkel geprüft sind.
5. Fachregeln, Import und Kontotrennung durch automatische Tests abgedeckt sind; der Weg Anmelden, Spiel anlegen, umziehen, Partie eintragen durch einen Browsertest.
6. Eine Datensicherung einmal erfolgreich zurückgespielt wurde.

## Ausblick auf Schritt 2

Ein Gespräch in der App schlägt jeweils genau ein Spiel vor. [Auftrag] Regeln filtern nach Standort, Runde und Zeit, die KI wählt und begründet. Ablehnungen mit oder ohne Grund gelten für den Abend und fließen in eine Statistik ein. Schritt 1 enthält dafür nur den Einstiegsknopf, aber keine ungenutzten Tabellen; die strukturierten Spieldaten und das Tagebuch reichen als Grundlage.
