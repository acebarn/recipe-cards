#!/usr/bin/env node
// Seed: Rezepte aus einem Ordner mit Markdown-Dateien (Aufbau wie der frühere
// Drive-Spiegel: md/<kategorie>/<slug>.md, Bilder in <projectRoot>/assets)
// idempotent in die SQLite-Bibliothek laden. Notfallweg, falls weder die DB noch
// ein HA-Backup da ist; im Add-on läuft er automatisch über /config/restore.
import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { prettyCategory } from "../core/category.ts";
import { loadDotEnv } from "../core/env.ts";
import { getProjectRoot } from "../core/paths.ts";
import { parseRecipe } from "../core/parse.ts";
import { slugify } from "../core/render.ts";
import { findRecipeFiles } from "../core/scan.ts";

const PROJECT_ROOT = getProjectRoot(resolve(dirname(fileURLToPath(import.meta.url)), ".."));
const DEFAULT_OWNER = "alessio.bisgen@gmail.com";
const IMG_EXT = ["jpg", "jpeg", "png", "webp"];
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function printHelp(): void {
  console.log(`seed — Rezepte aus einem Markdown-Ordner in die SQLite-Bibliothek laden

Verwendung:
  node scripts/seed.ts --from-local <dir> [optionen]

Optionen:
  --from-local <dir>   Ordner mit <kategorie>/<slug>.md (Pflicht)
  --created-times <f>  Ausgabe von \`rclone lsjson -M -R --files-only <remote>:Rezepte/md\`:
                       übernimmt Anlage- (btime) und Änderungszeit aus Drive
  --owner <email>      Owner-E-Mail als created_by (Standard: ${DEFAULT_OWNER})
  --db <pfad>          DB-Pfad (sonst $RECIPE_DB_PATH bzw. <projectRoot>/data/library.db)
  -h, --help           diese Hilfe

Der Slug kommt aus dem Dateinamen — das ist der ursprüngliche Slug, unter dem
auch das Bild liegt. Nur wenn der Name kein gültiger Slug ist, wird er aus dem
Titel gebildet.

Idempotent: erneute Läufe aktualisieren bestehende Rezepte (Schlüssel = slug).`);
}

/** Erstes Pfadsegment unterhalb der Wurzel = Kategorie-Ordner (z.B. "3 backen"). */
function categoryDirOf(recipesRoot: string, file: string): string | undefined {
  const rel = relative(recipesRoot, file);
  const parts = rel.split(sep);
  return parts.length > 1 ? parts[0] : undefined;
}


async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      "from-local": { type: "string" },
      owner: { type: "string" },
      "created-times": { type: "string" },
      db: { type: "string" },
      help: { type: "boolean", short: "h" },
    },
  });

  if (values.help) {
    printHelp();
    return;
  }

  loadDotEnv(PROJECT_ROOT);
  // DB-Pfad VOR dem ersten getDb()-Aufruf festlegen (db.ts liest die ENV lazy).
  if (values.db) process.env.RECIPE_DB_PATH = resolve(values.db);

  const assetsDir = join(PROJECT_ROOT, "assets");
  if (!values["from-local"]) {
    printHelp();
    process.exitCode = 1;
    return;
  }
  const recipesRoot = resolve(values["from-local"]);

  // Erst nach gesetztem RECIPE_DB_PATH importieren/aufrufen.
  const lib = await import("../core/services/library.ts");
  const { ensureOwner } = await import("../core/services/users.ts");
  const owner = ensureOwner(values.owner ?? DEFAULT_OWNER);

  // Dateiname → Zeiten aus Drive (rclone lsjson -M). btime ist die Anlage beim
  // ersten Upload, also kurz nach dem Import in die App.
  const times = new Map<string, { created: string; modified?: string }>();
  if (values["created-times"]) {
    const entries = JSON.parse(readFileSync(resolve(values["created-times"]), "utf8")) as {
      Name: string;
      ModTime?: string;
      Metadata?: { btime?: string };
    }[];
    for (const e of entries) {
      const created = e.Metadata?.btime ?? e.ModTime;
      if (created) times.set(e.Name, { created, modified: e.ModTime });
    }
  }
  let withTimes = 0;

  const files = findRecipeFiles(recipesRoot);
  const seen = new Map<string, number>();
  let seeded = 0;
  let withImage = 0;
  let skipped = 0;
  let failed = 0;

  for (const file of files) {
    const categoryDir = categoryDirOf(recipesRoot, file);
    // Scratch-/Entwurfsordner nicht in die Bibliothek übernehmen.
    if (categoryDir === "_import") {
      skipped++;
      continue;
    }

    let recipe;
    try {
      recipe = parseRecipe(file);
    } catch (err) {
      console.error(`✗ ${relative(recipesRoot, file)}: ${(err as Error).message}`);
      failed++;
      continue;
    }

    // Kategorie normalisieren: Frontmatter bevorzugt, sonst aus dem Ordnernamen.
    const category = recipe.meta.category || prettyCategory(categoryDir) || undefined;
    recipe.meta.category = category;

    // Slug aus dem Dateinamen: Wurde ein Rezept umbenannt, trägt die Datei
    // weiterhin den ursprünglichen Slug — und unter dem liegt auch das Bild.
    // Innerhalb des Laufs eindeutig (deterministisch über sortierte Reihenfolge).
    const fileSlug = basename(file, ".md");
    const base = SLUG_RE.test(fileSlug) ? fileSlug : slugify(recipe);
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    const slug = n === 1 ? base : `${base}-${n}`;

    const markdownBody = readFileSync(file, "utf8");
    lib.upsertRecipeBySlug({ recipe, markdownBody, slug, categoryDir, createdBy: owner.id });
    seeded++;

    const t = times.get(basename(file));
    if (t) {
      lib.restoreTimestamps(slug, t.created, t.modified);
      withTimes++;
    }

    // Vorhandenes Aquarell-Bild per Slug zuordnen.
    const imgExt = IMG_EXT.find((e) => existsSync(join(assetsDir, `${slug}.${e}`)));
    if (imgExt) {
      lib.setRecipeImage(slug, `${slug}.${imgExt}`, { source: "imported", mime: `image/${imgExt === "jpg" ? "jpeg" : imgExt}` });
      withImage++;
    }
  }

  console.error(
    `\nFertig: ${seeded} Rezepte geseedet (${withImage} mit Bild, ${withTimes} mit Drive-Zeiten), ` +
      `${skipped} übersprungen, ${failed} fehlgeschlagen.`,
  );
  console.error(`Bibliothek enthält jetzt ${lib.listRecipes().length} Rezepte.`);
  if (failed > 0) process.exitCode = 1;
}

main();
