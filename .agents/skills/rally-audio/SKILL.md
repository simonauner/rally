---
name: rally-audio
description: Match rally-sim's procedural engine, exhaust, limiter and turbo sounds to local recordings. Use for isolating and analysing car audio, synthesising measured events, tuning by ear or rendering standard before/after runs ("motorljud", "smällar", "varvstopp", "turbo-pysch", "standardiserad acceleration").
---

# Match car sounds to recordings

Use the active checkout's `.agents/skills/rally-audio` through either agent. Run commands from the repo root.
Keep all recordings, cuts, renders, measurement logs and listening keys outside Git. Store only synthesis code,
compact acoustic parameters, tools and tests in the repo. No embedded samples, encoded audio or waveform tables.
Respect the requested scope. For an analysis or listening request, leave game code alone.

## Work from the recording

1. Inventory the requested sources. Check the supplied paths and any recording locations in the user's local
   instructions. Ask where to find recordings only if their location is unknown. Exclude earlier game
   exports and duplicates (compare decoded PCM when names differ). For a batch, keep a local row per source
   with the build, time range, event, quality, match and outcome. Account for every clip, including exclusions.
2. Identify the game model in `src/physics/params.ts` and the sound profile in `src/audio.ts`. Check engine,
   cylinders, induction, trim and exhaust. Separate stock, upgraded and competition recordings. Label uncertain
   matches and game recordings as proxies. Use fictional names in the game.
3. Before editing, render the actual baseline, including relevant uncommitted changes. Follow
   [Listening and measurement](references/listening.md) for setup, isolating clips, matched renders,
   blind tests and the standard comparison. Save a baseline for both matched windows and standard runs.
4. Isolate a usable event from each relevant recording. Prefer steady idle, one uninterrupted rev rise or
   pull, or an individual lift, shift, limiter sequence or turbo release. Use the user's timestamps first.
   Mark wind, dyno fans, speech, music, clipping, Doppler and cabin filtering. Skip masked features.
   Check more than one operating point when available.
5. For tuning, use [Synthesis](references/synthesis.md) to choose the smallest appropriate change.
   Render the same windows again through the game. Compare rumble, rasp, harmonics, firing irregularity
   and event timing. Listen in context, especially across launch and throttle changes. Check a second
   passage or build for regressions. Iterate on audible discrepancies and preserve user-approved traits.
6. Verify affected sound tests and type checking. For listening deliverables, use the standard acceleration
   unless the user asks for something else. Report what came from direct measurements, remaining uncertainty,
   which clips were excluded and what was actually heard. If audio playback was unavailable, say so.
   Give local paths to the comparisons. Check Git status and the staged file list before any requested commit.
