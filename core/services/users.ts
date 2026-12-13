// Nutzerverwaltung. Wer hereinkommt, entscheidet Home Assistant: Jedes HA-Konto,
// das sich anmeldet, ist freigegeben; die Rolle folgt den HA-Rechten. Die App
// selbst kann nur sperren oder löschen.
import { getDb } from "./db.ts";

export type UserRole = "owner" | "admin" | "member";
export type UserStatus = "invited" | "approved" | "blocked";

/** Owner und Admins haben Admin-Rechte (Userverwaltung, alle Rezepte, Bild-Neugenerierung). */
export const isAdmin = (u?: { role: UserRole } | null): boolean =>
  u?.role === "owner" || u?.role === "admin";

/**
 * Darf der Nutzer dieses Rezept bearbeiten/löschen?
 * Admins dürfen alles; sonst nur eigene Rezepte. Ownerlose Rezepte (createdBy null)
 * sind ausschließlich Admins vorbehalten.
 */
export const canManageRecipe = (
  u: { id: number; role: UserRole } | null | undefined,
  createdBy?: number | null,
): boolean => {
  if (!u) return false;
  if (isAdmin(u)) return true;
  return createdBy != null && createdBy === u.id;
};

export interface User {
  id: number;
  googleSub?: string;
  haUserId?: string;
  email: string;
  name?: string;
  picture?: string;
  role: UserRole;
  status: UserStatus;
  invitedBy?: number;
  createdAt: string;
  lastLoginAt?: string;
}

interface UserRow {
  id: number;
  google_sub: string | null;
  ha_user_id: string | null;
  email: string;
  name: string | null;
  picture: string | null;
  role: string;
  status: string;
  invited_by: number | null;
  created_at: string;
  last_login_at: string | null;
}

function rowToUser(row: UserRow): User {
  return {
    id: row.id,
    googleSub: row.google_sub ?? undefined,
    haUserId: row.ha_user_id ?? undefined,
    email: row.email,
    name: row.name ?? undefined,
    picture: row.picture ?? undefined,
    role: row.role as UserRole,
    status: row.status as UserStatus,
    invitedBy: row.invited_by ?? undefined,
    createdAt: row.created_at,
    lastLoginAt: row.last_login_at ?? undefined,
  };
}

export interface CreateUserInput {
  email: string;
  name?: string;
  picture?: string;
  role?: UserRole;
  status?: UserStatus;
  googleSub?: string;
  invitedBy?: number;
}

export function createUser(input: CreateUserInput): User {
  const db = getDb();
  const info = db
    .prepare(
      `INSERT INTO users (google_sub, email, name, picture, role, status, invited_by, created_at)
       VALUES (@google_sub, @email, @name, @picture, @role, @status, @invited_by, @created_at)`,
    )
    .run({
      google_sub: input.googleSub ?? null,
      email: input.email.toLowerCase(),
      name: input.name ?? null,
      picture: input.picture ?? null,
      role: input.role ?? "member",
      status: input.status ?? "invited",
      invited_by: input.invitedBy ?? null,
      created_at: new Date().toISOString(),
    });
  return getUserById(Number(info.lastInsertRowid))!;
}

export function getUserById(id: number): User | null {
  const row = getDb().prepare("SELECT * FROM users WHERE id = ?").get(id) as UserRow | undefined;
  return row ? rowToUser(row) : null;
}

export function getUserByEmail(email: string): User | null {
  const row = getDb()
    .prepare("SELECT * FROM users WHERE email = ?")
    .get(email.toLowerCase()) as UserRow | undefined;
  return row ? rowToUser(row) : null;
}

/** Stellt den Owner sicher (anlegen, falls nicht vorhanden) – für Seed/Bootstrap. */
export function ensureOwner(email: string, name?: string): User {
  const existing = getUserByEmail(email);
  if (existing) return existing;
  return createUser({ email, name, role: "owner", status: "approved" });
}

export function getUserByHaId(haUserId: string): User | null {
  const row = getDb().prepare("SELECT * FROM users WHERE ha_user_id = ?").get(haUserId) as
    | UserRow
    | undefined;
  return row ? rowToUser(row) : null;
}

export interface HaLogin {
  haId: string;
  name: string;
  isOwner: boolean;
  isAdmin: boolean;
}

