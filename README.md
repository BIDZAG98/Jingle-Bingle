# Jingle Bingle

Jingle Bingle is a private Secret Santa exchange for friends, family, or a small group. Participants join with their name and a temporary password, wait for the host to make the draw, then privately reveal their assigned person.

This is a gift exchange app. It does not include wishlists, shopping, or gift recommendations.

## Features

- Participant registration and login using first name, last name, and password.
- A festive waiting room with the participant count and first names only.
- A separate host dashboard for participant management and registration controls.
- A cryptographically randomized, one-time draw with no self assignments.
- Private assignment reveal, saved to D1 so the same person is shown on later visits.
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

The D1 database ID in `wrangler.jsonc` is a local placeholder. Create a D1 database for production and replace it with the ID Wrangler returns.

## Tests and checks

```sh
npm test
npm run typecheck
npm run lint
npm run build
```

The tests run in Cloudflare's local Workers runtime with a simulated D1 database and apply the checked-in migrations. They cover normalized duplicate registration, invalid registration, login success and failure, registration closure, expired sessions, admin authorization, a concurrent one-time draw, assignment privacy and persistence, and derangement edge cases.

PBKDF2 uses SHA-256 with 600,000 iterations and a unique 16-byte salt. The integration suite times registration in Cloudflare's local `workerd` runtime as a smoke check. Measure it again against the target Workers plan and expected login volume before opening the exchange; local tests cannot benchmark a deployed account's CPU and request limits.

## Cloudflare deployment

1. The Cloudflare D1 database `jingle-bingle` is configured in `wrangler.jsonc` with the supplied database ID. If you replace the database, update that ID there.
2. Apply the migration remotely:

   ```sh
   npx wrangler d1 migrations apply jingle-bingle --remote
   ```

3. Configure the host credentials as Worker secrets. Use a unique password that is not used for a personal account:

   ```sh
   npx wrangler secret put ADMIN_USERNAME
   npx wrangler secret put ADMIN_PASSWORD
   ```

4. Build and deploy the app:

   ```sh
   npm run deploy
   ```

The Worker serves both the built frontend and the `/api/*` routes. Cloudflare assigns the project a `workers.dev` URL. Do not commit `.dev.vars`, production secrets, or real credentials.

## GitHub and Cloudflare Workers Builds

Push this repository to GitHub, then create a Workers Builds project in the Cloudflare dashboard and connect the repository. Set the build command to `npm run build` and the deploy command to `npx wrangler deploy`. Configure the D1 database binding from `wrangler.jsonc` and set `ADMIN_USERNAME` and `ADMIN_PASSWORD` as Worker secrets in Cloudflare. Apply D1 migrations as a release step before serving the app.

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
