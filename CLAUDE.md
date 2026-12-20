# SCHMACKOFATZ — Arbeitskontext

Selbst-gehostete Rezept-Web-App im Bauhaus-Stil für einen Familienhaushalt.
Läuft als **Home-Assistant-Add-on auf dem Raspberry Pi 5**, erreichbar nur im
Tailnet unter <https://schmackofatz.tail75f7a2.ts.net> (91 Rezepte). Der README
beschreibt die Funktionen; diese Datei hält fest, was man beim Arbeiten am Code
wissen muss und nicht aus ihm ablesen kann.

**Sprache: Deutsch.** Antworten, UI-Texte, Code-Kommentare, Commit-Messages —
alles auf Deutsch. Englisch nur in `image_subject` (Prompt für die Bildgenerierung).

## Architektur in drei Sätzen

**SQLite ist die Quelle der Wahrheit** (`library.db`, better-sqlite3, WAL). Google
Drive ist ein *einseitiger* Backup-Mirror: der Sync-Worker schreibt Markdown + PDF
dorthin (inkl. Lösch-Propagierung), liest aber nie zurück. Die App ist ein
SvelteKit-Server (adapter-node); angemeldet wird mit dem Home-Assistant-Konto,
Google nur noch für den Kalender. Externe Dienste
sind Gemini (Import), Cloudflare Workers AI (Aquarell-Bilder), Typst (PDF-Karten), Bring
(Einkaufsliste) und Google Calendar (Wochenplan).

```
src/routes/        Seiten (Bibliothek, Rezept, /add, Inventar, Wochenplan,
                   Einkaufsliste, Statistik, Einstellungen, Admin, Login,
                   auth/ha/* (HA-Anmeldung), kalender/verbinden (Google-OAuth))
src/hooks.server.ts  Auth-Gate (Sitzungs-Cookie) + Worker-Start + Crash-Guard
core/              Domänenlogik (Parser, Skalierung, Theming, Typst-Render)
core/services/     DB + Migrationen, Bibliothek, Import(-Queue), Bilder, Bring,
                   Kalender, Inventar, Drive-Sync, Nutzer, Statistik
scripts/           nur noch Wartungsläufe gegen die DB (seed, Backfills, Icons)
templates/card.typ Typst-Layout der Rezeptkarte; fonts/ = gebündelte Jost
schmackofatz/      das HA-Add-on (config.yaml, Dockerfile, run.sh, DOCS.md)
```

`$core` ist der Import-Alias für `core/` (in `svelte.config.js`).

### Speichermodell

Drei Orte, klare Rollen:

| Ort | Inhalt |
|-----|--------|
| SQLite `library.db` | Rezept doppelt: in Spalten (`ingredients_json`, `steps_json`, …) für UI/Suche **und** als `markdown_body` (Round-Trip-Original) |
| `<projectRoot>/assets/` | die Aquarell-Bilder als Dateien — Typst greift beim Rendern darauf zu (im Add-on `/data/root/assets`) |
| Drive `Rezepte/{md,pdf,assets}/` | einseitiger Backup-Spiegel |

**In die DB** wird synchron im Request geschrieben (better-sqlite3 ist synchron):
`insertRecipe` beim Import, `updateRecipe` beim Bearbeiten, `softDeleteRecipe`
beim Löschen (setzt nur `deleted_at`). Bild und Schritt→Zutat-Zuordnung tröpfeln
Sekunden später asynchron nach.

**Nach Drive** nie direkt, immer über die Tabelle `sync_queue`: `enqueueUpsert`
beim Import, Bearbeiten, Bild-Neugenerierung und nach der Bildablage
(`image-store.ts`), `enqueueDelete` beim Löschen. Der Worker (`drive-sync.ts`)
läuft nur mit `RECIPE_SYNC=1`, wird 200 ms nach jedem Schreibzugriff angestoßen
und zusätzlich alle 30 s; er liest `markdown_body` frisch aus der DB, rendert das
PDF neu und lädt md + pdf + Bild per rclone hoch. Fünf Fehlversuche → `error`.
Löschen ist Drive-gesteuert: die soft-gelöschte Zeile bleibt liegen, bis rclone
alle drei Dateien weg hat — erst dann `purgeRecipe`.

**PDFs werden nirgends dauerhaft gespeichert:** die Web-Ansicht rendert bei jedem
Abruf frisch nach `tmp` und löscht sofort; der Sync-Worker rendert seine eigene
Kopie für Drive.

**Dominierend ist SQLite.** Drive wird im Betrieb *nie* gelesen — der einzige
Rückweg ist der Seed (`scripts/seed-from-drive.ts`, im Add-on automatisch über
`/config/restore/`). Die eigentliche Sicherung von DB *und* Bildern ist seit dem
Umzug das HA-Backup (`backup: cold`).

