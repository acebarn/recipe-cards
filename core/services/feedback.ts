// Rückmeldungen aus der App: Fehler, Wünsche, Lob.
//
// Rückmeldungen landen nur in der DB und werden unter /admin/rueckmeldungen
// gelesen. Eine Push-Benachrichtigung gibt es bewusst nicht mehr.
import { getDb } from "./db.ts";

export type FeedbackCategory = "bug" | "wunsch" | "lob";

export const CATEGORIES: { key: FeedbackCategory; icon: string; label: string; hint: string }[] = [
  { key: "bug", icon: "🐞", label: "Fehler", hint: "Etwas funktioniert nicht wie erwartet" },
  { key: "wunsch", icon: "💡", label: "Wunsch", hint: "Eine Idee oder eine fehlende Funktion" },
  { key: "lob", icon: "💬", label: "Rückmeldung", hint: "Lob, Kritik oder eine Frage" },
];

export const isCategory = (v: string): v is FeedbackCategory =>
  CATEGORIES.some((c) => c.key === v);

export interface FeedbackEntry {
  id: number;
  category: FeedbackCategory;
  message: string;
  page: string | null;
  status: "neu" | "erledigt";
  createdAt: string;
  author: string | null;
}

/** Rückmeldung speichern. */
export function submitFeedback(input: {
  userId?: number | null;
  category: FeedbackCategory;
  message: string;
  page?: string | null;
}): number {
  const db = getDb();
  const info = db
    .prepare(
      "INSERT INTO feedback (user_id, category, message, page, created_at) VALUES (?, ?, ?, ?, ?)",
    )
    .run(
      input.userId ?? null,
      input.category,
      input.message,
      input.page ?? null,
      new Date().toISOString(),
    );
  return Number(info.lastInsertRowid);
}

/** Rückmeldungen für die Admin-Ansicht, neueste zuerst. */
export function listFeedback(limit = 50): FeedbackEntry[] {
  return getDb()
    .prepare(
      `SELECT f.id, f.category, f.message, f.page, f.status, f.created_at AS createdAt,
              COALESCE(u.name, u.email) AS author
         FROM feedback f
         LEFT JOIN users u ON u.id = f.user_id
        ORDER BY f.status = 'erledigt', f.id DESC
        LIMIT ?`,
    )
    .all(limit) as FeedbackEntry[];
}

export function countOpenFeedback(): number {
  return (
    getDb().prepare("SELECT COUNT(*) c FROM feedback WHERE status = 'neu'").get() as { c: number }
  ).c;
}

export function setFeedbackStatus(id: number, status: "neu" | "erledigt"): void {
  getDb().prepare("UPDATE feedback SET status = ? WHERE id = ?").run(status, id);
}
