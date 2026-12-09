# Source identity

The authoritative file inventory is SOURCE-MANIFEST.json. It records each shipped file’s exact byte count and SHA-256, excluding the manifest itself. Verify without line-ending normalization. Git records the source tree identity as well as the commit ID.

No generated runtime binaries, model weights, test media, account data, or earlier private Git history are included.