### Anmeldung

Home Assistant spricht OAuth2 im IndieAuth-Stil: `client_id` ist `ORIGIN/`, keine
Registrierung, die `redirect_uri` muss auf demselben Host liegen. Die App holt nur
die Identität (`auth/current_user` — gibt es **nur per WebSocket**) und widerruft
das HA-Token sofort. Sitzungen liegen in der Tabelle `sessions` (30 Tage), damit
Sperren und Abmelden sofort wirken. Jedes HA-Konto ist freigegeben, die Rolle
folgt HA bei jeder Anmeldung; die App kann nur sperren. Reine HA-Konten tragen
eine Platzhalter-Mail `ha-<id>@ha.local` (`users.email` ist NOT NULL). Der erste
HA-Owner übernimmt die Seed-Owner-Zeile samt `created_by` der Rezepte.

Der Kalender ist davon getrennt: `/kalender/verbinden` → Google → `/kalender/callback`,
Tokens verschlüsselt in `google_tokens` (Schlüssel `AUTH_SECRET`).

### Nutzungsmessung

Seit 04.09. protokolliert die App, was getan wird — in `audit_log` (leer seit
Migration 001, befüllt seit 009), ausgewertet im Nutzungsblock auf `/statistik`
(`core/services/events.ts`).

Serverseitig verbucht: `recipe_view`, `cook_start`, `pdf_export` (erst nach
erfolgreichem Render), `import` (mit Quelle), `shopping_add`, `plan_meal`. Die
Suche filtert clientseitig über den Volldatensatz — sie meldet deshalb als
einzige entprellt an `POST /api/events`, der ausschließlich `search` von
angemeldeten Nutzern annimmt.

Alle Ranglisten sind nach **verschiedenen Personen** gewichtet
(`COUNT(DISTINCT user_id)`, danach erst die Anzahl) und zeigen beides an — bei
drei Haushaltsmitgliedern bestimmt sonst eine vielnutzende Person das Bild. Eine
Aufschlüsselung *pro Person* gibt es bewusst nicht.

**Regeln, die nicht aufgeweicht werden sollten:** keine IP, kein User-Agent,
kein Referrer; Suchbegriffe normalisiert und gekappt; Aufbewahrung 12 Monate
(täglicher Aufräumlauf via `startEventRetention()`); `recordEvent()` schluckt
jeden Fehler, weil Messen nie einen Request kosten darf. Bei drei namentlich
bekannten Nutzern ist jedes Event faktisch personenbezogen — deshalb bleibt die
Auswertung aggregiert.

## Lokal arbeiten

```bash
RECIPE_DEV_USER=alessio.bisgen@gmail.com npm run dev   # Anmeldung umgehen, Port 5173
npm run check    # svelte-check — Ziel bleibt 0 Fehler / 0 Warnungen
npm run build    # Produktionsbuild (adapter-node)
```

Vite legt `.env` nicht in `process.env` — Variablen beim Start voranstellen.
`RECIPE_DEV_USER` muss auf eine **existierende, freigegebene** Mail in der DB zeigen.
Den echten HA-Login lokal testen: `ORIGIN=http://localhost:<port>` und
`HA_EXTERNAL_URL=http://192.168.1.93:8123` — HA akzeptiert localhost als client_id.

`svelte-check` erfasst `scripts/` nicht (sie hängen nicht an `src/`). Nach
Änderungen dort zusätzlich prüfen:

```bash
npx tsc --noEmit --ignoreConfig --allowImportingTsExtensions --moduleResolution bundler \
  --module esnext --target es2023 --strict --skipLibCheck --types node scripts/*.ts
```

## Betrieb (Home-Assistant-Add-on)

Der VPS ist seit Dezember abgebaut; die App läuft als lokales Add-on auf dem Pi
(HAOS, aarch64, 8 GB). Das Repo ist selbst ein Add-on-Repository
(`repository.yaml` + Ordner `schmackofatz/`). Update = auf `main` pushen und
`version` in `schmackofatz/config.yaml` erhöhen; HA baut dann auf dem Pi neu.

- **Der Add-on-Build sieht nur den Ordner `schmackofatz/`** — deshalb klont das
  Dockerfile den Code von GitHub (Repo ist öffentlich). Lokaler Testbau ohne Push:
  `git daemon --export-all --base-path=~/Projects/claude …` starten und
  `DOCKER_BUILDKIT=0 docker build --build-arg APP_REPO=git://host.docker.internal/schmackofatz schmackofatz/`.
  `/data` mit `options.json` und `/config` per `-v` einhängen.
- **Typst löst Symlinks auf** und weist Dateien außerhalb von `--root` ab. Darum ist
  der Projekt-Root im Add-on `/data/root` mit echtem `assets/`; `run.sh` kopiert
  `templates/` und `fonts/` bei jedem Start frisch hinein.
