import React, { FormEvent, useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { motion } from "framer-motion";
import "./styles.css";
import "./holiday.css";

type EventStatus = { registrationOpen: boolean; drawCompleted: boolean; participantCount: number; authenticated: boolean; revealed: boolean };
type Participant = { id: string; firstName: string; lastName: string };
type Dashboard = { registrationOpen: boolean; drawCompleted: boolean; drawCompletedAt: number | null; participantCount: number; participants: Array<Participant & { registeredAt: number }> };
type Assignment = { assigned: boolean; revealed?: boolean; receiver?: { firstName: string; lastName: string; wishlist?: string | null } };

let csrfToken = "";
async function request<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (method !== "GET") {
    if (!csrfToken) csrfToken = (await fetch("/api/auth/csrf").then((response) => response.json())).csrfToken as string;
    headers["X-CSRF-Token"] = csrfToken;
  }
  const response = await fetch(path, { method, headers, credentials: "same-origin", body: body === undefined ? undefined : JSON.stringify(body) });
  const data = await response.json() as T & { error?: string };
  if (!response.ok) throw new Error(data.error ?? "Something went wrong. Please try again.");
  return data;
}

function Garland() {
  return <div className="garland" aria-hidden="true"><span>✦</span><span>✧</span><span>✦</span><span>✧</span><span>✦</span><span>✧</span><span>✦</span><span>✧</span><span>✦</span></div>;
}

function Brand({ admin = false }: { admin?: boolean }) {
  return <a className="brand" href={admin ? "/admin" : "/"}><span className="brand-mark">✳</span><span>jingle <b>bingle</b><small>{admin ? "HOST DESK" : "A SECRET SANTA STORY"}</small></span></a>;
}

