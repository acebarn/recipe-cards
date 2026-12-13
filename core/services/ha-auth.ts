// Anmeldung mit dem Home-Assistant-Konto.
//
// HA spricht OAuth2 im IndieAuth-Stil: Die client_id ist die URL der App selbst,
// eine Registrierung gibt es nicht. Liegt die redirect_uri auf demselben Host wie
// die client_id, nimmt HA sie ohne weitere Prüfung an.
//
// Die App braucht nur die Identität. Nach `auth/current_user` wird das HA-Token
// sofort widerrufen — SCHMACKOFATZ hält keinen Zugriff auf Home Assistant.

export interface HaIdentity {
  id: string;
  name: string;
  isOwner: boolean;
  isAdmin: boolean;
}

export class HaAuthError extends Error {}

/** Bindet den Rücksprung von HA an den Browser, der die Anmeldung begonnen hat. */
export const HA_STATE_COOKIE = "sf_ha_state";

const TIMEOUT_MS = 10_000;

const trim = (u: string) => u.replace(/\/+$/, "");

function config() {
  const external = process.env.HA_EXTERNAL_URL;
  const origin = process.env.ORIGIN;
  if (!external || !origin) throw new HaAuthError("HA_EXTERNAL_URL und ORIGIN müssen gesetzt sein.");
  // Im Add-on erreicht die App HA über das interne Docker-Netz. Bei der lokalen
  // Entwicklung gibt es das nicht, dann gilt dieselbe Adresse wie im Browser.
  const internal = process.env.HA_INTERNAL_URL || external;
  return {
    external: trim(external),
    internal: trim(internal),
    clientId: `${trim(origin)}/`,
    redirectUri: `${trim(origin)}/auth/ha/callback`,
  };
}

/** Adresse der HA-Anmeldeseite, zu der der Browser geschickt wird. */
export function authorizeUrl(state: string): string {
  const c = config();
  const q = new URLSearchParams({
    response_type: "code",
    client_id: c.clientId,
    redirect_uri: c.redirectUri,
    state,
  });
  return `${c.external}/auth/authorize?${q}`;
}

/** Tauscht den Code gegen Tokens, liest die Identität und widerruft die Tokens wieder. */
export async function identify(code: string): Promise<HaIdentity> {
  const c = config();
  const res = await fetch(`${c.internal}/auth/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "authorization_code", code, client_id: c.clientId }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new HaAuthError(`HA lehnt den Anmeldecode ab (HTTP ${res.status}).`);
  const tok = (await res.json()) as { access_token?: string; refresh_token?: string };
  if (!tok.access_token) throw new HaAuthError("HA hat kein Zugriffstoken geliefert.");

  try {
    return await currentUser(c.internal, tok.access_token);
  } finally {
    if (tok.refresh_token) void revoke(c.internal, tok.refresh_token);
  }
}

/** `auth/current_user` gibt es nur über die WebSocket-API, nicht über REST. */
function currentUser(base: string, accessToken: string): Promise<HaIdentity> {
  const url = `${base.replace(/^http/, "ws")}/api/websocket`;
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const fail = (msg: string) => {
      clearTimeout(timer);
      ws.close();
      reject(new HaAuthError(msg));
    };
    const timer = setTimeout(() => fail("HA antwortet nicht (WebSocket-Timeout)."), TIMEOUT_MS);

    ws.onerror = () => fail("HA ist per WebSocket nicht erreichbar.");
    ws.onmessage = (ev) => {
      const msg = JSON.parse(String(ev.data)) as {
        type: string;
        success?: boolean;
        result?: { id: string; name: string; is_owner: boolean; is_admin: boolean };
      };
      if (msg.type === "auth_required") {
        ws.send(JSON.stringify({ type: "auth", access_token: accessToken }));
      } else if (msg.type === "auth_invalid") {
        fail("HA hat das Zugriffstoken nicht angenommen.");
      } else if (msg.type === "auth_ok") {
        ws.send(JSON.stringify({ id: 1, type: "auth/current_user" }));
      } else if (msg.type === "result") {
        clearTimeout(timer);
        ws.close();
        if (!msg.success || !msg.result) return reject(new HaAuthError("HA liefert keinen Nutzer."));
        const r = msg.result;
        resolve({ id: r.id, name: r.name, isOwner: r.is_owner, isAdmin: r.is_admin });
      }
    };
  });
}

/** Widerruf ist Aufräumen, kein Muss — ein Fehler darf die Anmeldung nicht kippen. */
async function revoke(base: string, refreshToken: string): Promise<void> {
  try {
    await fetch(`${base}/auth/revoke`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token: refreshToken }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (e) {
    console.warn("HA-Token ließ sich nicht widerrufen:", (e as Error).message);
  }
}
