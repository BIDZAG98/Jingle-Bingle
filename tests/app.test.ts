import { afterEach, beforeEach, describe, expect, it } from "vitest";
import worker from "../src/worker";
import { env } from "cloudflare:workers";
import { createDraw } from "../src/worker/draw";

const runtime = env as unknown as { DB: D1Database; ASSETS: { fetch(request: Request): Promise<Response> }; ADMIN_USERNAME: string; ADMIN_PASSWORD: string; AUTH_PEPPER: string };
const origin = "https://jingle-bingle.test";
let csrfCookie = "";
let csrfToken = "";

async function csrf() {
  const response = await worker.request(`${origin}/api/auth/csrf`, {}, runtime);
  csrfCookie = response.headers.get("set-cookie")?.split(";")[0] ?? "";
  csrfToken = (await response.json() as { csrfToken: string }).csrfToken;
}

async function api(path: string, method = "GET", body?: unknown, cookies: string[] = []) {
  const headers = new Headers();
  const allCookies = [...(csrfCookie ? [csrfCookie] : []), ...cookies].join("; ");
  if (allCookies) headers.set("Cookie", allCookies);
  if (method !== "GET") headers.set("X-CSRF-Token", csrfToken);
  if (body !== undefined) headers.set("Content-Type", "application/json");
  return worker.request(`${origin}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }, runtime);
}

async function addParticipant(id: string, first: string, last: string) {
  await runtime.DB.prepare("INSERT INTO participants (id, first_name, last_name, normalized_name, password_hash, password_salt, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .bind(id, first, last, `${first} ${last}`.toLowerCase(), "not-a-real-password-hash", "c2FsdA==", Date.now()).run();
}

async function sessionCookie(id: string) {
  const token = `test-session-${id}`;
  const hash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)))].map((value) => value.toString(16).padStart(2, "0")).join("");
  await runtime.DB.prepare("INSERT INTO participant_sessions (id, participant_id, session_token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)")
    .bind(`session-${id}`, id, hash, Date.now() + 60_000, Date.now()).run();
  return `jb_session=${token}`;
}

beforeEach(async () => {
  await runtime.DB.batch([
    runtime.DB.prepare("DELETE FROM assignments"), runtime.DB.prepare("DELETE FROM participant_sessions"), runtime.DB.prepare("DELETE FROM admin_sessions"),
    runtime.DB.prepare("DELETE FROM auth_attempts"), runtime.DB.prepare("DELETE FROM participants"),
    runtime.DB.prepare("UPDATE event_settings SET registration_open = 1, draw_completed = 0, draw_completed_at = NULL, draw_claim = NULL, draw_claim_at = NULL WHERE id = 1"),
  ]);
  await csrf();
});
afterEach(() => { csrfCookie = ""; csrfToken = ""; });

describe.sequential("Jingle Bingle API", () => {
  it("creates accounts, normalizes duplicate names, and keeps login distinct", async () => {
    const invalid = await api("/api/auth/register", "POST", { firstName: "Jamie", lastName: "Snow", password: "123" });
    expect(invalid.status).toBe(400);
    const hashStart = performance.now();
    const registered = await api("/api/auth/register", "POST", { firstName: "  Jane  ", lastName: "Smith", password: "snowfall7" });
    const registrationMs = performance.now() - hashStart;
    console.info(`PBKDF2 registration (local workerd, 100,000 iterations plus pepper): ${registrationMs.toFixed(1)} ms`);
    expect(registrationMs).toBeLessThan(5_000);
    expect(registered.status).toBe(201);
    const session = registered.headers.get("set-cookie")?.split(";")[0] ?? "";
    const participant = await registered.json() as { participant: { firstName: string; lastName: string } };
    expect(participant.participant).toMatchObject({ firstName: "Jane", lastName: "Smith" });

    const duplicate = await api("/api/auth/register", "POST", { firstName: "jane", lastName: " smith ", password: "otherpass" });
    expect(duplicate.status).toBe(409);
    const login = await api("/api/auth/login", "POST", { firstName: "JANE", lastName: "SMITH", password: "snowfall7" });
    expect(login.status).toBe(200);
    expect(login.headers.get("set-cookie")).toContain("jb_session=");
    const wrongPassword = await api("/api/auth/login", "POST", { firstName: "Jane", lastName: "Smith", password: "wrong" });
    expect(wrongPassword.status).toBe(401);
    const me = await api("/api/auth/me", "GET", undefined, [session]);
    expect(await me.json()).toMatchObject({ authenticated: true });

    const stored = await runtime.DB.prepare("SELECT password_hash FROM participants WHERE normalized_name = ?").bind("jane smith").first<{ password_hash: string }>();
    expect(stored?.password_hash).not.toBe("snow");
  });

  it("blocks account creation after registration closes", async () => {
    await runtime.DB.prepare("UPDATE event_settings SET registration_open = 0 WHERE id = 1").run();
    const response = await api("/api/auth/register", "POST", { firstName: "Ari", lastName: "North", password: "snowfall7" });
    expect(response.status).toBe(403);
    expect((await runtime.DB.prepare("SELECT COUNT(*) AS count FROM participants").first<{ count: number }>())?.count).toBe(0);
  });

  it("returns unauthenticated after a session expires", async () => {
    await addParticipant("expired", "Eve", "Winter");
    await runtime.DB.prepare("INSERT INTO participant_sessions (id, participant_id, session_token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)")
      .bind("expired-session", "expired", "invalid-unused-hash", Date.now() - 1, Date.now() - 10_000).run();
    const response = await api("/api/auth/me", "GET", undefined, ["jb_session=expired-token"]);
    expect(await response.json()).toEqual({ authenticated: false });
  });

  it("protects host controls and executes a one-time private draw", async () => {
    const denied = await api("/api/admin/dashboard");
    expect(denied.status).toBe(401);
    const login = await api("/api/admin/login", "POST", { username: "test-host", password: "test-host-password" });
    expect(login.status).toBe(200);
    const adminCookie = login.headers.get("set-cookie")?.split(";")[0] ?? "";
    expect((await api("/api/admin/dashboard", "GET", undefined, [adminCookie])).status).toBe(200);
    expect((await api("/api/admin/draw", "POST", {}, [adminCookie])).status).toBe(400);
    await addParticipant("a", "Alex", "Pine"); await addParticipant("b", "Blair", "Frost"); await addParticipant("c", "Casey", "Snow");
    const concurrentDraws = await Promise.all([
      api("/api/admin/draw", "POST", {}, [adminCookie]), api("/api/admin/draw", "POST", {}, [adminCookie]),
    ]);
    expect(concurrentDraws.map((response) => response.status).sort()).toEqual([200, 409]);
    expect((await api("/api/admin/draw", "POST", {}, [adminCookie])).status).toBe(409);

    const rows = await runtime.DB.prepare("SELECT giver_id, receiver_id FROM assignments").all<{ giver_id: string; receiver_id: string }>();
    expect(rows.results).toHaveLength(3);
    expect(new Set(rows.results.map((row) => row.giver_id))).toEqual(new Set(["a", "b", "c"]));
    expect(new Set(rows.results.map((row) => row.receiver_id))).toEqual(new Set(["a", "b", "c"]));
    expect(rows.results.every((row) => row.giver_id !== row.receiver_id)).toBe(true);

    await runtime.DB.prepare("UPDATE participants SET wishlist = 'A cozy book and tea' WHERE id = 'a'").run();
    await runtime.DB.prepare("UPDATE participants SET wishlist = 'Warm socks' WHERE id = 'b'").run();
    await runtime.DB.prepare("UPDATE participants SET wishlist = NULL WHERE id = 'c'").run();

    const giver = rows.results[0]; const participantCookie = await sessionCookie(giver.giver_id);
    const privateBeforeReveal = await api("/api/assignments/me", "GET", undefined, [participantCookie]);
    expect(await privateBeforeReveal.json()).toEqual({ assigned: true, revealed: false });
    const ownWishlist = await api("/api/wishlist/me", "GET", undefined, [participantCookie]);
    expect(await ownWishlist.json()).toEqual({ wishlist: giver.giver_id === "a" ? "A cozy book and tea" : giver.giver_id === "b" ? "Warm socks" : "" });
    const updatedWishlist = await api("/api/wishlist/me", "PUT", { wishlist: " A new idea " }, [participantCookie]);
    expect(await updatedWishlist.json()).toEqual({ wishlist: "A new idea" });
    expect((await api("/api/wishlist/me")).status).toBe(401);
    const revealedResponse = await api("/api/assignments/reveal", "POST", {}, [participantCookie]);
    const revealed = await revealedResponse.json() as { receiver: { firstName: string; lastName: string; wishlist: string | null } };
    const receiverId = rows.results.find((row) => row.giver_id === giver.giver_id)?.receiver_id;
    const wishlistById: Record<string, string | null> = { a: "A cozy book and tea", b: "Warm socks", c: null };
    expect(revealed).toMatchObject({ receiver: { firstName: expect.any(String), lastName: expect.any(String), wishlist: wishlistById[receiverId ?? ""] } });
    const sameAssignment = await api("/api/assignments/me", "GET", undefined, [participantCookie]);
    expect((await sameAssignment.json() as { receiver: unknown }).receiver).toEqual(revealed.receiver);

    const publicResponse = await api("/api/participants/public");
    expect(await publicResponse.json()).toEqual({ participants: ["Alex", "Blair", "Casey"] });
    expect((await api("/api/admin/participants", "GET", undefined, [participantCookie])).status).toBe(401);
  });

  it("lets the host delete participants and reset one participant password", async () => {
    await addParticipant("managed", "Morgan", "Pine");
    const oldSession = await sessionCookie("managed");
    const hostLogin = await api("/api/admin/login", "POST", { username: "test-host", password: "test-host-password" });
    const hostCookie = hostLogin.headers.get("set-cookie")?.split(";")[0] ?? "";

    expect((await api("/api/admin/participants/managed", "DELETE", undefined, [hostCookie])).status).toBe(200);
    expect((await runtime.DB.prepare("SELECT COUNT(*) AS count FROM participants").first<{ count: number }>())?.count).toBe(0);
    expect((await runtime.DB.prepare("SELECT COUNT(*) AS count FROM participant_sessions").first<{ count: number }>())?.count).toBe(0);

    await addParticipant("managed", "Morgan", "Pine");
    const activeSession = await sessionCookie("managed");
    const reset = await api("/api/admin/participants/managed/password", "PUT", { password: "new-secret-482" }, [hostCookie]);
    expect(reset.status).toBe(200);
    await expect((await api("/api/auth/me", "GET", undefined, [activeSession])).json()).resolves.toMatchObject({ authenticated: false });
    expect((await api("/api/auth/login", "POST", { firstName: "Morgan", lastName: "Pine", password: "new-secret-482" })).status).toBe(200);
    expect((await api("/api/admin/participants/managed/password", "PUT", { password: "short" }, [hostCookie])).status).toBe(400);

    await runtime.DB.prepare("UPDATE event_settings SET draw_completed = 1, registration_open = 0, draw_completed_at = ? WHERE id = 1").bind(Date.now()).run();
    expect((await api("/api/admin/participants/managed", "DELETE", undefined, [hostCookie])).status).toBe(409);
    expect((await api("/api/admin/participants/managed", "DELETE")).status).toBe(401);
    expect((await api("/api/auth/me", "GET", undefined, [oldSession])).status).toBe(200);
  });

  it("resets assignments while keeping participants, and resets all participant data", async () => {
    await addParticipant("one", "Alex", "Pine"); await addParticipant("two", "Blair", "Frost");
    await runtime.DB.prepare("UPDATE participants SET wishlist = 'tea' WHERE id = 'one'").run();
    await runtime.DB.prepare("INSERT INTO assignments (giver_id, receiver_id, created_at) VALUES (?, ?, ?)").bind("one", "two", Date.now()).run();
    await runtime.DB.prepare("UPDATE event_settings SET registration_open = 0, draw_completed = 1, draw_completed_at = ? WHERE id = 1").bind(Date.now()).run();
    const hostLogin = await api("/api/admin/login", "POST", { username: "test-host", password: "test-host-password" });
    const hostCookie = hostLogin.headers.get("set-cookie")?.split(";")[0] ?? "";

    const drawReset = await api("/api/admin/reset-draw", "POST", {}, [hostCookie]);
    expect(drawReset.status).toBe(200);
    expect((await runtime.DB.prepare("SELECT COUNT(*) AS count FROM assignments").first<{ count: number }>())?.count).toBe(0);
    expect((await runtime.DB.prepare("SELECT COUNT(*) AS count FROM participants").first<{ count: number }>())?.count).toBe(2);
    expect((await runtime.DB.prepare("SELECT wishlist FROM participants WHERE id = 'one'").first<{ wishlist: string }>())?.wishlist).toBe("tea");
    expect(await runtime.DB.prepare("SELECT registration_open, draw_completed, draw_completed_at FROM event_settings WHERE id = 1").first()).toEqual({ registration_open: 1, draw_completed: 0, draw_completed_at: null });

    const eventReset = await api("/api/admin/reset-event", "POST", {}, [hostCookie]);
    expect(eventReset.status).toBe(200);
    for (const table of ["participants", "assignments", "participant_sessions", "auth_attempts"]) {
      expect((await runtime.DB.prepare(`SELECT COUNT(*) AS count FROM ${table}`).first<{ count: number }>())?.count).toBe(0);
    }
    expect(await runtime.DB.prepare("SELECT registration_open, draw_completed FROM event_settings WHERE id = 1").first()).toEqual({ registration_open: 1, draw_completed: 0 });
    expect((await api("/api/admin/dashboard", "GET", undefined, [hostCookie])).status).toBe(200);
    expect((await api("/api/admin/reset-event", "POST", {})).status).toBe(401);
  });

  it("limits wishlists to 1,200 characters", async () => {
    await addParticipant("wishlist-owner", "Will", "List");
    const participantCookie = await sessionCookie("wishlist-owner");
    const response = await api("/api/wishlist/me", "PUT", { wishlist: "x".repeat(1201) }, [participantCookie]);
    expect(response.status).toBe(400);
    expect((await api("/api/wishlist/me", "PUT", { wishlist: " " }, [participantCookie])).status).toBe(200);
    expect((await api("/api/wishlist/me", "GET", undefined, [participantCookie])).status).toBe(200);
  });

  it("rolls back a draw if any assignment insert fails", async () => {
    await addParticipant("a", "Alex", "Pine"); await addParticipant("b", "Blair", "Frost");
    await runtime.DB.prepare("INSERT INTO assignments (giver_id, receiver_id, created_at) VALUES (?, ?, ?)").bind("a", "b", Date.now()).run();
    const login = await api("/api/admin/login", "POST", { username: "test-host", password: "test-host-password" });
    const adminCookie = login.headers.get("set-cookie")?.split(";")[0] ?? "";
    const draw = await api("/api/admin/draw", "POST", {}, [adminCookie]);
    expect(draw.status).toBe(500);
    expect((await runtime.DB.prepare("SELECT COUNT(*) AS count FROM assignments").first<{ count: number }>())?.count).toBe(1);
    const event = await runtime.DB.prepare("SELECT draw_completed, draw_claim FROM event_settings WHERE id = 1").first<{ draw_completed: number; draw_claim: string | null }>();
    expect(event).toEqual({ draw_completed: 0, draw_claim: null });
  });

  it("requires two names and produces valid derangements for small groups", () => {
    expect(() => createDraw(["only"])).toThrow("At least two participants");
    expect(() => createDraw(["same", "same"])).toThrow("unique");
    for (const size of [2, 3, 4, 9]) {
      const ids = Array.from({ length: size }, (_, index) => `person-${index}`);
      const pairs = createDraw(ids);
      expect(pairs).toHaveLength(size);
      expect(pairs.every((pair) => pair.giverId !== pair.receiverId)).toBe(true);
      expect(new Set(pairs.map((pair) => pair.receiverId))).toEqual(new Set(ids));
    }
  });
});
