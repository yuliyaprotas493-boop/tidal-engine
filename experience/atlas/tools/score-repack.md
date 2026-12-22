# Two original scores, smaller without transcoding

The player, crossfade, loop boundaries, filenames and optional offline sidecar are unchanged. Both files are still the same original 48 kHz stereo Vorbis recordings. No loading of music on first paint and no runtime dependency were introduced by this change.

| Original arrangement | Before | After | Saved | Duration / frames at 48 kHz |
|---|---:|---:|---:|---|
| `bgm-escort-v3.ogg` | 1,789,090 B | 1,732,363 B | 56,727 B | 120 seconds / 5,760,000 |
| `bgm-sunshine-loop.ogg` | 1,535,316 B | 1,521,667 B | 13,649 B | 66.206917 seconds / 3,177,932 |

Saved **70,376 B (2.12%)** combined. [OptiVorbis v0.3.2](https://github.com/OptiVorbis/OptiVorbis/releases/tag/v0.3.2) optimizes the entropy codebooks, not the music. Reproduction on copies: `optivorbis --vendor_string_action=copy --comment_fields_action=copy --remuxer_option=randomize_stream_serials=false original.ogg output.ogg`. Then restore the original ~1 s seek-page cadence: `ffmpeg -i output.ogg -c:a copy -page_duration 1000000 -map_metadata 0 final.ogg`. The original encoder comment is retained; the Ogg muxer vendor tag and container serial may differ. In browser testing the default large-page repack alone changed the reported length after seeking to the end; the one-second pages preserved original end seeking on both tracks. No extra compression tool is shipped to players.

To verify, run `python experience/atlas/tools/verify_score.py` from a full-history checkout with FFmpeg compiled with libvorbis. For a shallow checkout, pass `--original-dir DIR` containing the two original files (pre-change versions also stored in the immutable Git blobs listed in the verifier). Both the native FFmpeg and Xiph libvorbis decoders must agree **with their own original** on the SHA-256 of the entire unrounded float PCM stream. This includes every transient and the loop seam. Different decoders need not agree with each other on floating-point rounding. Original baselines: −17.9/−18.1 LUFS (escort/sunshine). An actual Opus 96k trial was smaller but changed the PCM and endpoint samples; no lossy candidate is shipped. This is not a claim based on a subjective listening test.

Recovery: restore those two immutable original blobs at the same paths, or revert the score-only pull request. Keep private data and public score assets separate.
