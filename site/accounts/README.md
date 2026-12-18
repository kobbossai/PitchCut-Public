# Optional public profiles

This is the account service used by the public PitchCut landing page. It is separate from the local-first editor and the owner's private workspace. It offers email sign-up and verification, login, password reset, caption preferences and account deletion. It does not provide access to videos, editor drafts, social account connections, or posting.

Run the automated account and email adapter tests with Node.js 24 or newer:

    npm ci --ignore-scripts
    npm test

The tests use disposable data and fake email services. The hosted entry point is production.mjs. It expects a dedicated HTTPS origin, a protected state directory and service-provided credentials for signing and transactional email. Do not commit keys, database files, email tokens or production service secrets. The production startup guards intentionally require the configured PitchCut origin and mail domain; this is not a ready-to-run hosted clone.
