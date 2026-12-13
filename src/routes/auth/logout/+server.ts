import { deleteSession, SESSION_COOKIE } from "$core/services/session.ts";
import { tracedRedirect } from "$lib/traced-redirect.ts";
import type { RequestHandler } from "./$types";

// Nur per POST: Ein GET-Abmelden ließe sich von jeder Seite aus per <img> auslösen.
export const POST: RequestHandler = ({ cookies }) => {
  const id = cookies.get(SESSION_COOKIE);
  if (id) deleteSession(id);
  cookies.delete(SESSION_COOKIE, { path: "/" });
  throw tracedRedirect(303, "/login");
};
