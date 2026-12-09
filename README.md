# PitchCut Standalone

PitchCut is a local-first video editor. Import and join clips, cut dead air, generate on-device English captions with the optional local speech model, use Reel Edit and Auto Build, and export MP4. No PitchCut account or subscription is required.

The Socials workspace can copy a caption and open Buffer in a new tab. Download your video and upload it yourself; PitchCut does not connect to Buffer or post on your behalf. Watermark Removal and TikTok Shop are roadmap cards, not working features. There is no adaptive learning loop.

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

## License and coverage

First-party PitchCut Standalone code is under the [MIT License](LICENSE). Third-party code, fonts, model weights and runtimes keep their separate terms; see [notices](NOTICE.md) and the [dependency and asset inventory](THIRD-PARTY-REVIEW.md). This repository contains source only, separate from the privately installed app.

A clean extraction was rebuilt and verified in desktop Chromium. The exact image, model and runtime inputs were checked against pinned hashes. A physical iPhone and installed Windows PWA were not verified; this is source, not a hosted deployment.

[SOURCE-SHA.md](SOURCE-SHA.md) describes the verified source baseline.