/**
 * Verbucht eine Anmeldung über Home Assistant: legt unbekannte HA-Konten an,
 * übernimmt Name und Rolle aus HA und setzt last_login. Gesperrte bleiben gesperrt.
 */
export function upsertHaUser(login: HaLogin): User {
  const db = getDb();
  const role: UserRole = login.isOwner ? "owner" : login.isAdmin ? "admin" : "member";
  let user = getUserByHaId(login.haId);

  // Der Seed legt den Owner per E-Mail an und hängt alle wiederhergestellten
  // Rezepte an ihn. Meldet sich der HA-Owner zum ersten Mal an, übernimmt er
  // diese Zeile, statt daneben ein leeres Konto zu bekommen.
  if (!user && login.isOwner) {
    const seedOwner = db
      .prepare("SELECT id FROM users WHERE role = 'owner' AND ha_user_id IS NULL ORDER BY id LIMIT 1")
      .get() as { id: number } | undefined;
    if (seedOwner) {
      db.prepare("UPDATE users SET ha_user_id = ? WHERE id = ?").run(login.haId, seedOwner.id);
      user = getUserById(seedOwner.id);
    }
  }

  if (!user) {
    user = createUser({
      email: `ha-${login.haId}@ha.local`,
      name: login.name,
      role,
      status: "approved",
    });
    db.prepare("UPDATE users SET ha_user_id = ? WHERE id = ?").run(login.haId, user.id);
  }

  db.prepare(
    `UPDATE users SET
       name = @name,
       role = @role,
       status = CASE WHEN status = 'blocked' THEN 'blocked' ELSE 'approved' END,
       last_login_at = @now
     WHERE id = @id`,
  ).run({ name: login.name, role, now: new Date().toISOString(), id: user.id });
  return getUserById(user.id)!;
}

export function listUsers(): User[] {
  const rows = getDb()
    .prepare("SELECT * FROM users ORDER BY role = 'owner' DESC, created_at")
    .all() as UserRow[];
  return rows.map(rowToUser);
}

export function setUserStatus(id: number, status: UserStatus): void {
  getDb().prepare("UPDATE users SET status = ? WHERE id = ?").run(status, id);
}

/**
 * Löscht einen Nutzer endgültig. Seine Rezepte werden ownerlos (created_by/updated_by
 * = NULL → nur noch von Admins verwaltbar); Sessions/Einlade-Referenzen werden gelöst.
 */
export function deleteUser(id: number): void {
  const db = getDb();
  const tx = db.transaction(() => {
    db.prepare("UPDATE recipes SET created_by = NULL WHERE created_by = ?").run(id);
    db.prepare("UPDATE recipes SET updated_by = NULL WHERE updated_by = ?").run(id);
    db.prepare("UPDATE users SET invited_by = NULL WHERE invited_by = ?").run(id);
    db.prepare("DELETE FROM sessions WHERE user_id = ?").run(id);
    db.prepare("DELETE FROM bring_accounts WHERE user_id = ?").run(id);
    db.prepare("DELETE FROM standard_ingredients WHERE user_id = ?").run(id);
    db.prepare("DELETE FROM google_tokens WHERE user_id = ?").run(id);
    db.prepare("DELETE FROM calendar_settings WHERE user_id = ?").run(id);
    // Haushalt: Mitgliedschaft lösen; wird der Haushalt dadurch leer, samt Inventar weg.
    const h = db.prepare("SELECT household_id FROM users WHERE id = ?").get(id) as
      | { household_id: number | null }
      | undefined;
    db.prepare("DELETE FROM users WHERE id = ?").run(id);
    const householdId = h?.household_id;
    if (householdId) {
      const remaining = db
        .prepare("SELECT COUNT(*) AS n FROM users WHERE household_id = ?")
        .get(householdId) as { n: number };
      if (remaining.n === 0) {
        for (const t of [
          "inventory_items",
          "inventory_templates",
          "inventory_groups",
          "inventory_group_memory",
        ]) {
          db.prepare(`DELETE FROM ${t} WHERE household_id = ?`).run(householdId);
        }
        db.prepare("DELETE FROM households WHERE id = ?").run(householdId);
      }
    }
  });
  tx();
}
