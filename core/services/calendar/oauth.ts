// Google-Kalender verbinden: eigener OAuth-Ablauf, unabhängig von der Anmeldung.
//
// Früher fielen die Kalender-Tokens beim Google-Login mit ab. Seit die App mit dem
// Home-Assistant-Konto anmeldet, holt sich jede Person die Kalender-Berechtigung
// hier gezielt. Speicherung und Refresh bleiben in tokens.ts bzw. google.ts.
import { saveGoogleToken } from "./tokens.ts";

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";

// openid + email nur, um anzeigen zu können, welches Google-Konto verbunden ist.
const SCOPES = [
  "openid",
  "email",
  "https://www.googleapis.com/auth/calendar.events",
  "https://www.googleapis.com/auth/calendar.readonly",
].join(" ");

export class CalendarConnectError extends Error {}

export const CAL_STATE_COOKIE = "sf_cal_state";

export function googleClient(): { id: string; secret: string } {
  const id = process.env.GOOGLE_CLIENT_ID;
  const secret = process.env.GOOGLE_CLIENT_SECRET;
  if (!id || !secret) throw new CalendarConnectError("GOOGLE_CLIENT_ID/SECRET nicht gesetzt.");
  return { id, secret };
}

function redirectUri(): string {
  const origin = process.env.ORIGIN;
  if (!origin) throw new CalendarConnectError("ORIGIN nicht gesetzt.");
  return `${origin.replace(/\/+$/, "")}/kalender/callback`;
}

export function consentUrl(state: string): string {
  const q = new URLSearchParams({
    client_id: googleClient().id,
    redirect_uri: redirectUri(),
    response_type: "code",
    scope: SCOPES,
    state,
    // offline + consent: Nur so liefert Google zuverlässig ein Refresh-Token.
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
  });
  return `${AUTH_URL}?${q}`;
}

/** Tauscht den Code und speichert die Tokens für den Nutzer. */
export async function connectCalendar(userId: number, code: string): Promise<void> {
  const { id, secret } = googleClient();
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      client_id: id,
      client_secret: secret,
      redirect_uri: redirectUri(),
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new CalendarConnectError(`Google lehnt die Verbindung ab (HTTP ${res.status}).`);
  const t = (await res.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    scope?: string;
    id_token?: string;
  };
  if (!t.scope?.includes("calendar")) {
    throw new CalendarConnectError("Die Kalender-Berechtigung wurde nicht erteilt.");
  }
  saveGoogleToken(userId, {
    refreshToken: t.refresh_token ?? null,
    accessToken: t.access_token ?? null,
    expiresAt: t.expires_in ? new Date(Date.now() + t.expires_in * 1000).toISOString() : null,
    scope: t.scope,
    accountEmail: emailFromIdToken(t.id_token),
  });
}

// Das id_token kommt direkt vom Token-Endpunkt über TLS; für die reine Anzeige
// der Adresse genügt es, die Payload zu lesen, ohne die Signatur zu prüfen.
function emailFromIdToken(idToken?: string): string | null {
  const payload = idToken?.split(".")[1];
  if (!payload) return null;
  try {
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { email?: string };
    return claims.email ?? null;
  } catch {
    return null;
  }
}
