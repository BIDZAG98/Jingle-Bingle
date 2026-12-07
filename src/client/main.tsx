import React, { FormEvent, useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";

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

function Brand({ admin = false }: { admin?: boolean }) {
  return <a className="brand" href={admin ? "/admin" : "/"} aria-label="Jingle Bingle home"><span className="brand-mark">j</span><span className="brand-wordmark">jingle <b>bingle</b><small>{admin ? "HOST DESK" : "SECRET SANTA, MADE SIMPLE"}</small></span></a>;
}

function BudgetTag() {
  return <span className="budget-tag"><span>GIFT LIMIT</span><b>€20</b></span>;
}

function SiteFooter({ admin = false }: { admin?: boolean }) {
  return <footer className="site-footer"><span>JINGLE BINGLE <i>·</i> THE GIFT OF GIVING</span><a href={admin ? "/" : "/admin"}>{admin ? "PARTICIPANT VIEW" : "HOST SIGN IN"}<span aria-hidden="true"> ↗</span></a></footer>;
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
  useEffect(() => {
    void request<EventStatus>("/api/event/status")
      .then((status) => setRegistrationOpen(status.registrationOpen && !status.drawCompleted))
      .catch(() => setRegistrationOpen(null));
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      await request(mode === "register" ? "/api/auth/register" : "/api/auth/login", "POST", { firstName, lastName, password });
      onAuthenticated();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to continue.");
    } finally {
      setBusy(false);
    }
  }

  return <main className="entry-page">
    <header className="site-nav"><Brand /><nav className="nav-actions" aria-label="Main navigation"><BudgetTag /><a className="host-link" href="/admin">Host sign in <span aria-hidden="true">↗</span></a></nav></header>
    <section className="entry-hero">
      <div className="entry-hero-copy">
        <p className="eyebrow">A CHRISTMAS EXCHANGE FOR YOUR PEOPLE</p>
        <h1>One name.<br />One <em>good surprise.</em></h1>
        <p className="hero-description">Bring your group together for a simple Secret Santa. Everyone gets one person to surprise, with a €20 gift limit.</p>
        <div className="hero-points"><span><i>01</i> Private assignments</span><span><i>02</i> Wish list optional</span></div>
        <a className="button primary hero-cta" href="#join">Join the exchange <span aria-hidden="true">↓</span></a>
      </div>
      <figure className="entry-hero-image"><img src="/images/jingle-santa-hero.jpg" alt="A wrapped present beside a candle, fir branch, and blank gift card." /><figcaption>One name in the hat. One thoughtful gift.</figcaption></figure>
    </section>
    <section className="entry-account" id="join">
      <div className="account-intro"><p className="eyebrow">YOUR PLACE IN THE EXCHANGE</p><h2>{mode === "register" ? "Join the group." : "Welcome back."}</h2><p>{mode === "register" ? "Create an account to save your place and keep your assignment private." : "Use the name and password you chose when you joined."}</p><div className="account-note"><span aria-hidden="true">✳</span><span>No email or verification step. Use a temporary password and save it somewhere safe.</span></div></div>
      <div className="entry-card">
        <div className="mode-switch" role="group" aria-label="Choose an account action"><button type="button" aria-pressed={mode === "register"} className={mode === "register" ? "selected" : ""} onClick={() => { setMode("register"); setError(""); }}>Create account</button><button type="button" aria-pressed={mode === "login"} className={mode === "login" ? "selected" : ""} onClick={() => { setMode("login"); setError(""); }}>Log in</button></div>
        {mode === "register" && registrationOpen === false && <p className="alert" role="status">Registration is closed. If you already joined, switch to log in.</p>}
        <form onSubmit={submit} className="form-stack">
          <div className="name-fields"><label>First name<input value={firstName} onChange={(event) => setFirstName(event.target.value)} autoComplete="given-name" maxLength={60} required /></label><label>Last name<input value={lastName} onChange={(event) => setLastName(event.target.value)} autoComplete="family-name" maxLength={60} required /></label></div>
          <label>Password<div className="password-field"><input type={visible ? "text" : "password"} value={password} onChange={(event) => setPassword(event.target.value)} autoComplete={mode === "register" ? "new-password" : "current-password"} minLength={mode === "register" ? 8 : 1} maxLength={128} required /><button type="button" className="password-toggle" onClick={() => setVisible(!visible)} aria-label={visible ? "Hide password" : "Show password"}>{visible ? "Hide" : "Show"}</button></div></label>
          {mode === "register" && <p className="field-note">At least 8 characters. There’s no password reset, so choose one you can keep.</p>}
          {error && <p className="alert" role="alert">{error}</p>}
          <button className="button primary full" disabled={busy || (mode === "register" && registrationOpen === false)}>{busy ? "One moment…" : mode === "register" ? "Create account" : "Log in to the exchange"}<span aria-hidden="true">↗</span></button>
        </form>
      </div>
    </section>
    <SiteFooter />
  </main>;
}

function WaitingRoom({ status }: { status: EventStatus }) {
  return <section className="waiting-room">
    <div className="waiting-copy"><p className="eyebrow">YOUR EXCHANGE</p><span className={`event-state ${status.registrationOpen ? "is-open" : "is-closed"}`}><i />{status.registrationOpen ? "Registration is open" : "Registration is closed"}</span><h1>You’re on the list.<br /><em>The draw comes next.</em></h1><p className="lead">{status.registrationOpen ? "Your account is in. The host will draw names once everyone has joined." : "Your account is in. The host has paused new sign-ups and will draw names when the group is ready."}</p>
      <div className="waiting-stats"><div className="people-total"><strong>{status.participantCount}</strong><span>people in the exchange</span></div><div className="waiting-budget"><span>THE GIFT LIMIT</span><strong>€20</strong><small>Keep your gift at or under €20.</small></div></div>
      <div className="draw-progress"><span className="progress-step complete"><i>1</i> Join</span><span className="progress-line" /><span className="progress-step"><i>2</i> Draw</span><span className="progress-line" /><span className="progress-step"><i>3</i> Reveal</span></div>
    </div>
    <figure className="waiting-image"><img src="/images/jingle-santa-gifting.jpg" alt="Hands tying a red ribbon around a wrapped gift." /><figcaption>A thoughtful gift is the whole point.</figcaption></figure>
  </section>;
}

function Reveal({ onReveal, assignment, busy, error }: { onReveal: () => void; assignment: Assignment | null; busy: boolean; error: string }) {
  const isRevealed = Boolean(assignment?.revealed && assignment.receiver);
  return <section className="reveal-room">
    <div className="reveal-heading"><p className="eyebrow">THE DRAW IS COMPLETE</p><h1>Your person<br /><em>is waiting.</em></h1><p className="lead">Open your assignment when you’re ready. Your match is private to you.</p></div>
    {!isRevealed ? <div className={`reveal-prompt ${busy ? "is-opening" : ""}`}><figure><img src="/images/jingle-santa-gifting.jpg" alt="A present being wrapped with a red ribbon." /></figure><div className="reveal-prompt-copy"><p className="eyebrow">YOUR SECRET SANTA MATCH</p><h2>Ready to see who you got?</h2><p>The name will stay in your account so you can come back to it later.</p>{error && <p className="alert" role="alert">{error}</p>}<button className="button primary" onClick={onReveal} disabled={busy}>{busy ? "Opening…" : "Reveal my person"}<span aria-hidden="true">↗</span></button></div></div> : <article className="match-card"><div className="match-details"><p className="eyebrow">YOUR GIFT IS FOR</p><h2 className="receiver-name">{assignment?.receiver?.firstName} <em>{assignment?.receiver?.lastName}</em></h2><div className="match-rule" /><p className="budget-line"><span>GIFT LIMIT</span><strong>€20</strong></p><p className="match-copy">Keep it thoughtful and under €20. Handmade gifts are welcome, too.</p>{assignment?.receiver?.wishlist ? <section className="recipient-wishlist"><p className="eyebrow">A FEW IDEAS FROM THEIR WISH LIST</p><p>{assignment.receiver.wishlist}</p></section> : <section className="recipient-wishlist wishlist-empty"><p className="eyebrow">NO WISH LIST ADDED</p><p>Choose something you think they’ll enjoy. It’s the thought that counts.</p></section>}<p className="private-note">Your assignment is only visible in your account.</p></div><figure className="match-image"><img src="/images/jingle-santa-hero.jpg" alt="A wrapped gift ready to give." /></figure></article>}
  </section>;
}

function ParticipantApp({ onLogout }: { onLogout: () => void }) {
  const [status, setStatus] = useState<EventStatus | null>(null);
  const [assignment, setAssignment] = useState<Assignment | null>(null);
  const [busy, setBusy] = useState(false);
  const [savingWishlist, setSavingWishlist] = useState(false);
  const [error, setError] = useState("");
  const [wishlist, setWishlist] = useState("");
  const [wishlistSaved, setWishlistSaved] = useState(false);
  const [wishlistError, setWishlistError] = useState("");
  const refresh = useCallback(async () => {
    const [nextStatus, nextAssignment, ownWishlist] = await Promise.all([
      request<EventStatus>("/api/event/status"), request<Assignment>("/api/assignments/me"), request<{ wishlist: string }>("/api/wishlist/me"),
    ]);
    setStatus(nextStatus);
    setAssignment(nextAssignment);
    setWishlist(ownWishlist.wishlist);
  }, []);
  useEffect(() => { void refresh().catch(() => setError("We couldn’t load the exchange. Please refresh the page.")); }, [refresh]);

  async function reveal() {
    setBusy(true);
    setError("");
    try { await request("/api/assignments/reveal", "POST", {}); await refresh(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Unable to reveal your assignment."); }
    finally { setBusy(false); }
  }
  async function saveWishlist(event: FormEvent) {
    event.preventDefault();
    setWishlistError("");
    setWishlistSaved(false);
    setSavingWishlist(true);
    try { const result = await request<{ wishlist: string }>("/api/wishlist/me", "PUT", { wishlist }); setWishlist(result.wishlist); setWishlistSaved(true); }
    catch (reason) { setWishlistError(reason instanceof Error ? reason.message : "Unable to save your wish list."); }
    finally { setSavingWishlist(false); }
  }

  return <div className="app-shell"><header className="app-header"><Brand /><div className="header-actions"><BudgetTag /><button className="text-button" onClick={onLogout}>Log out</button></div></header>
    <main className="participant-main">
      {!status ? <div className="loading">Loading your exchange…</div> : status.drawCompleted ? <Reveal onReveal={reveal} assignment={assignment} busy={busy} error={error} /> : <WaitingRoom status={status} />}
      <section className="wishlist-panel"><div className="wishlist-copy"><p className="eyebrow">OPTIONAL</p><h2>Add a few gift ideas.</h2><p>Your wish list is private until the draw. Only your assigned giver can see it after revealing their match.</p></div><form onSubmit={saveWishlist} className="wishlist-form"><label htmlFor="wishlist">Your wish list</label><textarea id="wishlist" value={wishlist} onChange={(event) => { setWishlist(event.target.value); setWishlistSaved(false); }} maxLength={1200} placeholder="A favorite snack, a book, cozy socks…" rows={4} /><div className="wishlist-form-bottom"><small>{wishlist.length}/1200 characters</small><button className="button secondary" type="submit" disabled={savingWishlist}>{savingWishlist ? "Saving…" : "Save wish list"}<span aria-hidden="true">↗</span></button></div>{wishlistError && <p className="alert" role="alert">{wishlistError}</p>}{wishlistSaved && <p className="success" role="status">Wish list saved.</p>}</form></section>
    </main>
    <SiteFooter />
  </div>;
}

function AdminLogin({ onLogin }: { onLogin: () => void }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try { await request("/api/admin/login", "POST", { username, password }); onLogin(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Unable to sign in."); }
    finally { setBusy(false); }
  }
  return <main className="admin-login-page"><header className="site-nav"><Brand admin /><a className="host-link" href="/">Back to the exchange</a></header><section className="admin-login-content"><div className="admin-login-intro"><p className="eyebrow">THE HOST DESK</p><h1>Bring the group<br /><em>together.</em></h1><p>Manage sign-ups, see who’s joined, and start the draw when everyone is ready.</p></div><div className="entry-card"><h2>Host sign in</h2><p className="form-description">Use the shared host credentials.</p><form className="form-stack" onSubmit={submit}><label>Username<input value={username} onChange={(event) => setUsername(event.target.value)} autoComplete="username" required /></label><label>Password<input type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" required /></label>{error && <p className="alert" role="alert">{error}</p>}<button className="button primary full" disabled={busy}>{busy ? "Signing in…" : "Open host desk"}<span aria-hidden="true">↗</span></button></form></div></section><SiteFooter admin /></main>;
}

function ParticipantRow({ participant, index, drawCompleted, onDelete, onPasswordReset }: { participant: Dashboard["participants"][number]; index: number; drawCompleted: boolean; onDelete: () => void; onPasswordReset: (password: string) => Promise<void> }) {
  const [editingPassword, setEditingPassword] = useState(false);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  async function submitPassword(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError(""); setSaved(false);
    try { await onPasswordReset(password); setPassword(""); setSaved(true); setEditingPassword(false); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Unable to reset the password."); }
    finally { setBusy(false); }
  }

  return <div className="participant-row-wrap"><div className="person-row"><span className="person-number">{String(index + 1).padStart(2, "0")}</span><span className="person-initial">{participant.firstName.slice(0, 1).toUpperCase()}</span><span className="person-name">{participant.firstName} {participant.lastName}<small>Joined {new Date(participant.registeredAt).toLocaleDateString()}</small></span><div className="participant-actions"><button className="mini-action" type="button" onClick={() => { setEditingPassword(!editingPassword); setError(""); setSaved(false); }} aria-expanded={editingPassword}>Reset password</button><button className="mini-action danger-action" type="button" onClick={onDelete} disabled={drawCompleted} title={drawCompleted ? "Reset the draw before deleting participants" : undefined}>Delete</button></div></div>{editingPassword && <form className="password-reset-form" onSubmit={submitPassword}><label>New password for {participant.firstName}<input type="password" value={password} onChange={(event) => setPassword(event.target.value)} minLength={8} maxLength={128} autoComplete="new-password" placeholder="At least 8 characters" required /></label><button className="button secondary" type="submit" disabled={busy || password.length < 8}>{busy ? "Saving…" : "Set new password"}</button>{error && <p className="alert" role="alert">{error}</p>}</form>}{saved && <p className="inline-success" role="status">Password changed. Their existing sessions have been signed out.</p>}</div>;
}

function AdminDashboard({ onLogout }: { onLogout: () => void }) {
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmAction, setConfirmAction] = useState<{ type: "draw" | "reset-draw" | "reset-event" | "delete-user"; participant?: Dashboard["participants"][number] } | null>(null);
  const refresh = useCallback(async () => setDashboard(await request<Dashboard>("/api/admin/dashboard")), []);
  useEffect(() => { void refresh().catch(() => setError("Unable to load the host dashboard.")); }, [refresh]);
  async function action(path: string, successMessage: string) {
    setBusy(true);
    setError("");
    setNotice("");
    try { await request(path, path.includes("/participants/") ? "DELETE" : "POST", {}); setConfirmAction(null); setNotice(successMessage); await refresh(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "That action could not be completed."); }
    finally { setBusy(false); }
  }
  async function resetParticipantPassword(id: string, password: string) {
    await request(`/api/admin/participants/${encodeURIComponent(id)}/password`, "PUT", { password });
    setNotice("Participant password reset. Their existing sessions were signed out.");
    await refresh();
  }
  const confirmation = confirmAction?.type === "draw" ? { title: "Start the draw?", body: `This assigns all ${dashboard?.participantCount ?? 0} participants and closes registration. The draw can only happen once.`, action: "Yes, draw names", path: "/api/admin/draw", success: "Draw complete. Assignments are ready for everyone." }
    : confirmAction?.type === "reset-draw" ? { title: "Reset the draw?", body: "Everyone keeps their account and wish list, but all matches and reveals are cleared. Registration reopens so you can draw again.", action: "Reset draw", path: "/api/admin/reset-draw", success: "Draw reset. Accounts were kept and registration is open." }
      : confirmAction?.type === "reset-event" ? { title: "Reset the entire event?", body: "This permanently removes every participant account, password, wish list, session, and assignment. Registration reopens. Your host login stays active.", action: "Delete everyone and reset", path: "/api/admin/reset-event", success: "Event reset. All participant data was cleared." }
        : confirmAction?.type === "delete-user" ? { title: `Delete ${confirmAction.participant?.firstName} ${confirmAction.participant?.lastName}?`, body: "This removes their account, wish list, and sessions. Their assignment is removed too. You can’t undo this deletion.", action: "Delete participant", path: `/api/admin/participants/${encodeURIComponent(confirmAction.participant?.id ?? "")}`, success: "Participant deleted." }
          : null;
  return <div className="admin-shell"><header className="app-header"><Brand admin /><div className="header-actions"><span className="host-badge">HOST</span><button className="text-button" onClick={onLogout}>Log out</button></div></header>
    <main className="admin-main"><div className="admin-heading"><div><p className="eyebrow">THE HOST DESK</p><h1>Your exchange.</h1><p>Keep an eye on sign-ups. Draw names when your group is ready.</p></div><BudgetTag /></div>
      {error && <p className="alert" role="alert">{error}</p>}{notice && <p className="success" role="status">{notice}</p>}
      <div className="admin-stat-grid"><article className="admin-stat"><span>PEOPLE JOINED</span><b>{dashboard?.participantCount ?? 0}</b><small>in this exchange</small></article><article className="admin-stat"><span>REGISTRATION</span><b className="status-word">{dashboard?.registrationOpen ? "Open" : "Closed"}</b><small>{dashboard?.registrationOpen ? "People can still join" : "No new accounts can join"}</small></article><article className="admin-stat"><span>DRAW</span><b className="status-word">{dashboard?.drawCompleted ? "Complete" : "Not started"}</b><small>{dashboard?.drawCompleted ? "Assignments are ready" : "Waiting for you"}</small></article></div>
      <div className="admin-content-grid"><section className="admin-card participant-list"><div className="card-heading"><div><p className="eyebrow">THE GROUP</p><h2>Participants</h2></div><span className="count-pill">{dashboard?.participantCount ?? 0}</span></div>
        {dashboard && dashboard.participants.length > 0 ? <div className="people-list">{dashboard.participants.map((person, index) => <ParticipantRow key={person.id} participant={person} index={index} drawCompleted={dashboard.drawCompleted} onDelete={() => setConfirmAction({ type: "delete-user", participant: person })} onPasswordReset={(password) => resetParticipantPassword(person.id, password)} />)}</div> : <div className="empty-state"><span className="empty-mark">✳</span><p>No one has joined yet.</p><small>Share the participant link to get started.</small></div>}
      </section><aside className="admin-controls"><section className="admin-card control-card"><p className="eyebrow">SIGN-UPS</p><h2>{dashboard?.registrationOpen ? "Registration is open." : "Registration is paused."}</h2><p>{dashboard?.registrationOpen ? "Close sign-ups once everyone has joined." : "Reopen sign-ups if the draw has not started."}</p><button className={`button ${dashboard?.registrationOpen ? "secondary" : "primary"} full`} disabled={busy || dashboard?.drawCompleted || !dashboard} onClick={() => void action(`/api/admin/registration/${dashboard?.registrationOpen ? "close" : "open"}`, "Registration settings updated.")}>{dashboard?.registrationOpen ? "Close registration" : "Reopen registration"}</button></section>
      <section className="draw-card"><p className="eyebrow">WHEN EVERYONE’S READY</p><h2>{dashboard?.drawCompleted ? "The draw is complete." : "Start the draw."}</h2><p>{dashboard?.drawCompleted ? "Each participant can now reveal their match." : "Everyone gets one person. Starting the draw closes registration and can’t be undone."}</p><button className="button cream full" disabled={busy || dashboard?.drawCompleted || (dashboard?.participantCount ?? 0) < 2} onClick={() => setConfirmAction({ type: "draw" })}>{dashboard?.drawCompleted ? "Draw complete" : "Review and draw names"}<span aria-hidden="true">↗</span></button>{!dashboard?.drawCompleted && (dashboard?.participantCount ?? 0) < 2 && <small className="draw-help">At least two people must join.</small>}</section></aside></div>
      <section className="event-maintenance"><div><p className="eyebrow">EVENT TOOLS</p><h2>Reset or start fresh.</h2><p>Keep accounts between draws, or remove all participant data when you’re done testing.</p></div><div className="maintenance-actions"><article><h3>Reset draw</h3><p>Clear matches and reveal status. Keep accounts and wish lists, then reopen registration.</p><button className="button secondary" type="button" disabled={busy || !dashboard} onClick={() => setConfirmAction({ type: "reset-draw" })}>Reset draw and reopen</button></article><article className="destructive-tool"><h3>Reset entire event</h3><p>Delete all participant accounts, wish lists, sessions, and assignments. Keep your host login.</p><button className="button danger-button" type="button" disabled={busy || !dashboard} onClick={() => setConfirmAction({ type: "reset-event" })}>Delete everyone and reset</button></article></div></section>
      {confirmation && <div className="modal-backdrop" role="presentation"><div className="confirm-modal" role="dialog" aria-modal="true" aria-labelledby="confirm-title"><p className="eyebrow">{confirmAction?.type === "reset-event" || confirmAction?.type === "delete-user" ? "CONFIRM DELETION" : "FINAL CHECK"}</p><h2 id="confirm-title">{confirmation.title}</h2><p>{confirmation.body}</p>{error && <p className="alert" role="alert">{error}</p>}<div className="modal-actions"><button className="button secondary" onClick={() => setConfirmAction(null)} disabled={busy}>Cancel</button><button className={`button ${confirmAction?.type === "reset-event" || confirmAction?.type === "delete-user" ? "danger-button" : "primary"}`} onClick={() => void action(confirmation.path, confirmation.success)} disabled={busy}>{busy ? "Working…" : confirmation.action}</button></div></div></div>}
    </main><SiteFooter admin /></div>;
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
    try { await request(isAdmin ? "/api/admin/logout" : "/api/auth/logout", "POST", {}); }
    finally { setAuthenticated(false); setKey((value) => value + 1); }
  }
  if (checking) return <div className="loading full-loading">Opening the exchange…</div>;
  if (isAdmin) return authenticated ? <AdminDashboard onLogout={() => void logout()} /> : <AdminLogin onLogin={() => { setAuthenticated(true); setKey((value) => value + 1); }} />;
  return authenticated ? <ParticipantApp onLogout={() => void logout()} /> : <Entry onAuthenticated={() => { setAuthenticated(true); setKey((value) => value + 1); }} />;
}

createRoot(document.getElementById("root")!).render(<React.StrictMode><App /></React.StrictMode>);
