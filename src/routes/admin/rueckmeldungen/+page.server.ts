import { listFeedback, setFeedbackStatus } from "$core/services/feedback.ts";
import { error, fail } from "@sveltejs/kit";
import type { Actions, PageServerLoad } from "./$types";

// Der Auth-Hook lässt /admin/* nur für Admins durch — hier reicht die
// Anmeldeprüfung als Absicherung gegen direkte Aufrufe ohne Nutzer.
export const load: PageServerLoad = ({ locals }) => {
  if (!locals.user) throw error(401, "Nicht angemeldet.");
  return { feedback: listFeedback() };
};

export const actions: Actions = {
  erledigt: async ({ request, locals }) => {
    if (!locals.user) throw error(401, "Nicht angemeldet.");
    const data = await request.formData();
    const id = Number(data.get("id"));
    const zurueck = String(data.get("zurueck") ?? "") === "1";
    if (!Number.isInteger(id)) return fail(400, { error: "Ungültiger Eintrag." });
    setFeedbackStatus(id, zurueck ? "neu" : "erledigt");
    return { ok: true };
  },
};