- **Erreichbarkeit:** Das Add-on öffnet Port 3000 am Host; das vorhandene
  Tailscale-Add-on veröffentlicht ihn als Tailscale Service `svc:schmackofatz`
  (HTTPS). Kein eigenes tailscaled im Container. Zwei Fallen beim Einrichten:
  Die Ports der Service-Definition in der Konsole müssen **genau `tcp:443`**
  sein (sonst „some required ports are missing"), und Services brauchen einen
  **eigenen Grant** — `{"src":["autogroup:member"],"dst":["svc:schmackofatz"],"ip":["tcp:443"]}`.
- **Clients brauchen aktives Tailscale, auch zu Hause** — die App und die
  HA-Anmeldeseite liegen beide nur im Tailnet. Ein LAN-Zugang über
  `http://192.168.1.93:3000` liefert zwar die Seite, der Login scheitert aber,
  weil client_id/Callback auf die ts.net-Adresse zeigen.
- `AUTH_SECRET` erzeugt `run.sh` einmalig nach `/data/auth_secret` — geht er
  verloren, sind alle Bring-/Kalender-Verknüpfungen unlesbar.
- rclone-Konfiguration: `/addon_configs/<repo>_schmackofatz/rclone.conf`
  (im Container `/config`). Die geteilte rclone-client_id läuft 2026 aus.

## Bildgenerierung

Cloudflare Workers AI (`@cf/black-forest-labs/flux-1-schnell`, kostenloses
Tageskontingent), Variablen `CLOUDFLARE_ACCOUNT_ID` und `CLOUDFLARE_API_TOKEN`
in den Add-on-Optionen. Zuvor Pixazo — dessen Guthaben war leer (HTTP 403). Das Modell
nimmt **keinen `seed`** an (HTTP 400); jeder Aufruf liefert ein neues Bild.

## Feedback

Rückmeldungen aus `/feedback` landen nur in der Tabelle `feedback` und werden
unter `/admin/rueckmeldungen` gelesen und abgehakt. Eine Push-Benachrichtigung
gibt es bewusst nicht mehr: Telegram ist seit 13.12. vollständig ausgebaut
(Bot, Webhook, Empfänger-Tabellen via Migration `011_drop_notify`). Mail kommt
ebenfalls nicht in Frage — `alessiobisgen.de` ist per SPF/DMARC/leerem DKIM als
„versendet keine Mail" konfiguriert.

## Wartende Aktionen sichtbar machen

Jede Aktion, die auf etwas Externes wartet, zeigt eine Ladeanzeige — sonst wirkt
die App eingefroren (siehe den Blockade-Befund unten). Zwei Bausteine:

- `src/lib/Spinner.svelte` — rotierender Bogen in `currentColor`, sitzt in
  Knöpfen wie in Textzeilen, respektiert `prefers-reduced-motion`.
- Ein globaler Ladebalken in `+layout.svelte` (über `navigating` aus
  `$app/state`, erst nach 150 ms) für **Seitenwechsel**, die serverseitig auf
  externe Daten warten: Einkaufsliste und Inventar holen von Bring, Kalender von
  Google.

Muster für Formulare: `let läuft = $state(false)` plus `use:enhance`-Handler, der
vor `update()` setzt und danach zurücknimmt. Bei Seiten mit vielen kleinen
Formularen (Einkaufsliste, Wochenplan) stattdessen **ein Zähler** und eine
Sammelanzeige — nicht ein Zustand je Formular.

Sonderfall PDF-Link: Das ist eine Navigation in einen neuen Tab, dort greift kein
`enhance`. Der Zustand wird beim Klick gesetzt und über das `focus`-Ereignis des
Fensters wieder aufgelöst (plus 30-s-Notbremse).

Beim Testen solcher Anzeigen: Der Import prüft URLs gegen interne Adressen
(SSRF-Schutz), ein `localhost`-Ziel wird sofort abgelehnt. Für Browser-Tests
deshalb `window.fetch` künstlich verzögern, statt einen langsamen Server zu bauen.

## Konventionen

- **Migrationen sind append-only.** Neue mit nächster id (`013_…`) ans Ende von
  `core/services/migrations.ts` hängen — eingebettete SQL-Strings, bewusst keine
  losen `.sql`-Dateien (Vite kopiert sie nicht ins Bundle).
- **Keine Tests im Projekt.** Änderungen werden über `npm run check`, `npm run build`
  und einen gezielten Smoke-Test gegen den gebauten Server verifiziert (Server mit
  eigener `RECIPE_DB_PATH` starten, nicht gegen die echte DB testen).
- **Trunk-based:** alles landet auf `main`, das Add-on baut aus `main`.
- Kommentare erklären das *Warum*, nicht das Was; sie sind im Bestand deutsch und
  ganzsätzig.

## Ist-Zustand (Stand 2026-12-13)

**Umzug VPS → Pi in Arbeit.** Der VPS wurde abgebaut, `library.db` ist verloren
(Nutzer, Inventar, Bring-/Kalender-Verknüpfungen, Statistik, Feedback). Erhalten
ist der Drive-Spiegel, lokal gesichert unter
`~/Projects/claude/vserver/backup/schmackofatz-drive-2026-12-13/` (91 md / pdf /
Bilder + `md-lsjson.json` mit den Drive-Erstellzeiten). Lokaler Testbau des
Add-ons mit dieser Sicherung: 91 Rezepte, 91 Bilder, 91 Originalzeiten, PDF ok.

Erledigt: Telegram ausgebaut (`62b899d`), Anmeldung über HA statt Google
(`e828e73`), Seed nimmt Slug aus dem Dateinamen und Zeiten aus Drive (`a091f6e`),
Add-on (`b7009fc`). **Seit 19.12. installiert** als `b3e34050_schmackofatz`
(Repository `b3e34050`), aus der Sicherung wiederhergestellt: 91 Rezepte /
91 Bilder / 91 Originalzeiten. Über `svc:schmackofatz` im Tailnet
erreichbar, HA-Login vom Handy (Mobilnetz) am 20.12. erfolgreich. Offen:
Google- und Cloudflare-Optionen, Schritt→Zutat-Zuordnung, Drive-Spiegel
(`drive_sync`, rclone.conf). Altes Add-on `local_recipe_bot` liegt noch gestoppt
auf dem Pi.

Noch offen: **`purgeRecipe()` räumt die `images`-Tabelle nicht mit ab** — beim
endgültigen Löschen eines Rezepts bleiben Bild-Zeile und Asset-Datei liegen.

## Offene Punkte

- **App-Blockade — gefunden und behoben (06.09.).** Die App fror regelmäßig für
  *alle* Nutzer ein. Ursache waren synchrone Kindprozesse im einzigen
  Node-Event-Loop: `renderCard` rief Typst per `execFileSync` (durch die
  Auto-Fit-Schleife bis zu 17 Läufe je Karte), der Drive-Sync-Worker rclone per
  `spawnSync` (drei Netzaufrufe je Rezept). Am laufenden System gemessen: ein
  einzelner Drive-Upsert blockierte die App **7,2 s**, nach der Umstellung auf
  `execFile` (asynchron, mit Timeout) **0,27 s**. Merke: **in diesem Projekt nie
  wieder `*Sync`-Kindprozesse im Serverpfad** — jeder davon legt die ganze App
  für alle still.
- **Redirect-Crash, Ursache weiterhin offen.** Davon zu unterscheiden: zwischen
  15.08. und 31.08. hat sich der Prozess 15× mit `ERR_UNHANDLED_REJECTION` /
  Grund `#<Redirect>` beendet. Der Guard in `src/hooks.server.ts` hält den Server
  am Leben und loggt `Redirect(<status> → <ziel>)`; `tracedRedirect()` aus
  `src/lib/traced-redirect.ts` markiert alle sieben eigenen Redirect-Stellen.
  **Beim nächsten Vorfall sagt das Log die Antwort** — seit dem Deploy am 04.09.
  ist keiner mehr aufgetreten. Nicht mit der Blockade oben verwechseln: Das hier
  ist ein Prozessende, das war ein Hänger.
- **Gemini Free-Tier-Tagescap:** Importe scheitern bei Erschöpfung (der Auto-Retry
  aus `import-queue.ts` fängt es ab, löst es aber nicht). Billing am Google-Key
  aktivieren.
- **Google-OAuth-Client im Status „Testing"?** Dann verfallen Kalender-Tokens nach
  7 Tagen — vor der Inbetriebnahme prüfen.
- **Schritt→Zutat-Zuordnung fehlt nach dem Restore.** `node scripts/map-steps-db.ts`
  braucht Zugriff auf den Container (Gemini-Key gesetzt); noch nicht gelaufen.
- **`users.telegram_id` und `feedback.notified` bleiben ungenutzt im Schema** —
  SQLite kann die UNIQUE-Spalte nicht droppen, Migrationen sind append-only.

## Aktueller Fokus

**Umzug auf den Pi abschließen** — Add-on installieren, Tailscale Service und
Optionen einrichten, Bibliothek wiederherstellen. Danach
wieder Stabilität & Wartung.

## Diese Datei pflegen

Sie ist das Langzeitgedächtnis des Projekts. Nach jeder Session mit dauerhaftem
Erkenntnisgewinn hier nachziehen: geänderte Deployment-Schritte, neue
Konventionen, gelöste und neu entdeckte offene Punkte, Fokusverschiebungen.
Was im Code oder im README schon steht, gehört *nicht* hierher.
