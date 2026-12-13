import { randomBytes } from "node:crypto";
import { CAL_STATE_COOKIE, consentUrl } from "$core/services/calendar/oauth.ts";
import { tracedRedirect } from "$lib/traced-redirect.ts";
import { error } from "@sveltejs/kit";
import type { RequestHandler } from "./$types";

export const GET: RequestHandler = ({ cookies, url, locals }) => {
  if (!locals.user) throw error(401, "Nicht angemeldet.");
  const state = randomBytes(24).toString("base64url");
  cookies.set(CAL_STATE_COOKIE, state, {
    path: "/kalender",
    httpOnly: true,
    sameSite: "lax",
    secure: url.protocol === "https:",
    maxAge: 600,
  });
  throw tracedRedirect(303, consentUrl(state));
};
