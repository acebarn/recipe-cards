import { randomBytes } from "node:crypto";
import { authorizeUrl, HA_STATE_COOKIE } from "$core/services/ha-auth.ts";
import { tracedRedirect } from "$lib/traced-redirect.ts";
import type { RequestHandler } from "./$types";

// Der state bindet den Rücksprung an diesen Browser; ohne ihn könnte jemand
// fremde Anmeldecodes unterschieben (Login-CSRF).
export const GET: RequestHandler = ({ cookies, url }) => {
  const state = randomBytes(24).toString("base64url");
  cookies.set(HA_STATE_COOKIE, state, {
    path: "/auth/ha",
    httpOnly: true,
    sameSite: "lax",
    secure: url.protocol === "https:",
    maxAge: 600,
  });
  throw tracedRedirect(303, authorizeUrl(state));
};
