# KobBoss AI PitchCut web release

The hosted landing page is served at the site root and the public editor at /editor/. Copy the versioned icon PNGs from public/icons into the site root icons folder. The hosted editor redirects the two FFmpeg core requests to pinned @ffmpeg/core@0.12.10 files on jsDelivr.

- **Continue as guest** opens the editor directly. No account is required.
- **Sign up / Sign in** opens the optional public profile service at https://accounts.kobbossai.co.uk/. Email verification, password reset and caption preferences are part of this service. Editor drafts and videos remain local to the editor.
- **Owner sign-in** still links to the separate existing private workspace. This repository does not include that service or its credentials.

The public profile source is in [accounts/](accounts/README.md). For the editor build, see the [repository README](../README.md).