function Entry({ onAuthenticated }: { onAuthenticated: () => void }) {
  const [mode, setMode] = useState<"register" | "login">("register");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [password, setPassword] = useState("");
  const [visible, setVisible] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [registrationOpen, setRegistrationOpen] = useState<boolean | null>(null);
  useEffect(() => { void request<EventStatus>("/api/event/status").then((status) => setRegistrationOpen(status.registrationOpen && !status.drawCompleted)).catch(() => setRegistrationOpen(null)); }, []);
  async function submit(event: FormEvent) {
    event.preventDefault(); setError(""); setBusy(true);
    try {
      await request(mode === "register" ? "/api/auth/register" : "/api/auth/login", "POST", { firstName, lastName, password });
      onAuthenticated();
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Unable to continue."); }
    finally { setBusy(false); }
  }
  return <main className="entry-layout">
    <section className="entry-story">
      <div className="story-spark spark-one">✦</div><div className="story-spark spark-two">✧</div>
      <p className="eyebrow light">A LITTLE HOLIDAY MAGIC</p>
      <h1>Good things<br />come in <em>secret</em><br />packages.</h1>
      <p className="story-copy">One name in the hat. One thoughtful gift. A little more magic around the table.</p>
      <div className="budget-banner"><span>✦</span><div><b>€20 gift limit</b><small>Keep your Secret Santa gift to €20 maximum.</small></div></div>
      <div className="tree-art" aria-hidden="true"><span className="star">✦</span><i /><i /><i /><i /><b>✧</b><b>✦</b><b>✧</b><span className="tree-trunk" /></div>
      <div className="story-footer">MADE FOR THE MOMENTS THAT MATTER <span>✳</span></div>
    </section>
    <section className="entry-panel">
      <Brand />
      <div className="entry-card">
        <p className="eyebrow">WELCOME TO THE EXCHANGE</p>
        <h2>{mode === "register" ? "First time here?" : "Welcome back!"}</h2>
        <p className="muted">{mode === "register" ? "Create your account to join this Secret Santa exchange." : "Log in with the name and password you used to join."}</p>
        {mode === "register" && registrationOpen === false && <p className="alert" role="status">Registration is closed. You can still log in if you already joined.</p>}
        <div className="mode-switch mode-switch-prominent" role="group" aria-label="Choose an account action">
          <button type="button" aria-pressed={mode === "register"} className={mode === "register" ? "selected" : ""} onClick={() => { setMode("register"); setError(""); }}><span>NEW TO THE EXCHANGE?</span><strong>Create account</strong><small>Join the Christmas hat</small></button>
          <button type="button" aria-pressed={mode === "login"} className={mode === "login" ? "selected" : ""} onClick={() => { setMode("login"); setError(""); }}><span>ALREADY JOINED?</span><strong>Log in</strong><small>Return to your exchange</small></button>
        </div>
        <form onSubmit={submit} className="form-stack">
          <div className="name-fields">
            <label>First name<input value={firstName} onChange={(e) => setFirstName(e.target.value)} autoComplete="given-name" maxLength={60} required /></label>
            <label>Last name<input value={lastName} onChange={(e) => setLastName(e.target.value)} autoComplete="family-name" maxLength={60} required /></label>
          </div>
          <label>Password<div className="password-field"><input type={visible ? "text" : "password"} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={mode === "register" ? "new-password" : "current-password"} minLength={mode === "register" ? 8 : 1} maxLength={128} required /><button type="button" onClick={() => setVisible(!visible)} aria-label={visible ? "Hide password" : "Show password"}>{visible ? "Hide" : "Show"}</button></div></label>
          {mode === "register" && <p className="field-note">Use a temporary password you can remember. Minimum 8 characters; no email verification is needed.</p>}
          {error && <p className="alert" role="alert">{error}</p>}
          <button className="button primary full" disabled={busy || (mode === "register" && registrationOpen === false)}>{busy ? "One moment…" : mode === "register" ? "Create account & join" : "Log in to the exchange"}<span>↗</span></button>
        </form>
        <p className="privacy-note"><span>✧</span> Your assignment stays private, just for you.</p>
      </div>
      <p className="entry-bottom">A small tradition, made a little more magical. <span>❄</span></p>
    </section>
  </main>;
}

function WaitingRoom({ status, names }: { status: EventStatus; names: string[] }) {
  const visibleNames = names.length > 0 ? names : ["Alex", "Sam", "Taylor"];
  const namePositions = [
    ["3%", "17%"], ["70%", "20%"], ["1%", "47%"], ["77%", "45%"], ["9%", "74%"],
    ["69%", "74%"], ["36%", "7%"], ["36%", "83%"], ["47%", "13%"],
  ];
  return <section className="waiting-room">
    <div className="section-label"><span className="live-dot" /> {status.registrationOpen ? "THE CHRISTMAS HAT IS OPEN" : "REGISTRATION IS CLOSED"}</div>
    <div className="wait-grid">
      <div className="wait-copy"><p className="eyebrow">A MOMENT OF ANTICIPATION</p><h1>The Christmas magic<br />is still <em>brewing!</em></h1>
        <p className="lead">{status.registrationOpen ? "Your name is safely in the Christmas hat. Our Secret Santa draw hasn't happened yet. Stay tuned!" : "Your name is safely in the Christmas hat. The host has paused new accounts and will draw names when the group is ready."}</p>
        <div className="count-card"><div className="count-number">{String(status.participantCount).padStart(2, "0")}</div><div><b>names in the hat</b><span>The more, the merrier.</span></div><div className="count-star">✦</div></div>
        <div className="wait-budget"><b>🎁 Gift limit: €20</b><span>Make it thoughtful, keep it under €20.</span></div>
      </div>
      <div className="hat-stage" aria-label="A festive Christmas hat holding participant names">
        <div className="orbit orbit-a"/><div className="orbit orbit-b"/><div className="hat-glow" />
        <motion.div className="santa-hat" animate={{ rotate: [0, -3, 2, 0], y: [0, -8, 0] }} transition={{ duration: 5, repeat: Infinity, ease: "easeInOut" }}><div className="hat-pom"/><div className="hat-cap"/><div className="hat-brim"/></motion.div>
        {visibleNames.map((name, index) => {
          const angle = (index * 2 * Math.PI) / visibleNames.length - Math.PI / 2;
          const position = namePositions[index] ?? [`${50 + 43 * Math.cos(angle)}%`, `${50 + 39 * Math.sin(angle)}%`];
          return <motion.div key={`${name}-${index}`} className="float-name" style={{ left: position[0], top: position[1] }} animate={{ y: [0, index % 2 ? 10 : -10, 0], rotate: [index % 2 ? 2 : -2, 0, index % 2 ? 2 : -2] }} transition={{ duration: 4 + index % 3, repeat: Infinity, ease: "easeInOut", delay: index * 0.14 }}><span>{index % 2 ? "✧" : "✦"}</span> {name}</motion.div>;
        })}
        <div className="stage-caption">ALL NAMES, ONE LITTLE HAT</div>
      </div>
    </div>
    <div className="wait-bottom"><span>✳</span><p>When the host makes the draw, your surprise will be waiting right here.</p><span>✳</span></div>
  </section>;
}

function Reveal({ onReveal, assignment, busy, error }: { onReveal: () => void; assignment: Assignment | null; busy: boolean; error: string }) {
  const isRevealed = Boolean(assignment?.revealed && assignment.receiver);
  return <section className="reveal-room">
    <p className="eyebrow">THE DRAW IS COMPLETE</p>
    <h1>Your little<br />Christmas <em>secret.</em></h1>
    <p className="lead">A name was chosen just for you. Ready to meet your Secret Santa mission?</p>
    {!isRevealed ? <>
      <motion.div className="gift-wrap" animate={busy ? { rotate: [0, -5, 5, -4, 4, 0], scale: [1, 1.03, 1] } : { y: [0, -6, 0] }} transition={busy ? { duration: 0.8 } : { duration: 3, repeat: Infinity, ease: "easeInOut" }}>
        <div className="gift-box"><div className="gift-lid"/><div className="gift-ribbon-v"/><div className="gift-ribbon-h"/><div className="gift-bow">∞</div><span className="gift-spark">✦</span></div>
      </motion.div>
      {error && <p className="alert centered" role="alert">{error}</p>}
      <button className="button primary reveal-button" onClick={onReveal} disabled={busy}>{busy ? "Unwrapping…" : "Open your gift"}<span>↗</span></button>
      <p className="whisper">Take a breath. This is the good part.</p>
    </> : <>
      <div className="reveal-card"><p className="eyebrow">YOU'RE SECRET SANTA FOR</p><div className="receiver-name">{assignment?.receiver?.firstName}<br /><em>{assignment?.receiver?.lastName}</em></div><div className="reveal-rule"><span>✦</span></div><p className="mission">Your Secret Santa mission starts now!</p><p className="budget">€20 max.</p><p className="gift-note">Handmade and personally made gifts are highly encouraged. It's the thought that counts!</p>{assignment?.receiver?.wishlist && <div className="recipient-wishlist"><p className="eyebrow">A FEW THINGS THEY LIKE</p><p>{assignment.receiver.wishlist}</p></div>}</div>
      <p className="privacy-note"><span>✧</span> This little secret is yours to keep.</p>
    </>}
  </section>;
}

function ParticipantApp({ onLogout }: { onLogout: () => void }) {
  const [status, setStatus] = useState<EventStatus | null>(null);
  const [names, setNames] = useState<string[]>([]);
  const [assignment, setAssignment] = useState<Assignment | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [wishlist, setWishlist] = useState("");
  const [wishlistSaved, setWishlistSaved] = useState(false);
  const [wishlistError, setWishlistError] = useState("");
  const refresh = useCallback(async () => {
    const [nextStatus, publicNames, nextAssignment] = await Promise.all([
      request<EventStatus>("/api/event/status"), request<{ participants: string[] }>("/api/participants/public"), request<Assignment>("/api/assignments/me"),
    ]);
    setStatus(nextStatus); setNames(publicNames.participants); setAssignment(nextAssignment);
    const ownWishlist = await request<{ wishlist: string }>("/api/wishlist/me");
    setWishlist(ownWishlist.wishlist);
  }, []);
  useEffect(() => { void refresh().catch(() => setError("We couldn't load the exchange. Please refresh the page.")); }, [refresh]);
  async function reveal() {
    setBusy(true); setError("");
    try { await request<{ receiver: { firstName: string; lastName: string } }>("/api/assignments/reveal", "POST", {}); await refresh(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Unable to open your gift."); }
    finally { setBusy(false); }
  }
  async function saveWishlist(event: FormEvent) {
    event.preventDefault(); setWishlistError(""); setWishlistSaved(false);
    try { const result = await request<{ wishlist: string }>("/api/wishlist/me", "PUT", { wishlist }); setWishlist(result.wishlist); setWishlistSaved(true); await refresh(); }
    catch (reason) { setWishlistError(reason instanceof Error ? reason.message : "Unable to save your wishlist."); }
  }
  return <div className="app-shell"><Garland /><header className="topbar"><Brand /><div className="topbar-right"><span className="signed-in">✳ &nbsp;Here for the holiday magic</span><button className="text-button" onClick={onLogout}>Log out ↗</button></div></header>
    <section className="wishlist-panel"><form onSubmit={saveWishlist}><div><p className="eyebrow">OPTIONAL, JUST FOR YOU</p><h2>Your wish list</h2><p className="muted">Share a few ideas if you like. Only your Secret Santa can see this, after the draw.</p></div><label className="wishlist-input"><span className="visually-hidden">Your optional wishlist</span><textarea value={wishlist} onChange={(event) => { setWishlist(event.target.value); setWishlistSaved(false); }} maxLength={1200} placeholder="A book you love, a favorite snack, cozy socks…" rows={3}/><small>{wishlist.length}/1200 characters</small></label><div className="wishlist-actions">{wishlistError && <p className="alert" role="alert">{wishlistError}</p>}{wishlistSaved && <p className="success" role="status">Your wish list is saved.</p>}<button className="button secondary" type="submit">Save wish list <span>↗</span></button></div></form></section>
    {!status ? <div className="loading">Gathering a little Christmas magic…</div> : status.drawCompleted ? <Reveal onReveal={reveal} assignment={assignment} busy={busy} error={error} /> : <WaitingRoom status={status} names={names} />}
    <footer className="page-footer"><span>JINGLE BINGLE <i>✦</i> THE GIFT OF GIVING</span><a href="/admin">HOST SIGN IN ↗</a></footer>
  </div>;
}

function AdminLogin({ onLogin }: { onLogin: () => void }) {
  const [username, setUsername] = useState(""); const [password, setPassword] = useState(""); const [error, setError] = useState(""); const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError("");
    try { await request("/api/admin/login", "POST", { username, password }); onLogin(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Unable to sign in."); }
    finally { setBusy(false); }
  }
  return <div className="admin-login"><Brand admin /><div className="admin-login-card"><div className="admin-icon">✳</div><p className="eyebrow">A NOTE FROM THE NORTH POLE</p><h1>Host sign in</h1><p className="muted">This little corner is just for the exchange host.</p><form className="form-stack" onSubmit={submit}><label>Username<input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" required /></label><label>Password<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required /></label>{error && <p className="alert" role="alert">{error}</p>}<button className="button primary full" disabled={busy}>{busy ? "Checking…" : "Enter host desk"}<span>↗</span></button></form></div><a className="back-link" href="/">← Back to the exchange</a></div>;
}

function AdminDashboard({ onLogout }: { onLogout: () => void }) {
  const [dashboard, setDashboard] = useState<Dashboard | null>(null); const [error, setError] = useState(""); const [notice, setNotice] = useState(""); const [busy, setBusy] = useState(false); const [confirmDraw, setConfirmDraw] = useState(false);
  const refresh = useCallback(async () => setDashboard(await request<Dashboard>("/api/admin/dashboard")), []);
  useEffect(() => { void refresh().catch(() => setError("Unable to load host dashboard.")); }, [refresh]);
  async function action(path: string, body?: unknown) {
    setBusy(true); setError(""); setNotice("");
    try { await request(path, "POST", body ?? {}); setConfirmDraw(false); setNotice(path.endsWith("draw") ? "The draw is complete. Everyone's assignment is safely tucked away." : "Registration settings updated."); await refresh(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "That action could not be completed."); }
    finally { setBusy(false); }
  }
  return <div className="admin-shell"><Garland /><header className="topbar"><Brand admin /><div className="topbar-right"><span className="signed-in">HOST DESK</span><button className="text-button" onClick={onLogout}>Log out ↗</button></div></header>
    <main className="admin-main"><div className="admin-heading"><div><p className="eyebrow">THE EXCHANGE, AT A GLANCE</p><h1>A little host <em>magic.</em></h1><p className="muted">Everything you need to bring the group together.</p></div><div className="admin-snow">✳</div></div>
      {error && <p className="alert" role="alert">{error}</p>}{notice && <p className="success" role="status">✦ &nbsp;{notice}</p>}
      <div className="admin-stat-grid"><article className="admin-stat"><span>IN THE HAT</span><b>{String(dashboard?.participantCount ?? 0).padStart(2, "0")}</b><small>registered participants</small></article><article className="admin-stat"><span>REGISTRATION</span><b className="status-word">{dashboard?.registrationOpen ? "Open" : "Closed"}</b><small>{dashboard?.registrationOpen ? "Names can join the hat" : "No new names can join"}</small></article><article className="admin-stat"><span>SECRET SANTA DRAW</span><b className="status-word">{dashboard?.drawCompleted ? "Complete" : "Waiting"}</b><small>{dashboard?.drawCompleted ? "Assignments are tucked away" : "Ready when you are"}</small></article></div>
      <div className="admin-columns"><section className="admin-card participant-list"><div className="card-heading"><div><p className="eyebrow">YOUR CHRISTMAS CREW</p><h2>Participants</h2></div><span className="count-pill">{dashboard?.participantCount ?? 0} NAMES</span></div>
        {dashboard && dashboard.participants.length > 0 ? <div className="people-list">{dashboard.participants.map((person, index) => <div className="person-row" key={person.id}><span className="person-number">{String(index + 1).padStart(2, "0")}</span><span className="person-initial">{person.firstName.slice(0, 1).toUpperCase()}</span><span className="person-name">{person.firstName} {person.lastName}<small>Registered {new Date(person.registeredAt).toLocaleDateString()}</small></span><span className="registered-tag">✦ &nbsp;IN THE HAT</span></div>)}</div> : <div className="empty-state">No names in the hat just yet.<br />The magic starts when someone joins.</div>}
      </section><aside className="admin-side"><section className="admin-card control-card"><p className="eyebrow">REGISTRATION</p><h2>Open the hat.</h2><p className="muted">{dashboard?.registrationOpen ? "People can still join the exchange." : "New names are paused for now."}</p><button className={`button ${dashboard?.registrationOpen ? "secondary" : "primary"} full`} disabled={busy || dashboard?.drawCompleted || !dashboard} onClick={() => void action(`/api/admin/registration/${dashboard?.registrationOpen ? "close" : "open"}`)}>{dashboard?.registrationOpen ? "Close registration" : "Open registration"}<span>↗</span></button></section>
        <section className="draw-card"><div className="draw-icon">✦</div><p className="eyebrow light">THE BIG MOMENT</p><h2>{dashboard?.drawCompleted ? "The names are drawn." : "Ready to draw names?"}</h2><p>{dashboard?.drawCompleted ? "Every assignment is set. The surprise is waiting for each person." : "Once drawn, each person will discover one name. The draw can only happen once."}</p><button className="button cream full" disabled={busy || dashboard?.drawCompleted || (dashboard?.participantCount ?? 0) < 2} onClick={() => setConfirmDraw(true)}>{dashboard?.drawCompleted ? "Draw complete ✓" : "Draw the names"}<span>✧</span></button>{!dashboard?.drawCompleted && (dashboard?.participantCount ?? 0) < 2 && <small className="draw-help">At least two people must join first.</small>}</section></aside></div>
      {confirmDraw && <div className="modal-backdrop" role="presentation"><motion.div className="confirm-modal" role="dialog" aria-modal="true" aria-labelledby="confirm-title" initial={{ opacity: 0, scale: .94 }} animate={{ opacity: 1, scale: 1 }}><div className="admin-icon">✦</div><p className="eyebrow">A MOMENT TO MAKE IT OFFICIAL</p><h2 id="confirm-title">Ready to sprinkle<br />the magic?</h2><p>This will assign all {dashboard?.participantCount} people a Secret Santa. The draw happens once and can't be changed.</p>{error && <p className="alert" role="alert">{error}</p>}<div className="modal-actions"><button className="button secondary" onClick={() => setConfirmDraw(false)} disabled={busy}>Not yet</button><button className="button primary" onClick={() => void action("/api/admin/draw")} disabled={busy}>{busy ? "Drawing…" : "Yes, draw names"}</button></div></motion.div></div>}
    </main><footer className="page-footer"><span>JINGLE BINGLE <i>✦</i> HOST DESK</span><a href="/">BACK TO THE EXCHANGE ↗</a></footer>
  </div>;
}

function App() {
  const isAdmin = window.location.pathname.startsWith("/admin");
  const [authenticated, setAuthenticated] = useState<boolean | null>(null);
  const [checking, setChecking] = useState(true);
  const [key, setKey] = useState(0);
  useEffect(() => {
    let active = true;
    request<{ authenticated: boolean }>(isAdmin ? "/api/admin/dashboard" : "/api/auth/me")
      .then((session) => { if (active) setAuthenticated(isAdmin || session.authenticated); })
      .catch(() => { if (active) setAuthenticated(false); })
      .finally(() => { if (active) setChecking(false); });
    return () => { active = false; };
  }, [isAdmin, key]);
  async function logout() {
    try { await request(isAdmin ? "/api/admin/logout" : "/api/auth/logout", "POST", {}); } finally { setAuthenticated(false); setKey((value) => value + 1); }
  }
  if (checking) return <div className="loading full-loading">Warming up the Christmas lights…</div>;
  if (isAdmin) return authenticated ? <AdminDashboard onLogout={() => void logout()} /> : <AdminLogin onLogin={() => { setAuthenticated(true); setKey((value) => value + 1); }} />;
  return authenticated ? <ParticipantApp onLogout={() => void logout()} /> : <><div className="entry-garland"><Garland /></div><Entry onAuthenticated={() => { setAuthenticated(true); setKey((value) => value + 1); }} /></>;
}

createRoot(document.getElementById("root")!).render(<React.StrictMode><App /></React.StrictMode>);
