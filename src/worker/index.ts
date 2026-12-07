import { Hono } from "hono";
import { z } from "zod";
import { createDraw, type AssignmentPair } from "./draw";

interface Env {
  DB: D1Database;
  ASSETS: { fetch(request: Request): Promise<Response> };
  ADMIN_USERNAME: string;
  ADMIN_PASSWORD: string;
  AUTH_PEPPER: string;
}

type SessionRow = { id: string; participant_id?: string };
type Variables = { participant: SessionRow | null; admin: SessionRow | null };
const app = new Hono<{ Bindings: Env; Variables: Variables }>();
const PARTICIPANT_COOKIE = "jb_session";
const ADMIN_COOKIE = "jb_admin";
const CSRF_COOKIE = "jb_csrf";
const SESSION_MS = 7 * 24 * 60 * 60 * 1000;
// Cloudflare Workers rejects PBKDF2 iteration counts above 100,000.
const PASSWORD_ITERATIONS = 100_000;
const encoder = new TextEncoder();

function jsonError(message: string, status: 400 | 401 | 403 | 404 | 409 | 429 | 500) {
  return Response.json({ error: message }, { status });
}

function cookieValue(request: Request, name: string): string | null {
  const header = request.headers.get("Cookie") ?? "";
  for (const part of header.split(";")) {
    const [key, ...value] = part.trim().split("=");
    if (key === name) return value.join("=") || null;
  }
  return null;
}

function cookie(name: string, value: string, request: Request, maxAge: number, httpOnly = true, sameSite: "Lax" | "Strict" = "Lax"): string {
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return `${name}=${value}; Path=/; SameSite=${sameSite}; Max-Age=${maxAge}${httpOnly ? "; HttpOnly" : ""}${secure}`;
}

function randomToken(bytes = 32): string {
  const data = crypto.getRandomValues(new Uint8Array(bytes));
  return btoa(String.fromCharCode(...data)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

async function digest(value: string): Promise<string> {
  const result = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return [...new Uint8Array(result)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function toBase64(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes));
}

function fromBase64(value: string): Uint8Array {
  return Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
}

async function passwordHash(password: string, salt: Uint8Array, pepper: string): Promise<string> {
  const pepperKey = await crypto.subtle.importKey("raw", encoder.encode(pepper), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const pepperedPassword = await crypto.subtle.sign("HMAC", pepperKey, encoder.encode(password));
  const key = await crypto.subtle.importKey("raw", pepperedPassword, "PBKDF2", false, ["deriveBits"]);
  const derived = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: PASSWORD_ITERATIONS }, key, 256);
  return toBase64(new Uint8Array(derived));
}

function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
  let diff = a.length ^ b.length;
  const length = Math.max(a.length, b.length);
  for (let i = 0; i < length; i += 1) diff |= (a[i % a.length] ?? 0) ^ (b[i % b.length] ?? 0);
  return diff === 0;
}

async function sameSecret(a: string, b: string): Promise<boolean> {
  const [left, right] = await Promise.all([digest(a), digest(b)]);
  return equalBytes(encoder.encode(left), encoder.encode(right));
}

function normalizeName(first: string, last: string): { first: string; last: string; normalized: string } {
  const normalizePart = (value: string) => value.normalize("NFKC").trim().replace(/\s+/gu, " ");
  const firstName = normalizePart(first);
  const lastName = normalizePart(last);
  return { first: firstName, last: lastName, normalized: `${firstName} ${lastName}`.toLocaleLowerCase("en-US") };
}

function validName(value: string): boolean {
  // Reject terminal and other ASCII control characters in submitted names.
  // eslint-disable-next-line no-control-regex
  return value.length >= 1 && value.length <= 60 && !/[\u0000-\u001f\u007f]/u.test(value);
}

async function recordAttempt(db: D1Database, request: Request, identity: string): Promise<boolean> {
  const now = Date.now();
  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown";
  const subject = await digest(`${ip}\u0000${identity}`);
  await db.prepare("INSERT INTO auth_attempts (subject_hash, created_at) VALUES (?, ?)").bind(subject, now).run();
  const result = await db.prepare("SELECT COUNT(*) AS count FROM auth_attempts WHERE subject_hash = ? AND created_at > ?")
    .bind(subject, now - 15 * 60 * 1000).first<{ count: number }>();
  await db.prepare("DELETE FROM auth_attempts WHERE created_at < ?").bind(now - 24 * 60 * 60 * 1000).run();
  return (result?.count ?? 0) > 10;
}

