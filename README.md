# PitchCut Standalone

PitchCut is a local-first video editor. Import and join clips, cut dead air, generate on-device English captions with the optional local speech model, use Reel Edit and Auto Build, and export MP4. In Reel Edit, add timed captions manually or use optional on-device speech recognition. Drag, resize and centre titles or captions, then tap them to customise the text, outline or box colour. No account or subscription is required to edit.

The Socials workspace can copy a caption and open Buffer in a new tab. Download your video and upload it yourself; PitchCut does not connect to Buffer or post on your behalf. TikTok Shop remains a roadmap card. Build includes an optional Instagram Downloader for your own authorised Reels. There is no adaptive learning loop.

Hosted PitchCut: https://pitchcut.kobbossai.co.uk/. Choose **Continue as guest** to open the editor, or **Sign up / Sign in** for an optional profile with email verification, a saved caption template and password recovery. Profiles do not sync editor drafts or connect social accounts. See [the web release](site/README.md).

## Run locally

Use Node.js 22+ and Python 3.10+.

```sh
npm ci --ignore-scripts
python restore-review-assets.py
python restore-ffmpeg-assets.py
# Optional: install the pinned local model to enable automatic English captions.
python install-speech-model.py
npm run build
npm run preview -- --host 127.0.0.1
```

Open the loopback address printed by Vite. Model and runtime download scripts verify pinned upstream inputs. Do not commit generated assets; they are not included here. For your own installation, update by pulling and rebuilding from source unless you deliberately configure a public update manifest/channel.

## Optional Instagram Downloader

The public editor remains local-first. In **Build â†’ Instagram Downloader**, you can preview, save the original MP4, open it in Studio, or clear it without modifying a saved copy. There is no shared downloader or posting account.

After building the editor, use your own approved Meta professional Instagram account and **Instagram API with Facebook Login** media-read grant. Set `PITCHCUT_IG_ACCOUNT` (the connected Instagram account ID) and `PITCHCUT_IG_TOKEN` in your local shell or secret store, then run:

```sh
python tools/instagram/serve.py
```

Open the exact loopback address it prints (by default `http://127.0.0.1:4173`). The helper binds only to loopback. Keep the token out of source, browser storage, logs and public hosting; never enter somebody else's credentials. Use **Build**, paste a link to an eligible Reel from your connected account, and press **Download**. If Meta withholds the media URL (for example, some music is licensed), the helper stops rather than bypassing the restriction. It does not remove a watermark already baked into an uploaded file. Ordinary editor use does not require the helper. The public Socials flow remains manual.

Local helper tests: `cd tools/instagram && python -B -m unittest -v`.

## License and coverage

First-party PitchCut Standalone code is under the [MIT License](LICENSE). Third-party code, fonts, model weights and runtimes keep their separate terms; see [notices](NOTICE.md) and the [dependency and asset inventory](THIRD-PARTY-REVIEW.md). This repository contains source only, separate from the privately installed app.

A clean extraction was rebuilt and verified in desktop Chromium. The exact image, model and runtime inputs were checked against pinned hashes. A physical iPhone and installed Windows PWA were not verified; this is source, not a hosted deployment.

[SOURCE-SHA.md](SOURCE-SHA.md) describes the verified source baseline.
