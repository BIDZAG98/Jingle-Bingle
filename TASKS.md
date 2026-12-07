# Jingle Bingle launch checklist

## Product and participant experience

- [x] Show the €20 gift limit before account creation and throughout the exchange.
- [x] Add an optional private wishlist participants can create or edit after joining.
- [x] Show a recipient's wishlist only to their assigned Secret Santa after reveal.
- [x] Make registration-closed and draw-complete states clear and usable for friends opening the link.
- [x] Review the host flow, account recovery expectations, and first-time instructions.

## Data and security

- [x] Add a database migration for optional wishlists and authenticated wishlist APIs.
- [x] Verify wishlist privacy, input limits, CSRF, session checks, and draw/reveal access in code and regression coverage.
- [x] Ensure the host can manage the event without seeing private wishlists or assignments.

## Verification

- [x] Add or update automated coverage for wishlist access and event lifecycle.
- [ ] Run the project's Vitest suite and standard Vite production build; local execution is blocked by the bundled Node runtime rejecting the installed Rollup native module.
- [x] Build the browser bundle with esbuild plus Tailwind/PostCSS and pass Wrangler's deployment dry run.
- [x] Exercise the real Worker and local D1 through registration, wishlist editing, host dashboard, draw, reveal privacy, and closed registration.
- [x] Verify the live homepage/assets and host login/dashboard/logout without creating production participants.
- [x] Fix the Cloudflare PBKDF2 iteration-limit failure; verify live registration and subsequent login, then remove the isolated test account.
- [x] Run typecheck and lint.
- [ ] Visually inspect the app in a browser; browser access is unavailable in this session.

## Friend-ready launch

- [x] Commit and push the verified changes to `origin/main` (commit `0c1268a`).
- [x] Confirm Cloudflare account, D1 database, and production schema.
- [x] Configure host credentials as Worker secrets without committing them.
- [x] Configure the password-hashing pepper as a Worker secret.
- [x] Deploy the public app and verify its shareable URL and core flows: <https://jingle-bingle.sakochadoian.workers.dev>
- [x] Provide the host link, participant link, temporary host credentials, and a concise friend test script in the completion message.

## Visual and mobile redesign

- [x] Simplify the participant and host copy so each screen explains one clear next step.
- [x] Replace the holiday clip-art look with a calmer editorial layout and stronger type hierarchy.
- [x] Add optimized, self-hosted original holiday photography for the landing and exchange screens.
- [x] Rebuild the registration, waiting room, reveal, wishlist, and host dashboard for phone and desktop layouts.
- [x] Typecheck and lint; build the client bundle, pass Wrangler's deployment dry run, and deploy the redesign.
- [x] Verify the live HTML, styles, script, images, and event status API over HTTP.
- [ ] Visually inspect desktop and mobile layouts in a browser; browser access is unavailable in this session.

## Host management and interaction polish

- [x] Add per-participant deletion with draw-state safeguards and confirmation.
- [x] Add host-set participant password resets and revoke existing participant sessions.
- [x] Add a draw reset that preserves accounts and wish lists, plus a full event reset that clears participant data and reopens registration.
- [x] Add responsive host controls and restrained button, image-hover, and gift-reveal motion with reduced-motion support.
- [x] Typecheck and lint; run host and participant management flows against isolated local Worker/D1; deploy and verify production assets and reset status.
- [ ] Run Vitest; blocked by the local Rollup native module code-signing mismatch.
- [ ] Visually inspect the host tools and animations in a browser; browser access is unavailable in this session.