async function issueSession(db: D1Database, participantId: string | null, request: Request) {
  const token = randomToken();
  const now = Date.now();
  const tokenHash = await digest(token);
  const id = randomToken(16);
  if (participantId) {
    await db.prepare("INSERT INTO participant_sessions (id, participant_id, session_token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)")
      .bind(id, participantId, tokenHash, now + SESSION_MS, now).run();
  } else {
    await db.prepare("INSERT INTO admin_sessions (id, session_token_hash, expires_at, created_at) VALUES (?, ?, ?, ?)")
      .bind(id, tokenHash, now + SESSION_MS, now).run();
  }
  return { token, setCookie: cookie(participantId ? PARTICIPANT_COOKIE : ADMIN_COOKIE, token, request, SESSION_MS / 1000) };
}

async function lookupSession(db: D1Database, token: string | null, admin = false): Promise<SessionRow | null> {
  if (!token || token.length > 128) return null;
  const hash = await digest(token);
  if (admin) {
    return db.prepare("SELECT id FROM admin_sessions WHERE session_token_hash = ? AND expires_at > ?")
      .bind(hash, Date.now()).first<SessionRow>();
  }
  return db.prepare("SELECT id, participant_id FROM participant_sessions WHERE session_token_hash = ? AND expires_at > ?")
    .bind(hash, Date.now()).first<SessionRow>();
}

