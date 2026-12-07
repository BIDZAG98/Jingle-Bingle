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
- [ ] Run tests and production build; local execution is blocked by the bundled Node runtime rejecting the installed Rollup native module.
- [x] Run typecheck and lint.
- [ ] Exercise the app in a browser with a fresh participant account and host account.

## Friend-ready launch

- [ ] Commit and push the verified changes to `origin/main`; automatic review rejected the push because the destination/branch needs explicit approval.
- [ ] Confirm Cloudflare account, D1 database, and deployment configuration; Wrangler currently has no authenticated account in this workspace.
- [ ] Configure host credentials without committing secrets.
- [ ] Deploy the public app and verify its shareable URL and core flows.
- [ ] Give the host link, participant link, temporary host credentials, and a concise friend test script.
