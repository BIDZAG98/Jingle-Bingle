# Jingle Bingle

Jingle Bingle is a Secret Santa exchange for friends, family, or a small group. Share the public link, let each person create an account with their name and a temporary password, and draw names when everyone has joined. No email address or email verification is required. Each participant can add an optional private wishlist.

## Features

- Participant registration and login using first name, last name, and password.
- A festive waiting room with the participant count and first names only.
- A separate host dashboard for participant management and registration controls.
- A cryptographically randomized, one-time draw with no self assignments.
- Private assignment reveal, saved to D1 so the same person is shown on later visits.
- An optional participant wishlist, visible only to its owner and their assigned giver after reveal.
- A €20 gift limit shown before registration and in the waiting room and reveal.
- HttpOnly sessions, salted PBKDF2 password hashes, CSRF tokens, login throttling, and server-side authorization.
- A responsive React experience served with the API from one Cloudflare Worker.

## Stack

- React, TypeScript, Vite, Tailwind CSS, and Framer Motion
- Cloudflare Workers, Hono, and D1
- Web Crypto API for password hashing, session tokens, and draw randomness

## Local development

Requirements: Node.js 20.19+ or 22.13+, npm, and Wrangler (installed with the project dependencies).

```sh
npm install
cp .env.example .dev.vars
```

Edit `.dev.vars` and choose a local host username and a long temporary password. This file is ignored by Git.

Initialize the local D1 database and start the Worker:

```sh
npx wrangler d1 migrations apply jingle-bingle --local
npm run dev
```

Open the URL printed by Wrangler, usually `http://localhost:8787`. The `dev` script builds the React app before starting Wrangler; rebuild after frontend changes. For Vite hot reload, run `npm run dev:client` in another terminal and keep the Worker running with `npm run dev:worker`.

The D1 database binding is configured in `wrangler.jsonc`. For a new environment, create a D1 database and replace the database ID with the ID Wrangler returns. Apply migrations locally before development, and remotely before the first deployment if Workers Builds is not applying them for you.

## Tests and checks

```sh
npm test
npm run typecheck
npm run lint
npm run build
```

The tests run in Cloudflare's local Workers runtime with a simulated D1 database and apply the checked-in migrations. They cover normalized duplicate registration, invalid registration, login success and failure, registration closure, expired sessions, admin authorization, a concurrent one-time draw, assignment privacy and persistence, and derangement edge cases.

Passwords are HMAC-peppered with a Worker secret, then hashed with PBKDF2-SHA-256 at 100,000 iterations and a unique 16-byte salt. Cloudflare Workers currently rejects PBKDF2 counts above 100,000. The separate pepper means a D1-only leak is insufficient for offline password guessing. Use unique temporary participant passwords and configure `AUTH_PEPPER` as a Worker secret.

## Cloudflare deployment

1. The Cloudflare D1 database `jingle-bingle` is configured in `wrangler.jsonc` with the supplied database ID. If you replace the database, update that ID there.
2. Configure the host credentials as Worker secrets. Use a unique password that is not used for a personal account:

   ```sh
   npx wrangler secret put ADMIN_USERNAME
   npx wrangler secret put ADMIN_PASSWORD
   npx wrangler secret put AUTH_PEPPER
   ```

3. Apply the database migrations to the production database, then build and deploy the app:

   ```sh
   npx wrangler d1 migrations apply jingle-bingle --remote
   npm run deploy
   ```

The Worker serves both the built frontend and the `/api/*` routes. Cloudflare assigns the project a `workers.dev` URL. Do not commit `.dev.vars`, production secrets, or real credentials.

## GitHub and Cloudflare Workers Builds

The Cloudflare Workers Builds project is connected to this repository's `main` branch. Its build command is `npm run build`; its deploy command applies remote D1 migrations and then runs `npx wrangler deploy`. The D1 binding is declared in `wrangler.jsonc`. Configure `ADMIN_USERNAME`, `ADMIN_PASSWORD`, and `AUTH_PEPPER` as Worker secrets before hosting an exchange.

## Hosting a friend exchange

1. Open the public Workers URL and share it with the group.
2. Ask every participant to create an account with their first and last name and a temporary password of at least 8 characters. No email address or verification is needed. There is no password reset, so each person should save the temporary password they choose.
3. Participants can add or change a wishlist in their signed-in exchange page. It is optional and is only shared with their assigned giver after the giver opens the reveal.
4. Visit `/admin`, sign in with the host credentials, check the participant list, and choose **Draw the names** when the group is ready. This closes registration and cannot be undone.
5. Participants return to the same public link and open their assignment. Each person sees only their own recipient and that recipient's optional wishlist.

The same deployment serves the participant link and `/admin` host page. Do not send the host credentials to the group.

## Live friend test deployment

- Participant link: <https://jingle-bingle.sakochadoian.workers.dev>
- Host sign-in: <https://jingle-bingle.sakochadoian.workers.dev/admin>

The current test exchange is open and has no participant accounts yet. Host credentials are stored as Cloudflare Worker secrets and must not be added to this repository.

## API overview

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `POST` | `/api/auth/register` | Register and start a participant session |
| `POST` | `/api/auth/login` | Start a participant session |
| `POST` | `/api/auth/logout` | End the participant session |
| `GET` | `/api/auth/me` | Check the current participant session |
| `GET` | `/api/event/status` | Read event state and participant count |
| `GET` | `/api/participants/public` | Read first names for the waiting room |
| `GET` | `/api/assignments/me` | Read only the current participant's reveal state |
| `POST` | `/api/assignments/reveal` | Reveal and persist the current participant's assignment |
| `GET` | `/api/wishlist/me` | Read the current participant's wishlist |
| `PUT` | `/api/wishlist/me` | Save or clear the current participant's wishlist |
| `POST` | `/api/admin/login` | Start a host session |
| `POST` | `/api/admin/logout` | End the host session |
| `GET` | `/api/admin/dashboard` | Read host dashboard and participant list |
| `POST` | `/api/admin/registration/open` | Open registration |
| `POST` | `/api/admin/registration/close` | Close registration |
| `POST` | `/api/admin/draw` | Complete the draw once |

All state-changing API requests require the double-submit CSRF token returned by `GET /api/auth/csrf`. Session cookies are HttpOnly and scoped to the app.

## Database

The D1 schema is versioned in `migrations/`. It enforces unique normalized participant names, one assignment per giver and receiver, and no self assignments. Draw writes run in one D1 batch, while a database claim serializes concurrent draw requests and closes registration before participants are loaded.

## License

No license has been specified yet.
