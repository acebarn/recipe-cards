import { CAL_STATE_COOKIE, connectCalendar } from "$core/services/calendar/oauth.ts";
import { tracedRedirect } from "$lib/traced-redirect.ts";
import { error } from "@sveltejs/kit";
import type { RequestHandler } from "./$types";

export const GET: RequestHandler = async ({ url, cookies, locals }) => {
  if (!locals.user) throw error(401, "Nicht angemeldet.");
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const expected = cookies.get(CAL_STATE_COOKIE);
  cookies.delete(CAL_STATE_COOKIE, { path: "/kalender" });

  // Abbruch auf der Google-Seite kommt als ?error=access_denied zurück.
  if (url.searchParams.get("error")) throw tracedRedirect(303, "/kalender?fehler=abgebrochen");
  if (!code || !state || state !== expected) throw tracedRedirect(303, "/kalender?fehler=abgelaufen");

  let ziel = "/kalender";
  try {
    await connectCalendar(locals.user.id, code);
  } catch (e) {
    console.error("Kalender-Verbindung fehlgeschlagen:", (e as Error).message);
    ziel = `/kalender?fehler=${encodeURIComponent((e as Error).message)}`;
  }
  throw tracedRedirect(303, ziel);
};
