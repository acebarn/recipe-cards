import { deleteSessionsOfUser } from "$core/services/session.ts";
import { deleteUser, getUserById, listUsers, setUserStatus } from "$core/services/users.ts";
import { fail } from "@sveltejs/kit";
import type { Actions, PageServerLoad } from "./$types";

// Wer hereinkommt und welche Rolle er hat, bestimmt Home Assistant. Hier bleibt
// nur, einzelne Konten zu sperren oder ganz zu entfernen.
export const load: PageServerLoad = ({ locals }) => {
  return {
    users: listUsers().map((u) => ({
      id: u.id,
      name: u.name ?? u.email,
      role: u.role,
      status: u.status,
      linked: !!u.haUserId,
      lastLoginAt: u.lastLoginAt ?? null,
    })),
    me: locals.user?.id,
  };
};

function target(id: number, me: number | undefined) {
  const u = id ? getUserById(id) : null;
  if (!u) return { error: fail(404, { error: "Nutzer nicht gefunden." }) };
  if (u.role === "owner") return { error: fail(400, { error: "Der Owner lässt sich hier nicht ändern." }) };
  if (id === me) return { error: fail(400, { error: "Das geht nicht mit dem eigenen Konto." }) };
  return { user: u };
}

export const actions: Actions = {
  block: async ({ request, locals }) => {
    const t = target(Number((await request.formData()).get("id")), locals.user?.id);
    if (t.error) return t.error;
    setUserStatus(t.user.id, "blocked");
    deleteSessionsOfUser(t.user.id);
    return { ok: `${t.user.name ?? t.user.email} gesperrt.` };
  },
  unblock: async ({ request, locals }) => {
    const t = target(Number((await request.formData()).get("id")), locals.user?.id);
    if (t.error) return t.error;
    setUserStatus(t.user.id, "approved");
    return { ok: `${t.user.name ?? t.user.email} entsperrt.` };
  },
  remove: async ({ request, locals }) => {
    const t = target(Number((await request.formData()).get("id")), locals.user?.id);
    if (t.error) return t.error;
    deleteUser(t.user.id);
    return { ok: `${t.user.name ?? t.user.email} gelöscht.` };
  },
};
