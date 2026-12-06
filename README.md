# TTC Astoria Kelmis – Web-App auf GitHub Pages

Dieser Ordner ist eine **separate Kopie** der Web-App für den Umzug von Netlify zu GitHub Pages.
Der Originalordner `TT App` und die Netlify-Seite bleiben unverändert. Wenn hier etwas schiefgeht,
läuft die alte Version einfach weiter.

**Inhalt:** exakt dieselben 25 Dateien wie im letzten Netlify-Upload (`TT App/claude_fix/netlify_upload.zip`),
plus die leere Datei `.nojekyll` und diese Anleitung. Alle Pfade in der App sind relativ, deshalb läuft sie
auf GitHub Pages ohne Code-Änderung. Die Daten-Abfrage über Google Apps Script funktioniert von
GitHub Pages aus genauso wie von Netlify.

---

## Schritt 1: GitHub-Konto anlegen (einmalig, kostenlos)

1. Öffne https://github.com/signup
2. E-Mail, Passwort und einen **Benutzernamen** wählen (z. B. `astoria-kelmis`).
   Der Benutzername steht später in der Adresse der App: `https://BENUTZERNAME.github.io/...`
3. E-Mail bestätigen. Der kostenlose Tarif („Free“) reicht völlig.

## Schritt 2: Repository anlegen

1. Oben rechts auf **+** → **New repository** klicken.
2. **Repository name:** z. B. `tt-app` (die App ist dann unter `https://BENUTZERNAME.github.io/tt-app/` erreichbar).
   *Tipp:* Nennst du das Repo genau `BENUTZERNAME.github.io`, läuft die App direkt unter `https://BENUTZERNAME.github.io/`.
3. **Public** auswählen (GitHub Pages ist im kostenlosen Tarif nur für öffentliche Repos verfügbar;
   die Dateien sind auf Netlify heute ohnehin auch öffentlich abrufbar).
4. Ein Häkchen bei **Add a README file** setzen und auf **Create repository** klicken.

## Schritt 3: Dateien hochladen

**Variante A – im Browser (am einfachsten):**
1. Im neuen Repository auf **Add file** → **Upload files** klicken.
2. Im Windows-Explorer den Ordner `TT App GitHub Pages` öffnen, **alle Dateien markieren** (Strg+A)
   und in das Browserfenster ziehen. Die Datei `.nojekyll` muss mit dabei sein.
3. Unten auf **Commit changes** klicken.

**Variante B – mit GitHub Desktop (bequemer für spätere Updates):**
1. https://desktop.github.com installieren und mit dem GitHub-Konto anmelden.
2. **File → Clone repository** → `tt-app` auswählen und in einen Ordner auf dem PC klonen.
3. Die Dateien aus `TT App GitHub Pages` in diesen geklonten Ordner kopieren.
4. In GitHub Desktop unten links eine kurze Beschreibung eintragen („Erste Version“),
   auf **Commit to main** und danach auf **Push origin** klicken.

## Schritt 4: GitHub Pages einschalten

1. Im Repository oben auf **Settings** klicken, links **Pages** wählen.
2. Unter **Build and deployment** → **Source:** „Deploy from a branch“.
3. **Branch:** `main`, Ordner `/ (root)` → **Save**.
4. Nach 1–2 Minuten erscheint oben die Adresse, z. B. `https://BENUTZERNAME.github.io/tt-app/`.
   Den Fortschritt siehst du im Reiter **Actions**.

## Schritt 5: Testen

- Adresse im Browser und auf dem Handy öffnen: Tabellen, Vorschau, Interclub, Spielberichte und
  Handicap-Tabelle durchklicken.
- Erst wenn alles passt, Mitgliedern den neuen Link geben. Die Netlify-Seite kann so lange parallel weiterlaufen.
- Auf dem Handy: im Chrome-Menü **„Zum Startbildschirm hinzufügen“**, damit die App wieder wie eine echte App startet.

---

## Updates veröffentlichen (statt Netlify-ZIP)

Jede Änderung im Repository wird automatisch veröffentlicht, ohne Credits und ohne Kosten.

- **Im Browser:** Add file → Upload files → geänderte Dateien hineinziehen (gleichnamige Dateien werden ersetzt) → Commit changes.
- **Mit GitHub Desktop:** geänderte Dateien in den geklonten Ordner kopieren → Commit → Push.

Nach 1–2 Minuten ist die neue Version online. Falls das Handy noch die alte Version zeigt: Seite neu laden
bzw. Browser-Cache leeren.

## Optional: eigene Domain (z. B. app.astoria-kelmis.be)

1. Settings → Pages → **Custom domain** eintragen → Save.
2. Beim Domain-Anbieter einen DNS-Eintrag anlegen:
   - für eine Subdomain wie `app.astoria-kelmis.be`: **CNAME** auf `BENUTZERNAME.github.io`
   - für die Hauptdomain: **A-Einträge** auf `185.199.108.153`, `185.199.109.153`, `185.199.110.153`, `185.199.111.153`
3. Wenn die Domain erkannt ist, **Enforce HTTPS** anhaken.

## Hinweise

- **Nicht im Repo:** die Android-App, Build-Ordner, AFTT-Cache-HTMLs und Hilfsskripte. Die bleiben im Original-Ordner.
- Die Adresse ändert sich gegenüber Netlify. Wenn Mitglieder die App über „Zum Startbildschirm hinzufügen“
  installiert haben, müssen sie sie einmal mit der neuen Adresse neu hinzufügen.
- Limits von GitHub Pages (1 GB Seitengröße, ca. 100 GB Traffic pro Monat) sind für diese App (rund 4,5 MB) kein Thema.

## Updates ans Handy bringen (Versionsnummer)

Damit Handys keine alte, zwischengespeicherte Version zeigen, trägt jede Veröffentlichung eine Versionsnummer:

1. In `version.json` die Nummer erhöhen, z. B. `{"version": "20261215-1"}`.
2. In `index.html` dieselbe Nummer bei `window.APP_VERSION = '…'` und bei allen `?v=…` (style.css und die .js-Dateien) eintragen
   (Suchen & Ersetzen der alten Nummer genügt).

Die App prüft beim Öffnen `version.json`. Ist dort eine neuere Nummer, lädt sie sich einmal automatisch neu.

## Hallen-Adressen (Navigation in der Vorschau)

`club_venues.js` enthält die Spiellokale der Gegnervereine aus dem AFTT-Vereinsverzeichnis (Stand 06.12.2026).
Bei Auswärtsspielen zeigt die Vorschau damit einen „📍 Navigation“-Knopf (Google Maps) und den Hallen-Hinweis.
Kommt ein neuer Gegnerverein dazu (z. B. nächste Saison), muss er dort ergänzt werden.
