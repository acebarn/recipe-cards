# SCHMACKOFATZ 🍳

Eine selbst-gehostete **Rezept-Web-App** im Bauhaus-Stil: Rezepte importieren (Foto,
Link, Text), in einer durchsuchbaren Bibliothek verwalten und als druckfertige
**A5-Rezeptkarten (Querformat, via [Typst](https://typst.app))** mit KI-Aquarell-Symbol
rendern. Dazu Einkaufsliste, Wochenplan, Vorratskammer und ein Statistik-Dashboard.

Die App läuft als **Home-Assistant-Add-on** auf dem Raspberry Pi: ein **SvelteKit-Server**
(Node-Adapter) mit **SQLite**-Bibliothek, Anmeldung mit dem **Home-Assistant-Konto**,
erreichbar im Tailnet. Ein optionaler **Google-Drive-Spiegel** (rclone) hält Markdown + PDFs
lesbar vor; gesichert wird über die HA-Backups.

---

## Funktionen

**Bibliothek & Rezepte**
- Startseite mit Such-, Kategorie- und Region-Filtern (ein-/ausklappbar, farbcodiert),
  Listen-/Raster-Ansicht, Sortierung, „Neu"-Leiste und Umschaltern „nur meine Rezepte"
  sowie „vegetarisch/vegan" (Zutaten-Heuristik, in `localStorage` gemerkt).
- Rezeptseite mit Mengen-Skalierung, **Kochmodus**, **Rezeptkarte (PDF)**, Bearbeiten/
  Löschen (Besitzrechte), Bild-Neugenerierung (Admin).
- **Import** unter `/add` aus Link, Instagram-Reel, Text oder Foto(s) via Google Gemini.
- **Restefest** (`/restefest`): Rezept-Ranking nach vorhandenen Restzutaten.

**Einkaufen & Planen**
- **Einkaufsliste** über [Bring!](https://www.getbring.com/) – Zutaten eines Rezepts
  (skaliert) zusammenführen, Standardzutaten überspringen.
- **Vorratskammer** (`/inventar`): Inventar für Vorratsschrank & Tiefkühler, mit
  Mengen-Spinner, „wenig"-Markierung, Standardartikel-Vorlagen, Gruppen + gemerkter
  Zuordnung, und Vorschlägen aus zuletzt abgehakten Einkäufen. Beim „Auf die
  Einkaufsliste" fragt ein Dialog, was noch vorrätig ist.
- **Geteilter Haushalt**: Inventar mit anderen registrierten Nutzern teilen.
- **Wochenplan** + **Google-Kalender**: Rezepte als Mahlzeiten (Frühstück/Mittag/Abend/
  Zwischendurch) einplanen, auch wiederkehrend.

**Verwaltung**
- **Anmeldung mit Home Assistant**: Jedes HA-Konto des Haushalts kommt herein, die
  Rolle (Owner/Admin/Mitglied) folgt den HA-Rechten. Unter `/admin/members` lassen sich
  Konten sperren.
- **Rückmeldungen** (`/feedback`): Fehler, Wünsche, Lob — gelesen unter `/admin/rueckmeldungen`.
- **Einstellungen** (`/einstellungen`): Bring-Konto, Google-Kalender, Inventar an/aus,
  Haushalt, Benutzerverwaltung.
- **Statistik-Dashboard** (`/statistik`): Rezepte nach Kategorie, nach Land
  (interaktive Karte), häufigste Zutaten u. a.

---

## Tech-Stack

- **SvelteKit 2 / Svelte 5** (Runes), `@sveltejs/adapter-node`
- **SQLite** via `better-sqlite3` (WAL), Schema über eingebettete Migrationen
- Anmeldung per **Home-Assistant-OAuth**, Sitzungen in SQLite
- **Typst** für das PDF-Rendering der Karten, **Cloudflare Workers AI (FLUX)** für die Aquarell-Bilder,
  **Google Gemini** für den Import
- **bring-shopping** (Bring!), Google-Calendar-REST, **rclone** (Drive-Sicherung)
- Node ≥ 23.6 – TypeScript läuft ohne Build-Schritt direkt (auch in den Wartungsskripten)

---

## Lokale Entwicklung

```bash
git clone https://github.com/acebarn/recipe-cards.git
cd recipe-cards
npm install
cp .env.example .env        # Keys/Secrets eintragen (siehe unten)
npm run dev                 # http://localhost:5173
```

**Ohne Home Assistant (nur lokal):** Mit `RECIPE_DEV_USER=<mail einer existierenden,
freigegebenen DB-Mail>` wird die Anmeldung umgangen. Da Vite `.env` nicht ins echte
`process.env` legt, beim Start direkt voranstellen:

```bash
RECIPE_DEV_USER=du@example.com npm run dev
```

Weitere Befehle: `npm run build` / `npm run preview` (Produktion), `npm run check`
(svelte-check, Ziel 0 Fehler/0 Warnungen).

### Umgebungsvariablen (`.env`)

| Variable | Zweck |
|----------|-------|
| `AUTH_SECRET` | Schlüssel für verschlüsselte Bring-/Google-Geheimnisse — nie wechseln |
| `ORIGIN` | URL der App: client_id gegenüber HA und Basis der Callbacks |
| `HA_EXTERNAL_URL` | HA-Adresse, wie der Browser sie erreicht (Anmeldeseite) |
| `HA_INTERNAL_URL` | HA-Adresse für den Server (Add-on: `http://homeassistant:8123`; leer = extern) |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | OAuth-Client „Web", nur für den Kalender |
| `GEMINI_API_KEY` | Rezept-Import (Gemini) |
| `CLOUDFLARE_ACCOUNT_ID` / `CLOUDFLARE_API_TOKEN` | Aquarell-Bildgenerierung (Workers AI, FLUX schnell) |
| `RECIPE_DB_PATH` | Pfad zur SQLite-DB (Standard `<root>/data/library.db`) |
| `RECIPE_PROJECT_ROOT` | Root für Typst/Assets (im Container `/app`) |
| `RECIPE_SYNC` | `1` aktiviert den Drive-Sync-Worker (sonst aus) |
| `DRIVE_REMOTE` / `DRIVE_FOLDER` | rclone-Remote bzw. Drive-Ordner (Standard `drive` / `Rezepte`) |
| `RECIPE_DEV_USER` | nur lokal: Anmeldung umgehen |

Für den Kalender braucht der OAuth-Client die Scopes `calendar.events` +
`calendar.readonly` und die Redirect-URI `<ORIGIN>/kalender/callback`.

---

## Rezeptformat

Rezepte werden in der DB gehalten, aber als **Markdown mit YAML-Frontmatter** ein-/
ausgelesen (Round-Trip für Import/Drive). Beispiel:

```markdown
---
title: Zwiebelkuchen
category: brot            # Schlüssel, siehe Tabelle unten
region: Deutschland       # Land/Region → Flaggen-Emoji in der UI
tags: [deftig]
prep_time: 1:50           # "H:MM" oder reine Minuten
cook_time: 0:40
rest_time: 0:30
servings: 1
equipment: [auflaufform, pfanne]
difficulty: medium        # easy/medium/hard (dt. Synonyme erlaubt)
image_subject: a single slice of savory onion tart      # englische Bildbeschreibung
last_modified: 2025-10-20
---
# Zwiebelkuchen

## Zutaten
### Teig
- 250 g Mehl (Type 405)
### Füllung
- 1 kg Zwiebel

## Schritte
1. **Mehl** in eine Schüssel geben …

## Hinweise
- Mit Räucherpaprika verfeinern.
```

**Kategorie-Schlüssel:** `fruehstueck`, `vorspeisen`, `snacks`, `salate`, `suppen`,
`eintoepfe`, `hauptgerichte`, `beilagen`, `grundrezepte`, `saucen`, `brot`, `kuchen`,
`desserts`, `getraenke`. Zutaten dürfen nur Menge + Einheit + Zutat enthalten
(Zubereitungshinweise gehören in die Schritte).

---

## Wartungsskripte

Einmal-/Wartungsläufe gegen die SQLite-Bibliothek (nicht im Normalbetrieb nötig):

```bash
npm run seed                               # Bibliothek aus Google Drive in die DB ziehen
node scripts/gen-images-db.ts              # fehlende Aquarell-Bilder nachgenerieren (Workers AI)
node scripts/map-steps-db.ts               # Schritt→Zutat-Zuordnung neu erzeugen (Gemini)
node scripts/reprocess-ingredients.ts      # Zutaten neu parsen
node scripts/backfill-categories.ts        # Kategorien nachziehen
node scripts/backfill-region-times.ts      # Region/Zeiten nachziehen
node scripts/gen-icons.ts                  # PWA-Icons aus dem Logo rendern
```

Die Rezeptkarte besteht aus zwei A5-Seiten (Vorderseite: Metadaten + Zutaten + großes
Aquarell; Rückseite: Schritte + Hinweise). Die Grundfarbe ergibt sich aus `theme_color`,
sonst aus dem Bild, sonst deterministisch aus dem Titel. Voraussetzung fürs Rendern:
**Typst ≥ 0.14** im `PATH` (die Schrift *Jost* ist gebündelt; im Container ist beides drin).

---

## Betrieb (Home-Assistant-Add-on)

Das Repo ist zugleich ein Add-on-Repository (`repository.yaml`, Add-on im Ordner
[`schmackofatz/`](schmackofatz/)). In Home Assistant unter *Add-ons → Store →
Repositories* `https://github.com/acebarn/recipe-cards` hinzufügen und
**SCHMACKOFATZ** installieren. Das Image klont beim Bauen `main` und baut auf dem Pi.
Einrichtung, Wiederherstellung und Backup: siehe [`schmackofatz/DOCS.md`](schmackofatz/DOCS.md).

**Update:** Änderungen auf `main` pushen, `version` in `schmackofatz/config.yaml`
erhöhen — HA bietet dann das Update an und baut neu. Migrationen laufen beim Start.

### Google-Drive-Sicherung (optional)

Bei aktivem Worker (`RECIPE_SYNC=1`) werden Rezepte (`.md`) und PDFs nach Kategorie in
Drive gespiegelt (per **rclone**, im Add-on mit `/addon_configs/…/rclone.conf`):

```
Rezepte/
  md/<Kategorie>/<rezept>.md
  pdf/<Kategorie>/<rezept>.pdf
```

---

## Projektstruktur

```
src/routes/        SvelteKit-Seiten (Bibliothek, Rezept, Import, Inventar, Wochenplan,
                   Einkaufsliste, Statistik, Einstellungen, Admin, Login,
                   auth/ (HA-Anmeldung), kalender/verbinden (Google-OAuth))
core/              Domänenlogik: Parser, Skalierung, Theming, Render, Heuristiken
core/services/     DB + Migrationen, Bibliothek, Import, Bilder, Bring, Kalender,
                   Inventar, Drive-Sync, Nutzer
templates/         card.typ – Typst-Layout der Rezeptkarte
fonts/             gebündelte Schrift (Jost, OFL)
scripts/           Wartungsskripte gegen die DB (seed, backfills, Bilder, Icons)
assets/            generierte Aquarell-Symbole (Cache)
schmackofatz/      Home-Assistant-Add-on (config.yaml, Dockerfile, run.sh, DOCS.md)
repository.yaml    macht das Repo zum Add-on-Repository
```