app.use("*", async (c, next) => {
  c.header("X-Content-Type-Options", "nosniff");
  c.header("X-Frame-Options", "DENY");
  c.header("Referrer-Policy", "strict-origin-when-cross-origin");
  c.header("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  c.header("Content-Security-Policy", "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; base-uri 'self'; frame-ancestors 'none'");
  c.set("participant", await lookupSession(c.env.DB, cookieValue(c.req.raw, PARTICIPANT_COOKIE)));
  c.set("admin", await lookupSession(c.env.DB, cookieValue(c.req.raw, ADMIN_COOKIE), true));
  await next();
});

app.get("/api/health", (c) => c.json({ ok: true }));
app.get("/api/auth/csrf", (c) => {
  const token = randomToken();
  c.header("Set-Cookie", cookie(CSRF_COOKIE, token, c.req.raw, 60 * 60, false, "Strict"));
  return c.json({ csrfToken: token });
});

app.use("/api/*", async (c, next) => {
  if (["POST", "PUT", "PATCH", "DELETE"].includes(c.req.method)) {
    const cookieToken = cookieValue(c.req.raw, CSRF_COOKIE);
    const headerToken = c.req.header("X-CSRF-Token") ?? "";
    if (!cookieToken || !(await sameSecret(cookieToken, headerToken))) return jsonError("Please refresh the page and try again.", 403);
  }
  await next();
});

const credentialsSchema = z.object({ firstName: z.string().min(1).max(80), lastName: z.string().min(1).max(80), password: z.string().min(8).max(128) });
const loginSchema = z.object({ firstName: z.string().min(1).max(80), lastName: z.string().min(1).max(80), password: z.string().min(1).max(128) });
const adminSchema = z.object({ username: z.string().min(1).max(120), password: z.string().min(1).max(256) });
const participantPasswordSchema = z.object({ password: z.string().min(8).max(128) });
const wishlistSchema = z.object({ wishlist: z.string().max(1200) });

app.post("/api/auth/register", async (c) => {
  if (!c.env.AUTH_PEPPER) return jsonError("Account sign-in is not configured.", 500);
  let body: z.infer<typeof credentialsSchema>;
  try { body = credentialsSchema.parse(await c.req.json()); } catch { return jsonError("Enter your name and a password between 8 and 128 characters.", 400); }
  const name = normalizeName(body.firstName, body.lastName);
  if (!validName(name.first) || !validName(name.last)) return jsonError("Please enter a valid first and last name.", 400);
  const event = await c.env.DB.prepare("SELECT registration_open, draw_completed FROM event_settings WHERE id = 1").first<{ registration_open: number; draw_completed: number }>();
  if (!event?.registration_open || event.draw_completed) return jsonError("Registration is closed.", 403);
  if (await recordAttempt(c.env.DB, c.req.raw, name.normalized)) return jsonError("Too many attempts. Please wait 15 minutes and try again.", 429);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await passwordHash(body.password, salt, c.env.AUTH_PEPPER);
  const participantId = randomToken(16);
  try {
    const inserted = await c.env.DB.prepare("INSERT INTO participants (id, first_name, last_name, normalized_name, password_hash, password_salt, created_at) SELECT ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM event_settings WHERE id = 1 AND registration_open = 1 AND draw_completed = 0 AND draw_claim IS NULL)")
      .bind(participantId, name.first, name.last, name.normalized, hash, toBase64(salt), Date.now()).run();
    if (inserted.meta.changes !== 1) return jsonError("Registration is closed.", 403);
  } catch (error) {
    if (error instanceof Error && /unique/i.test(error.message)) return jsonError("That name is already registered. Please log in instead.", 409);
    throw error;
  }
  const session = await issueSession(c.env.DB, participantId, c.req.raw);
  c.header("Set-Cookie", session.setCookie);
  return c.json({ participant: { id: participantId, firstName: name.first, lastName: name.last } }, 201);
});

app.post("/api/auth/login", async (c) => {
  if (!c.env.AUTH_PEPPER) return jsonError("Account sign-in is not configured.", 500);
  let body: z.infer<typeof loginSchema>;
  try { body = loginSchema.parse(await c.req.json()); } catch { return jsonError("Enter your name and password.", 400); }
  const name = normalizeName(body.firstName, body.lastName);
  if (!validName(name.first) || !validName(name.last)) return jsonError("Invalid name or password.", 401);
  if (await recordAttempt(c.env.DB, c.req.raw, name.normalized)) return jsonError("Too many attempts. Please wait 15 minutes and try again.", 429);
  const user = await c.env.DB.prepare("SELECT id, first_name, last_name, password_hash, password_salt FROM participants WHERE normalized_name = ?")
    .bind(name.normalized).first<{ id: string; first_name: string; last_name: string; password_hash: string; password_salt: string }>();
  const salt = user ? fromBase64(user.password_salt) : new Uint8Array(16);
  const actualHash = await passwordHash(body.password, salt, c.env.AUTH_PEPPER);
  if (!user || !(await sameSecret(actualHash, user.password_hash))) return jsonError("Invalid name or password.", 401);
  const session = await issueSession(c.env.DB, user.id, c.req.raw);
  c.header("Set-Cookie", session.setCookie);
  return c.json({ participant: { id: user.id, firstName: user.first_name, lastName: user.last_name } });
});

app.post("/api/auth/logout", async (c) => {
  const token = cookieValue(c.req.raw, PARTICIPANT_COOKIE);
  if (token) await c.env.DB.prepare("DELETE FROM participant_sessions WHERE session_token_hash = ?").bind(await digest(token)).run();
  c.header("Set-Cookie", cookie(PARTICIPANT_COOKIE, "", c.req.raw, 0));
  return c.json({ ok: true });
});

app.get("/api/auth/me", (c) => {
  const user = c.get("participant");
  return user ? c.json({ authenticated: true, participantId: user.participant_id }) : c.json({ authenticated: false });
});

app.get("/api/event/status", async (c) => {
  const settings = await c.env.DB.prepare("SELECT registration_open, draw_completed FROM event_settings WHERE id = 1")
    .first<{ registration_open: number; draw_completed: number }>();
  const count = await c.env.DB.prepare("SELECT COUNT(*) AS count FROM participants").first<{ count: number }>();
  const user = c.get("participant");
  const revealed = user ? await c.env.DB.prepare("SELECT revealed_at FROM assignments WHERE giver_id = ?")
    .bind(user.participant_id).first<{ revealed_at: number | null }>() : null;
  return c.json({ registrationOpen: Boolean(settings?.registration_open), drawCompleted: Boolean(settings?.draw_completed), participantCount: count?.count ?? 0, authenticated: Boolean(user), revealed: Boolean(revealed?.revealed_at) });
});

app.get("/api/participants/public", async (c) => {
  const rows = await c.env.DB.prepare("SELECT first_name FROM participants ORDER BY created_at ASC").all<{ first_name: string }>();
  return c.json({ participants: rows.results.map((row) => row.first_name) });
});

app.get("/api/assignments/me", async (c) => {
  const user = c.get("participant");
  if (!user?.participant_id) return jsonError("Please log in to continue.", 401);
  const row = await c.env.DB.prepare("SELECT a.revealed_at, p.first_name, p.last_name, p.wishlist FROM assignments a JOIN participants p ON p.id = a.receiver_id WHERE a.giver_id = ?")
    .bind(user.participant_id).first<{ revealed_at: number | null; first_name: string; last_name: string; wishlist: string | null }>();
  if (!row) return c.json({ assigned: false });
  if (!row.revealed_at) return c.json({ assigned: true, revealed: false });
  return c.json({ assigned: true, revealed: true, receiver: { firstName: row.first_name, lastName: row.last_name, wishlist: row.wishlist } });
});

app.get("/api/wishlist/me", async (c) => {
  const user = c.get("participant");
  if (!user?.participant_id) return jsonError("Please log in to continue.", 401);
  const row = await c.env.DB.prepare("SELECT wishlist FROM participants WHERE id = ?").bind(user.participant_id).first<{ wishlist: string | null }>();
  return c.json({ wishlist: row?.wishlist ?? "" });
});

app.put("/api/wishlist/me", async (c) => {
  const user = c.get("participant");
  if (!user?.participant_id) return jsonError("Please log in to continue.", 401);
  let body: z.infer<typeof wishlistSchema>;
  try { body = wishlistSchema.parse(await c.req.json()); } catch { return jsonError("Your wishlist must be 1,200 characters or fewer.", 400); }
  const wishlist = body.wishlist.trim() || null;
  await c.env.DB.prepare("UPDATE participants SET wishlist = ? WHERE id = ?").bind(wishlist, user.participant_id).run();
  return c.json({ wishlist: wishlist ?? "" });
});

app.post("/api/assignments/reveal", async (c) => {
  const user = c.get("participant");
  if (!user?.participant_id) return jsonError("Please log in to continue.", 401);
  const now = Date.now();
  await c.env.DB.prepare("UPDATE assignments SET revealed_at = COALESCE(revealed_at, ?) WHERE giver_id = ?").bind(now, user.participant_id).run();
  const row = await c.env.DB.prepare("SELECT p.first_name, p.last_name, p.wishlist FROM assignments a JOIN participants p ON p.id = a.receiver_id WHERE a.giver_id = ?")
    .bind(user.participant_id).first<{ first_name: string; last_name: string; wishlist: string | null }>();
  if (!row) return jsonError("The draw has not been completed yet.", 409);
  return c.json({ receiver: { firstName: row.first_name, lastName: row.last_name, wishlist: row.wishlist } });
});

app.post("/api/admin/login", async (c) => {
  let body: z.infer<typeof adminSchema>;
  try { body = adminSchema.parse(await c.req.json()); } catch { return jsonError("Enter your administrator credentials.", 400); }
  if (!c.env.ADMIN_USERNAME || !c.env.ADMIN_PASSWORD) return jsonError("Administrator credentials have not been configured.", 500);
  const identity = body.username.normalize("NFKC").trim().toLowerCase();
  if (await recordAttempt(c.env.DB, c.req.raw, `admin:${identity}`)) return jsonError("Too many attempts. Please wait 15 minutes and try again.", 429);
  const valid = await sameSecret(identity, c.env.ADMIN_USERNAME.normalize("NFKC").trim().toLowerCase()) && await sameSecret(body.password, c.env.ADMIN_PASSWORD);
  if (!valid) return jsonError("Invalid administrator credentials.", 401);
  const session = await issueSession(c.env.DB, null, c.req.raw);
  c.header("Set-Cookie", session.setCookie);
  return c.json({ authenticated: true });
});

app.post("/api/admin/logout", async (c) => {
  const token = cookieValue(c.req.raw, ADMIN_COOKIE);
  if (token) await c.env.DB.prepare("DELETE FROM admin_sessions WHERE session_token_hash = ?").bind(await digest(token)).run();
  c.header("Set-Cookie", cookie(ADMIN_COOKIE, "", c.req.raw, 0));
  return c.json({ ok: true });
});

app.use("/api/admin/*", async (c, next) => {
  if (!c.get("admin")) return jsonError("Administrator login required.", 401);
  await next();
});

app.get("/api/admin/dashboard", async (c) => {
  const [event, participants, count] = await Promise.all([
    c.env.DB.prepare("SELECT registration_open, draw_completed, draw_completed_at FROM event_settings WHERE id = 1").first<{ registration_open: number; draw_completed: number; draw_completed_at: number | null }>(),
    c.env.DB.prepare("SELECT id, first_name, last_name, created_at FROM participants ORDER BY created_at ASC").all<{ id: string; first_name: string; last_name: string; created_at: number }>(),
    c.env.DB.prepare("SELECT COUNT(*) AS count FROM participants").first<{ count: number }>(),
  ]);
  return c.json({ registrationOpen: Boolean(event?.registration_open), drawCompleted: Boolean(event?.draw_completed), drawCompletedAt: event?.draw_completed_at ?? null, participantCount: count?.count ?? 0, participants: participants.results.map((p) => ({ id: p.id, firstName: p.first_name, lastName: p.last_name, registeredAt: p.created_at })) });
});

app.delete("/api/admin/participants/:id", async (c) => {
  const participantId = c.req.param("id");
  const participant = await c.env.DB.prepare("SELECT id FROM participants WHERE id = ?").bind(participantId).first();
  if (!participant) return jsonError("Participant not found.", 404);
  const event = await c.env.DB.prepare("SELECT draw_completed, draw_claim FROM event_settings WHERE id = 1").first<{ draw_completed: number; draw_claim: string | null }>();
  if (event?.draw_completed || event?.draw_claim) return jsonError("Reset the draw before removing participants.", 409);
  await c.env.DB.prepare("DELETE FROM participants WHERE id = ? AND EXISTS (SELECT 1 FROM event_settings WHERE id = 1 AND draw_completed = 0 AND draw_claim IS NULL)")
    .bind(participantId).run();
  const stillExists = await c.env.DB.prepare("SELECT id FROM participants WHERE id = ?").bind(participantId).first();
  if (stillExists) return jsonError("The draw started at the same time. Refresh the dashboard and try again.", 409);
  return c.json({ deleted: true });
});

app.put("/api/admin/participants/:id/password", async (c) => {
  if (!c.env.AUTH_PEPPER) return jsonError("Account sign-in is not configured.", 500);
  let body: z.infer<typeof participantPasswordSchema>;
  try { body = participantPasswordSchema.parse(await c.req.json()); }
  catch { return jsonError("Choose a password between 8 and 128 characters.", 400); }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await passwordHash(body.password, salt, c.env.AUTH_PEPPER);
  const result = await c.env.DB.prepare("UPDATE participants SET password_hash = ?, password_salt = ? WHERE id = ?")
    .bind(hash, toBase64(salt), c.req.param("id")).run();
  if (result.meta.changes !== 1) return jsonError("Participant not found.", 404);
  await c.env.DB.prepare("DELETE FROM participant_sessions WHERE participant_id = ?").bind(c.req.param("id")).run();
  return c.json({ passwordReset: true, sessionsRevoked: true });
});

app.post("/api/admin/reset-draw", async (c) => {
  const event = await c.env.DB.prepare("SELECT draw_claim FROM event_settings WHERE id = 1").first<{ draw_claim: string | null }>();
  if (event?.draw_claim) return jsonError("A draw is in progress. Try again when it finishes.", 409);
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM assignments WHERE EXISTS (SELECT 1 FROM event_settings WHERE id = 1 AND draw_claim IS NULL)"),
    c.env.DB.prepare("UPDATE event_settings SET registration_open = 1, draw_completed = 0, draw_completed_at = NULL, draw_claim = NULL, draw_claim_at = NULL WHERE id = 1 AND draw_claim IS NULL"),
  ]);
  const current = await c.env.DB.prepare("SELECT draw_claim FROM event_settings WHERE id = 1").first<{ draw_claim: string | null }>();
  if (current?.draw_claim) return jsonError("A draw started at the same time. Refresh the dashboard and try again.", 409);
  return c.json({ drawReset: true, participantsKept: true, registrationOpen: true });
});

