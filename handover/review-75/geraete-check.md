# Geräte-Check: Boardrobe mit Vorlese-Programm

Ein Vorlese-Programm (Screenreader) liest vor, was auf dem Bildschirm steht. So bedienen blinde Menschen Handy und Computer. Hier geht es nur um das, was sich nicht automatisch prüfen lässt: **Was wird wirklich gesprochen?**

Pro Gerät dauert das etwa 10 Minuten. Notiere je Schritt „ja“, „nein“ oder was du gehört hast. Beim Hören bitte nicht mitlesen, sonst ergänzt man Fehlendes im Kopf.

**Vorher**
- Nimm am besten eine Testversion mit Testdaten. In der echten App ist nur anzulegen und zu löschen, was hier „Test“ heißt.
- Es sollte ein Spiel mit mehreren Wörtern im Titel geben, zum Beispiel „Die Siedler von Catan“, und eines mit englischem Titel, zum Beispiel „Terraforming Mars“.
- Stell die App unter „Meins“ > „Sprache“ auf Deutsch.

---

## Teil 1: TalkBack auf Android

**Einschalten:** Einstellungen > Bedienungshilfen > TalkBack. Auf Samsung-Handys heißt der Punkt „Eingabehilfe“.
**Ausschalten:** an derselben Stelle. Auf vielen Handys geht es auch, wenn du beide Lautstärketasten etwa 3 Sekunden hältst. Probier das Ausschalten zuerst.

**So bedienst du das Handy jetzt**

| Du willst | Geste |
|---|---|
| zum nächsten Element | mit einem Finger nach rechts wischen |
| zum vorigen Element | mit einem Finger nach links wischen |
| das Element drücken | irgendwo doppelt tippen |
| blättern | mit zwei Fingern schieben |

Öffne Boardrobe in Chrome, bevor du TalkBack einschaltest.

1. **Titel eines Spiels.** Wische in der Spieleliste bis zu „Die Siedler von Catan“.
   - Klingt der Titel wie einzelne Wörter? Oder wie ein Wort: „DieSiedlervonCatan“?
   - Ist der Titel ein Element, oder musst du für jedes Wort einmal wischen?
2. **Anzahl der Treffer.** Wähle bei „Wie viele seid ihr?“ die 3.
   - Sagt das Handy von selbst, wie viele Treffer es gibt? Einmal oder mehrmals?
3. **Meldung.** Öffne „Meins“, dann die Seite mit deinen Orten. Trag bei „Neuer Ort“ „Test“ ein und drücke „Ort hinzufügen“.
   - Wird „Test wurde hinzugefügt“ vorgelesen, ohne dass du wischst? Wie oft?
4. **Rückfrage.** Öffne den Ort „Test“ und drücke „Löschen“.
   - Hörst du die Frage „‚Test‘ löschen?“? Oder nur „Abbrechen“?
   - Drücke danach „Ja, löschen“. Wo bist du dann: in der Liste, oben auf der Seite oder an einer unklaren Stelle?
5. **Englischer Titel.** Stell die Sprache auf „English“ und speichere. Wische zu „Terraforming Mars“.
   - Wechselt die Stimme mitten im Titel zwischen Deutsch und Englisch?
   - Stell die Sprache danach zurück.

---

## Teil 2: NVDA unter Windows

**Installieren:** NVDA ist kostenlos, von nvaccess.org. Im Startfenster geht auch „Temporäre Kopie“, dann wird nichts installiert.
**Beenden:** Einfügen + Q, dann Enter. Die Taste „Einfügen“ (Einfg) ist die NVDA-Taste.
**Ruhe:** Strg unterbricht das Sprechen.
**Mitlesen:** Im NVDA-Menü (Einfügen + N) gibt es unter „Werkzeuge“ den „Sprachbetrachter“. Er zeigt das Gesprochene als Text; das lässt sich gut kopieren.

**Tasten:** Tab geht zum nächsten Bedienelement, Pfeil nach unten liest weiter, Enter drückt.

Öffne Boardrobe in Chrome oder Edge.

1. **Titel eines Spiels.** Geh mit Tab bis zu „Die Siedler von Catan“.
   - Einzelne Wörter oder ein zusammengeklebtes Wort?
   - Geh auch mit Pfeil nach unten darüber. Klingt es gleich?
2. **Rückfrage und Meldung.** Leg wie oben den Ort „Test“ an.
   - Wird die Meldung einmal vorgelesen?
   - Öffne „Test“ und drücke „Löschen“. Hörst du die Frage oder nur „Abbrechen“? Lösch den Ort danach.
3. **Komplexität.** Öffne „Spiel hinzufügen“. Tippe bei der Komplexität in das Feld für die Zahl von 1 bis 5 eine 3.
   - Sagt NVDA etwas dazu, welche Stufe das ist? Geh danach mit „Abbrechen“ hinaus, ohne zu speichern.
4. **Neuer Schlüssel. Nur in einer Testversion.** Öffne „Meins“ > „KI verbinden“. Trag bei „Wofür ist der Schlüssel?“ „Test“ ein und drücke „Schlüssel erstellen“.
   - Hörst du sofort, dass der Schlüssel da ist und du ihn jetzt kopieren sollst? Sperre ihn danach.
5. **Englischer Titel.** Wie Schritt 5 oben, mit „Terraforming Mars“.

---

## Ergebnis

| Schritt | Handy | Computer |
|---|---|---|
| Titel mit Pausen zwischen den Wörtern | | |
| Treffer werden angesagt | | – |
| Meldung genau einmal | | |
| Frage vor dem Löschen zu hören | | |
| Nach dem Löschen an sinnvoller Stelle | | – |
| Englischer Titel mit einer Stimme | | |
| Komplexität wird angesagt | – | |
| Neuer Schlüssel wird angesagt | – | |

Schreib bitte dazu: Handy-Modell, Android-Version, Browser und NVDA-Version.
