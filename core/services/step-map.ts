// Schritt→Zutat-Zuordnung (M3) im Hintergrund erzeugen und speichern.
import type { Recipe } from "../model.ts";
import { isRetryableError, mapStepIngredients } from "./import-recipe.ts";
import { listRecipes, setStepIngredients, toRecipe } from "./library.ts";

/**
 * Mapping nicht-blockierend erzeugen (fire-and-forget). Ohne API-Key passiert
 * nichts → der Kochmodus nutzt dann weiter die Heuristik.
 */
export function queueStepMapping(recipe: Recipe, slug: string, apiKey?: string): void {
  if (!apiKey) return;
  mapStepIngredients(recipe, { apiKey })
    .then((mapping) => setStepIngredients(slug, mapping))
    .catch((e) => console.error(`Schritt-Zuordnung fehlgeschlagen (${slug}):`, (e as Error).message));
}

// --- Nachziehen fehlender Zuordnungen -------------------------------------------
//
// Nach einer Wiederherstellung fehlt allen Rezepten die Zuordnung, und auch beim
// Import kann sie scheitern (Gemini-Kontingent). Statt eines Skripts, für das man
// in den Container müsste, arbeitet die App die Lücken selbst ab: ein Rezept nach
// dem anderen, mit Pause dazwischen, damit das Free-Tier-Limit nicht reißt.

const START_DELAY_MS = 60_000; // erst nach dem Hochfahren, nicht im Startpfad
const BETWEEN_MS = Number(process.env.MAP_DELAY_MS) || 15_000;
const BUSY_PAUSE_MS = 60 * 60_000; // Kontingent erschöpft oder Dienst überlastet → eine Stunde warten
const RECHECK_MS = 6 * 60 * 60_000; // danach alle sechs Stunden nach neuen Lücken sehen

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

let started = false;
// Rezepte, an denen Gemini aus anderen Gründen scheitert, nicht in jeder Runde
// erneut versuchen — bis zum nächsten Neustart gelten sie als übersprungen.
const gaveUp = new Set<string>();

function pending(): string[] {
  return listRecipes()
    .filter((r) => !r.stepIngredients && r.steps.length && r.ingredients.length && !gaveUp.has(r.slug))
    .map((r) => r.slug);
}

async function runOnce(apiKey: string): Promise<void> {
  const slugs = pending();
  if (!slugs.length) return;
  console.log(`Schritt-Zuordnung: ${slugs.length} Rezepte ohne Zuordnung, arbeite sie nach und nach ab.`);
  let done = 0;
  for (const slug of slugs) {
    // Zwischen den Aufrufen frisch lesen: Das Rezept kann inzwischen gelöscht,
    // bearbeitet oder schon vom Import zugeordnet worden sein.
    const r = listRecipes().find((x) => x.slug === slug);
    if (!r || r.stepIngredients) continue;
    try {
      setStepIngredients(slug, await mapStepIngredients(toRecipe(r), { apiKey }));
      done++;
    } catch (e) {
      const msg = (e as Error).message;
      // Vorübergehend (Tageslimit, Überlastung): Das Rezept bleibt offen und
      // kommt in der nächsten Runde wieder dran.
      if (isRetryableError(e)) {
        console.warn(`Schritt-Zuordnung: Gemini gerade nicht verfügbar, Pause für eine Stunde (${done} erledigt).`);
        await sleep(BUSY_PAUSE_MS);
        continue;
      }
      console.error(`Schritt-Zuordnung fehlgeschlagen (${slug}):`, msg.slice(0, 120));
      gaveUp.add(slug);
    }
    await sleep(BETWEEN_MS);
  }
  console.log(`Schritt-Zuordnung: Runde beendet, ${done} Rezepte zugeordnet.`);
}

/** Startet den Hintergrundlauf einmalig. Ohne GEMINI_API_KEY passiert nichts. */
export function startStepMappingBackfill(): void {
  if (started) return;
  started = true;
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return;
  const loop = async () => {
    await sleep(START_DELAY_MS);
    for (;;) {
      // Das Nachziehen darf die App nie kosten: jeden Fehler schlucken.
      await runOnce(apiKey).catch((e) => console.error("Schritt-Zuordnung:", (e as Error).message));
      await sleep(RECHECK_MS);
    }
  };
  void loop();
}
