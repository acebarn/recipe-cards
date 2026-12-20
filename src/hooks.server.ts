import { startImportWorker } from "$core/services/import-queue.ts";
import { startEventRetention } from "$core/services/events.ts";
import { startStepMappingBackfill } from "$core/services/step-map.ts";
import { getSessionUser, SESSION_COOKIE } from "$core/services/session.ts";
import { getUserByEmail, isAdmin } from "$core/services/users.ts";
import { type Handle } from "@sveltejs/kit";
import { tracedRedirect } from "$lib/traced-redirect.ts";

/**
 * Node beendet den Prozess bei unbehandelten Promise-Rejections. In Produktion
 * hat das den Server seit Mitte August mehrfach umgebracht: irgendwo landet ein
 * SvelteKit-Redirect in einem Promise, das niemand abwartet (Rejection-Grund
 * "#<Redirect>"). Ein Familien-Rezeptbuch soll daran nicht sterben – deshalb
 * protokollieren statt abstürzen, inklusive Redirect-Ziel, damit die Quelle beim
 * nächsten Auftreten eingegrenzt werden kann.
 */
function describeRejection(reason: unknown): string {
  if (reason && typeof reason === "object") {
    const r = reason as { status?: number; location?: string; stack?: string; message?: string };
    if (typeof r.status === "number" && typeof r.location === "string") {
      const ursprung = (reason as { __ursprung?: string }).__ursprung;
      return `Redirect(${r.status} → ${r.location})` +
        (ursprung ? `\n  erzeugt hier:\n${ursprung}` : "\n  ohne Ursprungsmarkierung → aus SvelteKit selbst, nicht aus unserem Code");
    }
    if (r.stack) return r.stack;
    if (r.message) return `${reason.constructor?.name ?? "Error"}: ${r.message}`;
  }
  return String(reason);
}

process.on("unhandledRejection", (reason) => {
  console.error(
    `[${new Date().toISOString()}] Unbehandelte Promise-Rejection (Server läuft weiter):`,
    describeRejection(reason),
  );
});

// Import-Retry-Worker: nimmt bei Überlastung eingereihte Importe wieder auf.
startImportWorker();
// Nutzungs-Events nach der Aufbewahrungsfrist wegräumen (täglich).
startEventRetention();
// Fehlende Schritt→Zutat-Zuordnungen langsam nachziehen (z. B. nach einer Wiederherstellung).
startStepMappingBackfill();

// Ohne Anmeldung erreichbar: die Login-Seite und der Anmeldeablauf unter /auth/
// (Weiterleitung zu Home Assistant, Rücksprung, Abmelden).
const PUBLIC_PATHS = new Set(["/login"]);

export const handle: Handle = async ({ event, resolve }) => {
  const path = event.url.pathname;
  if (path.startsWith("/auth/")) return resolve(event);

  // Dev-Bypass (nur lokal): RECIPE_DEV_USER=<email> umgeht die Anmeldung.
  const devEmail = process.env.RECIPE_DEV_USER;
  const sessionId = event.cookies.get(SESSION_COOKIE);
  let user = devEmail ? getUserByEmail(devEmail) : sessionId ? getSessionUser(sessionId) : null;
  // Gesperrte Konten verlieren den Zugang sofort, nicht erst nach Ablauf der Sitzung.
  if (user && user.status !== "approved") user = null;
  event.locals.user = user;

  if (!user) {
    if (!PUBLIC_PATHS.has(path)) throw tracedRedirect(303, "/login");
  } else {
    if (path === "/login") throw tracedRedirect(303, "/");
    if (path.startsWith("/admin") && !isAdmin(user)) throw tracedRedirect(303, "/");
  }

  return resolve(event);
};
