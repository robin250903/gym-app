# Gym-App

Trainings-Tracker fürs Fitnessstudio als **PWA** fürs iPhone. Alle Daten bleiben lokal auf dem Gerät
(IndexedDB). Es gibt kein Backend, keinen Login und keinen Sync, und die App funktioniert komplett offline.

**Stack:** Vite · React · TypeScript · Dexie (IndexedDB) · vite-plugin-pwa (Service Worker) · Vitest.
Die Diagramme sind ein kleines eigenes SVG-Bauteil statt Recharts. Für drei einfache Liniendiagramme
spart das rund 100 KB JavaScript.

## Lokal starten

Voraussetzung: [Node.js](https://nodejs.org) 22 oder neuer.

```powershell
npm install
npm run dev        # http://localhost:5173/gym-app/
npm test           # Unit-Tests (Progression, 1RM, Rekorde)
npm run build      # Produktions-Build nach dist/
npm run preview    # Build lokal ansehen (inkl. Service Worker)
```

Die App-Icons werden mit `npm run icons` aus `scripts/generate-icons.mjs` erzeugt.

## Deployen (GitHub Pages)

Jeder Push auf `main` baut die App, führt die Tests aus und veröffentlicht sie über
`.github/workflows/deploy.yml` auf GitHub Pages:

**https://robin250903.github.io/gym-app/**

Einmalig eingerichtet: Unter **Settings → Pages → Build and deployment → Source** ist **„GitHub Actions“**
gewählt. Den Workflow kann man unter **Actions** auch manuell starten.

> Das Repo ist öffentlich, damit Pages ohne GitHub Pro funktioniert. Deine Trainingsdaten sind davon nicht
> betroffen, weil sie nur auf dem iPhone liegen. Öffentlich sind nur der Code und der Seed-Trainingsplan.

Alternative: **Vercel**. Projekt importieren, Build-Befehl `npm run build`, Output `dist`. Dafür muss in
`vite.config.ts` die Konstante `BASE` auf `'/'` stehen.

## Aufs iPhone installieren

1. Die URL oben in **Safari** öffnen. Andere Browser können auf iOS keine Web-Apps installieren.
2. **Teilen-Button** antippen, dann **„Zum Home-Bildschirm“** und **„Hinzufügen“**.
3. Die App einmal vom Home-Bildschirm öffnen, solange du Internet hast. Danach ist alles offline verfügbar.

Updates: Wenn eine neue Version deployt ist, holt sich die App sie beim nächsten Öffnen mit Internet automatisch.
Manchmal braucht es zweimal Öffnen.

Hinweise:
- Der Timer-Ton in der App kommt nur, wenn das iPhone nicht stumm geschaltet ist. Das optische Signal (blinkende Leiste)
  gibt es immer. Musik aus anderen Apps läuft weiter.
  Für das Pausenende im Hintergrund siehe [Benachrichtigung am Pausenende](#benachrichtigung-am-pausenende).
- Der Bildschirm bleibt während eines laufenden Trainings an (Screen Wake Lock, ab iOS 18.4 in Home-Screen-Apps).

## Benachrichtigung am Pausenende

iOS hält Web-Apps im Hintergrund an, darum kann die App am Pausenende nicht selbst piepen, wenn du in einer
anderen App bist oder das iPhone gesperrt ist. Dafür gibt es eine **Push-Benachrichtigung**: Beim Abhaken eines
Satzes meldet die App einem kleinen Server „Benachrichtigung in X Sekunden“. Deine Musik läuft dabei weiter.

Der Server ist ein **Cloudflare Worker** (Ordner `worker/`, kostenloser Tarif reicht). Er speichert nur das
Push-Abo des iPhones und den laufenden Timer, keine Trainingsdaten. Die Schlüssel für Web Push (VAPID) erzeugt er
beim ersten Aufruf selbst.

### Einmalig einrichten

1. Kostenloses Konto auf [dash.cloudflare.com](https://dash.cloudflare.com/sign-up) anlegen und einmal
   **Workers & Pages** öffnen. Falls Cloudflare nach einer `workers.dev`-Subdomain fragt, einen Namen wählen.
2. **API-Token** erstellen: Profil → **API Tokens** → **Create Token** → Vorlage **„Edit Cloudflare Workers“** →
   bei *Account Resources* dein Konto wählen → **Create Token** → Token kopieren.
3. In GitHub im Repo unter **Settings → Secrets and variables → Actions → New repository secret** einen Secret
   `CLOUDFLARE_API_TOKEN` mit dem Token anlegen. (Nur falls der Token Zugriff auf mehrere Konten hat, zusätzlich
   `CLOUDFLARE_ACCOUNT_ID`.)
4. Deploy starten: Push auf `main` oder unter **Actions → Deploy auf GitHub Pages → Run workflow**. Der Workflow
   deployt erst den Worker und baut dann die App mit dessen Adresse.
5. Auf dem iPhone die App (vom Home-Bildschirm) öffnen → **Einstellungen → App → „Benachrichtigung am
   Pausenende“** einschalten und Mitteilungen erlauben. Mit **„Test-Benachrichtigung in 10 s“** prüfen: tippen,
   iPhone sperren, warten.

Ohne den Secret wird der Worker nicht deployt und der Schalter zeigt „nicht eingerichtet“. Alles andere läuft wie
gewohnt.

Hinweise:
- Ton und Banner richten sich nach iPhone-Einstellungen → Mitteilungen → Gym. Bei stumm geschaltetem iPhone
  vibriert es nur, ein Fokus-Modus kann die Benachrichtigung unterdrücken.
- Beim Abhaken eines Satzes braucht das iPhone kurz Internet. Ohne Internet piept es wie bisher erst, wenn du die
  App wieder öffnest.
- Ist die App am Pausenende offen, piept wie bisher die App selbst, die Benachrichtigung wird dann abgesagt.

Lokal testen: `cd worker && npm install && npx wrangler dev` startet den Worker auf `http://localhost:8787`.
Dann im Hauptordner `VITE_PUSH_SERVER=http://localhost:8787 npm run build && npm run preview`.

## Backup

Alle Daten liegen **nur auf dem iPhone**. Wird die App gelöscht, sind die Daten weg. Darum regelmäßig sichern:

- **Exportieren:** Einstellungen → **Backup exportieren**, dann im Teilen-Dialog z. B. **„In Dateien sichern“**
  (iCloud Drive) wählen.
- **Importieren:** Einstellungen → **Backup importieren …** und die JSON-Datei auswählen. Dabei werden **alle
  aktuellen Daten ersetzt**.

Die App bittet iOS beim Start außerdem, den Speicher dauerhaft zu behalten (`navigator.storage.persist()`).
Unter Einstellungen → App siehst du den Status.

## Projektstruktur

```
src/
  db/          Datenmodell (types.ts), Dexie-DB, Seed-Daten, Schreibzugriffe (repo.ts), Backup, Live-Hooks
  logic/       Reine Logik ohne UI: progression.ts (doppelte Progression), records.ts (1RM, Rekorde),
               history.ts (Verlauf, Statistik), plan.ts (Training anlegen), weights.ts (Gewichtsschritte)
  lib/         Formatierung, Pausentimer (Timestamp-basiert), Ton, Wake Lock, Hash-Router
  components/  Wiederverwendbare UI-Bausteine (Übungskarte, Timer-Leiste, Zahlenfeld, Diagramm …)
  pages/       Screens: Training, Trainingsansicht, Zusammenfassung, Verlauf, Fortschritt, Einstellungen
worker/        Push-Server (Cloudflare Worker): Benachrichtigung am Pausenende, Web Push ohne Bibliothek
public/push-sw.js  Zeigt die Push-Benachrichtigung an (wird in den Service Worker eingebunden)
```

### Progressionslogik (kurz)

- Solange nicht **alle** Arbeitssätze das obere Ende des Wdh-Bereichs erreichen, bleibt das Gewicht gleich
  und das Ziel ist +1 Wdh.
- Wenn alle Sätze oben sind, kommt das nächste Gewicht (Schritt bzw. nächster Wert der Liste) mit dem
  unteren Ende als Ziel.
- Bei einem Sprung von **mehr als 10 %** (z. B. Kurzhantel 10 → 12,5 kg) gibt es gemischte Sätze. Pro
  Training kommt ein Satz mit dem neuen Gewicht dazu, sobald das untere Ende geschafft ist.
- „Gewicht beibehalten“ übernimmt das alte Gewicht. Alle Werte bleiben frei änderbar.
- Wird das untere Ende zweimal hintereinander **deutlich** verfehlt (ein Satz 2+ Wdh darunter), erscheint der
  Hinweis „Gewicht evtl. etwas zu hoch?“. Das Gewicht wird dabei nicht automatisch reduziert.
