# ITR ₹75 mascot ad (28.4s)

Outputs: `public/videos/itr75-reel-9x16.mp4` (1080×1920) and `public/videos/itr75-feed-4x5.mp4` (1080×1350).

Working source for the ad. It needs downloads that are not committed, so it does not run from this folder as is.

1. `gen.py` – voice takes with Chatterbox multilingual v3 (MIT), reference clip made from `scripts/intro-video/voiceover`.
2. `align.py` – scores takes, aligns the known text with Whisper, writes `timeline.json` and `voice.wav`.
   The shipped `voice.wav` was sped up 1.08x by resampling and placed on this timeline.
3. `up.py`, `cut.py` – upscale `ref.webp` (Real-ESRGAN x2) and cut out the mascot (ISNet).
4. `rig.py`, `mascot.py` – lip-sync, blinks, eyebrows, head and hand; writes `frames/*.webp`.
5. `music.py` – synthesised music and sound effects. 6. `shot.cjs` – renders `reel.html` (`FEED=1` for 4:5).

Fonts: Poppins (OFL), from `@fontsource/poppins`.
