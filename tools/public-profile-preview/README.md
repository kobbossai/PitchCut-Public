# Public PitchCut profile preview (not deployed)

This is deliberately separate from both PitchCut builds. It does not modify the public editor or the private owner app, and has no service credentials, ad/posting access, or external publishing endpoints. Use disposable test details only: profiles and captions are stored in memory and disappear when it stops.

From this folder with Node 24+, install the dependencies, run `npm test`, then `npm start` and open `http://127.0.0.1:4174`. It binds only to loopback and refuses production mode. The normal public editor stays usable without an account.

The preview exercises email/password registration, sign-in, sign-out and separate posting caption templates. Better Auth handles password hashing and cookies. Server-side profile queries use only the signed-in user’s ID. The test covers two independent users, unauthenticated access, signup, login, logout, request origin enforcement, and profile isolation.

## Before launch

- Provision a dedicated public-only authentication service and persistent database, with verified email signup and password recovery. Use HTTPS-only host-scoped cookies, abuse limits, and provide deletion and privacy information. Do not migrate or connect any owner workspace, account, token, job, or storage.
- Add the public account entry beside the editor link only after the service is staged and verified. Keep guest editor access and manual posting available.
- Add approved per-user provider invitations/authorization separately. Store any issued tokens encrypted server-side, scope them to the user and provider, and support disconnect/revocation. Validate one account cannot see another’s channels, posting history, drafts or learning settings. No direct TikTok posting unless the relevant integration is approved for public use.
- A caption template is not Auto Post or a Learning Loop. The existing manual Buffer link remains unchanged. No posts, external messages or test accounts outside this process are created by this preview.