app.post("/api/admin/reset-event", async (c) => {
  const event = await c.env.DB.prepare("SELECT draw_claim FROM event_settings WHERE id = 1").first<{ draw_claim: string | null }>();
  if (event?.draw_claim) return jsonError("A draw is in progress. Try again when it finishes.", 409);
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM assignments WHERE EXISTS (SELECT 1 FROM event_settings WHERE id = 1 AND draw_claim IS NULL)"),
    c.env.DB.prepare("DELETE FROM participants WHERE EXISTS (SELECT 1 FROM event_settings WHERE id = 1 AND draw_claim IS NULL)"),
    c.env.DB.prepare("DELETE FROM auth_attempts WHERE EXISTS (SELECT 1 FROM event_settings WHERE id = 1 AND draw_claim IS NULL)"),
    c.env.DB.prepare("UPDATE event_settings SET registration_open = 1, draw_completed = 0, draw_completed_at = NULL, draw_claim = NULL, draw_claim_at = NULL WHERE id = 1 AND draw_claim IS NULL"),
  ]);
  const current = await c.env.DB.prepare("SELECT draw_claim FROM event_settings WHERE id = 1").first<{ draw_claim: string | null }>();
  if (current?.draw_claim) return jsonError("A draw started at the same time. Refresh the dashboard and try again.", 409);
  return c.json({ eventReset: true, participantsDeleted: true, registrationOpen: true });
});

