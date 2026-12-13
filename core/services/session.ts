// Serverseitige Sitzungen in der Tabelle `sessions` (seit Migration 001 vorhanden).
//
// Bewusst kein signiertes Cookie mit Nutzerdaten: Eine Zeile in der DB lässt sich
// widerrufen (Abmelden, Sperren, Löschen), ein selbsttragendes Cookie nicht.
import { randomBytes } from "node:crypto";
import { getDb } from "./db.ts";
import { getUserById, type User } from "./users.ts";

export const SESSION_COOKIE = "sf_session";
export const SESSION_DAYS = 30;

/** Legt eine Sitzung an und räumt dabei abgelaufene weg. Liefert die Sitzungs-ID fürs Cookie. */
export function createSession(userId: number): string {
  const db = getDb();
  const now = new Date();
  db.prepare("DELETE FROM sessions WHERE expires_at < ?").run(now.toISOString());
  const id = randomBytes(32).toString("base64url");
  const expires = new Date(now.getTime() + SESSION_DAYS * 86_400_000);
  db.prepare("INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)").run(
    id,
    userId,
    expires.toISOString(),
  );
  return id;
}

/** Nutzer zur Sitzung, oder null, wenn sie unbekannt oder abgelaufen ist. */
export function getSessionUser(sessionId: string): User | null {
  const row = getDb()
    .prepare("SELECT user_id FROM sessions WHERE id = ? AND expires_at >= ?")
    .get(sessionId, new Date().toISOString()) as { user_id: number } | undefined;
  return row ? getUserById(row.user_id) : null;
}

export function deleteSession(sessionId: string): void {
  getDb().prepare("DELETE FROM sessions WHERE id = ?").run(sessionId);
}

export function deleteSessionsOfUser(userId: number): void {
  getDb().prepare("DELETE FROM sessions WHERE user_id = ?").run(userId);
}
