# Public PitchCut profile preview (not deployed)

This candidate is deliberately separate from both PitchCut builds. It has a local preview and an explicitly configured hosted mode. It does not modify the public editor or the private owner app, and has no service credentials, ad/posting access, or external publishing endpoints. Use disposable test details only: profiles and captions are stored in memory and disappear when it stops.

From this folder with Node 24+, run `npm ci --ignore-scripts`, run `npm test`, then `npm start` and open `http://127.0.0.1:4174`. The preview binds only to loopback and will not start in production mode without explicit deployment configuration. The normal public editor stays usable without an account.

The preview exercises email/password registration, sign-in, sign-out and separate posting caption templates. Better Auth handles password hashing and cookies. Server-side profile queries use only the signed-in user’s ID. The test covers two independent users, unauthenticated access, signup, login, logout, request origin enforcement, and profile isolation.

## Before launch

- Provision a dedicated public-only authentication service and persistent database, with verified email signup and password recovery. Use HTTPS-only host-scoped cookies, abuse limits, and provide deletion and privacy information. Do not migrate or connect any owner workspace, account, token, job, or storage.
- Add the public account entry beside the editor link only after the service is staged and verified. Keep guest editor access and manual posting available.
- Add approved per-user provider invitations/authorization separately. Store any issued tokens encrypted server-side, scope them to the user and provider, and support disconnect/revocation. Validate one account cannot see another’s channels, posting history, drafts or learning settings. No direct TikTok posting unless the relevant integration is approved for public use.
- A caption template is not Auto Post or a Learning Loop. The existing manual Buffer link remains unchanged. No posts, external messages or test accounts outside this process are created by this preview.

## Isolated hosting candidate

The exported server factory accepts `deployment: {origin, dbPath, authSecret, sendMail, buffer?}`. Do not run the programme on an existing owner hostname or with an existing owner database. Set the exact HTTPS public account origin, a fresh persistent SQLite path in a directory owned only by its service user, and a random 32-byte hex auth secret. Bind the HTTP server to loopback behind TLS, preserve the Host header, restrict request logs from including query strings or bodies, and configure per-IP rate limiting at the proxy. The built-in limiter treats proxy requests as one source deliberately; no arbitrary browser-supplied forwarding header is trusted. Set up backups/recovery and deletion before enabling sign-up.

The `sendMail({type,to,url})` hook is required for hosted mode; wire it to an authorised transactional transport only. Verification and recovery are enabled only with this hook. No email provider, secrets or mail are provisioned by this candidate. Verify email delivery and the full iOS/desktop account flow in a preview before linking on the public landing.

### Buffer OAuth

[Buffer recommends a third-party OAuth app for multi-user products](https://developers.buffer.com/guides/building-apps.html), not collecting users’ personal API keys. Register a separate public app with an accessible privacy policy and an exact HTTPS redirect URL of the new public account origin plus `/api/buffer/callback`. Configure `buffer: {clientId, secret}` with that public client ID and a **separate** random 32-byte hex storage-encryption key. The candidate asks for `account:read` only, uses PKCE and one-time state bound to the same login session, and shows only the user’s own Buffer organisations. It stores the short-lived token encrypted on the server and has no posting or refresh functionality. Disconnect removes local access; users can also revoke the grant at Buffer. Add a dedicated provider grant and `posts:write`/media scopes only when actual scheduled video flow, queue handling and outgoing authorisation are ready. Nothing uses PitchCut’s separate direct TikTok integration.

### What the account service stores

It stores the account display name, verified email, password hash (never plaintext), sign-in sessions, short-lived verification/reset records, and optional posting caption template. Connecting Buffer adds short-lived consent state/PKCE data (five-minute expiry) and the encrypted short-lived Buffer token; disconnect deletes the local token and state. The preview's storage is cleared on exit. Hosted storage retention, deletion, session/verification cleanup and backup policies must be decided before launch. Clips, exports and editor files are not uploaded to this account service; the guest editor continues to handle them separately. This is groundwork for a launch privacy notice, not an assertion that production already processes this data.

## Owner-only acceptance preview

`owner-preview.mjs` is an acceptance harness, not the public deployment. Configure `PITCHCUT_PREVIEW_ORIGIN` (the exact dedicated HTTPS preview address), `PITCHCUT_PREVIEW_OWNER` (allowlisted Tailscale login), `PITCHCUT_PREVIEW_STATE` (separate service-owned directory), and `PITCHCUT_PREVIEW_PORT` (unoccupied loopback port). Run it behind tailnet-only Tailscale Serve, never Funnel. The endpoint accepts only that owner’s trusted Serve identity header and discards unrelated cookies; the backend binds to loopback. Do not add owner/preview credentials to version control. Stop or remove only the dedicated preview listener when it is no longer needed.

Use an email ending in `@example.invalid` and a made-up password. The test inbox displays verification and reset links to the owner and holds up to 20 notices for an hour in process memory; restart empties the inbox but leaves test accounts in the isolated SQLite database. Real addresses are rejected and no email leaves the process. Buffer is disabled. Browser signup, email confirmation, sign-in/out, template storage and password reset can be exercised from a phone with its owner Tailscale account connected.

### Optional real email acceptance testing

`resend-mail.mjs` implements Resend’s transactional send API for a future approved acceptance run. It is not used by the owner-only preview and fails closed unless explicitly enabled in real-transactional mode. It requires a dedicated sending-only API key, verified sender address/domain, exact account origin, and one specifically authorised test recipient. Set these via the host’s secret configuration, not source control. The adapter validates the allowed verification/reset link path and uses stable idempotency keys. The supplied test mocks the provider entirely; it sends no real mail. Register and verify the dedicated sender first, and run any real delivery test only after approval of the destination and message. Do not switch the test inbox to real mail.
