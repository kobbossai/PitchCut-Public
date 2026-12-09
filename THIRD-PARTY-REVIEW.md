# Third-party source and rights review

No third-party runtime or model binaries are in this source archive. Package-lock preserves exact npm provenance/integrity, and vendor-assets.json pins lengths and SHA-256 of optional build inputs, plus a locked npm path for ONNX Runtime loader. Install intentionally and review upstream notices before redistributing any resolved artifact.

- MediaPipe Tasks Vision 1.2.3 and versioned Google Selfie Segmenter float16 v1: included original Apache licence/notice texts. Restoration downloads official npm CDN wrappers/model and verifies exact bytes; applies a narrow optional telemetry suppression on the JS wrapper, verifies the modified hash and preserves the modification notice. No inference changes.
- Manrope upstream Google Fonts commit b31870aff700ab7a1d74fa0c6887d95beb9e0037, exact confirmed; OFL notice retained. npm Manrope and Archivo Black dependencies are separate locked packages; preserve upstream notices.
- onnxruntime-web 1.31.0-dev.20260914-8d85527a0: use locked JS helper and pinned WASM, verify matching runtime and upstream notices. Optional Q8 Whisper Xenova/whisper-tiny.en from Hugging Face pinned commit 79fb389fc764e7c395bd330e9531d9d32ada7049, upstream model card records Apache-2.0. Weights fetched by the user/operator, not shipped.
- FFmpeg core from exact lock, legal compliance for bundled code and ffmpeg-enabled builds must be reviewed for actual distribution (GPL, notices/source offer where applicable). Nothing in this archive relicenses FFmpeg.
- The MIT grant in LICENSE applies to first-party PitchCut Standalone code. It does not grant rights to redistribute separately sourced dependencies, model weights, fonts or runtimes.