app.post("/api/admin/registration/:action", async (c) => {
  const action = c.req.param("action");
  if (action !== "open" && action !== "close") return jsonError("Unknown registration action.", 404);
  const isOpen = action === "open";
  const result = await c.env.DB.prepare("UPDATE event_settings SET registration_open = ? WHERE id = 1 AND draw_completed = 0 AND draw_claim IS NULL")
    .bind(isOpen ? 1 : 0).run();
  if (result.meta.changes === 0) return jsonError("Registration is locked because the draw is complete.", 409);
  return c.json({ registrationOpen: isOpen });
});

app.post("/api/admin/draw", async (c) => {
  const claim = randomToken();
  const now = Date.now();
  const acquired = await c.env.DB.prepare("UPDATE event_settings SET draw_claim = ?, draw_claim_at = ?, registration_open = 0 WHERE id = 1 AND draw_completed = 0 AND (draw_claim IS NULL OR draw_claim_at < ?) AND (SELECT COUNT(*) FROM participants) >= 2")
    .bind(claim, now, now - 10 * 60 * 1000).run();
  if (acquired.meta.changes !== 1) {
    const count = await c.env.DB.prepare("SELECT COUNT(*) AS count FROM participants").first<{ count: number }>();
    const event = await c.env.DB.prepare("SELECT draw_completed FROM event_settings WHERE id = 1").first<{ draw_completed: number }>();
    if ((count?.count ?? 0) < 2) return jsonError("At least two participants are needed for the draw.", 400);
    return jsonError(event?.draw_completed ? "The draw has already been completed." : "Another draw request is already in progress.", 409);
  }
  let pairs: AssignmentPair[];
  try {
    const people = await c.env.DB.prepare("SELECT id FROM participants ORDER BY id").all<{ id: string }>();
    pairs = createDraw(people.results.map((person) => person.id));
  } catch (error) {
    await c.env.DB.prepare("UPDATE event_settings SET draw_claim = NULL, draw_claim_at = NULL WHERE id = 1 AND draw_claim = ?").bind(claim).run();
    throw error;
  }
  const statements: D1PreparedStatement[] = [
    ...pairs.map((pair) => c.env.DB.prepare("INSERT INTO assignments (giver_id, receiver_id, created_at) SELECT ?, ?, ? WHERE EXISTS (SELECT 1 FROM event_settings WHERE id = 1 AND draw_claim = ? AND draw_completed = 0)")
      .bind(pair.giverId, pair.receiverId, now, claim)),
    c.env.DB.prepare("UPDATE event_settings SET draw_completed = CASE WHEN (SELECT COUNT(*) FROM assignments) = ? THEN 1 ELSE 0 END, draw_completed_at = ?, registration_open = 0, draw_claim = NULL, draw_claim_at = NULL WHERE id = 1 AND draw_claim = ? AND draw_completed = 0")
      .bind(pairs.length, now, claim),
  ];
  let results: D1Result[];
  try { results = await c.env.DB.batch(statements); }
  catch (error) {
    await c.env.DB.prepare("UPDATE event_settings SET draw_claim = NULL, draw_claim_at = NULL WHERE id = 1 AND draw_claim = ?").bind(claim).run();
    throw error;
  }
  if (results.at(-1)?.meta.changes !== 1) {
    await c.env.DB.prepare("UPDATE event_settings SET draw_claim = NULL, draw_claim_at = NULL WHERE id = 1 AND draw_claim = ?").bind(claim).run();
    return jsonError("The draw could not be completed. Refresh the dashboard and try again.", 409);
  }
  return c.json({ drawCompleted: true, participantCount: pairs.length });
});

app.notFound((c) => c.req.path.startsWith("/api/") ? jsonError("Endpoint not found.", 404) : c.env.ASSETS.fetch(c.req.raw));
app.onError((error, c) => {
  console.error("Request failed", { path: c.req.path, name: error.name });
  return jsonError("Something went wrong. Please try again.", 500);
});

export default app;
