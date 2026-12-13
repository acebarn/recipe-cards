import { HA_STATE_COOKIE, identify } from "$core/services/ha-auth.ts";
import { createSession, SESSION_COOKIE, SESSION_DAYS } from "$core/services/session.ts";
import { upsertHaUser } from "$core/services/users.ts";
import { tracedRedirect } from "$lib/traced-redirect.ts";
import type { RequestHandler } from "./$types";

export const GET: RequestHandler = async ({ url, cookies }) => {
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const expected = cookies.get(HA_STATE_COOKIE);
  cookies.delete(HA_STATE_COOKIE, { path: "/auth/ha" });
  if (!code || !state || state !== expected) throw tracedRedirect(303, "/login?fehler=abgelaufen");

  // Redirects erst nach dem try werfen — im catch würden sie sonst verschluckt.
  let ziel = "/";
  try {
    const ident = await identify(code);
    const user = upsertHaUser({
      haId: ident.id,
      name: ident.name,
      isOwner: ident.isOwner,
      isAdmin: ident.isAdmin,
    });
    if (user.status !== "approved") {
      ziel = "/login?fehler=gesperrt";
    } else {
      cookies.set(SESSION_COOKIE, createSession(user.id), {
        path: "/",
        httpOnly: true,
        sameSite: "lax",
        secure: url.protocol === "https:",
        maxAge: SESSION_DAYS * 86_400,
      });
    }
  } catch (e) {
    console.error("HA-Anmeldung fehlgeschlagen:", (e as Error).message);
    ziel = "/login?fehler=ha";
  }
  throw tracedRedirect(303, ziel);
};
