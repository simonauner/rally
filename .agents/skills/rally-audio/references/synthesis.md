# Translating measurements into rally-sim sound

## Engine and exhaust

- Start at `ENGINE_SOUND` in `src/audio.ts`. Harmonic index `k` means `k * rpm / 120` Hz. On an
  evenly firing four-stroke, the firing index equals cylinder count. Preserve distinctive intermediate
  orders and the balance of weak and strong pulses. Check the rendered spectrum after filtering,
  drive and saturation before increasing harmonic coefficients.
- Use the idle profile for idle-only features. Its influence fades over 800 rpm above idle.
  Check `free`, `loud`, any cam transition and `src/upgradeSound.ts` before changing the base engine.
  Verify both ends and a partial upgrade. Check other users of a shared profile.
- For too much regularity, examine per-firing variation in `src/firingSound.ts`. For a mismatch in
  body or rasp that tracks load and speed, inspect `src/exhaustResonance.ts` and filtered noise in
  `src/audio.ts`. Preserve the same engine through revving, launch and acceleration. A separate
  fixed-pitch loop dropping out at launch can sound metallic and disconnected.

## Individual pops, overrun and limiter

With the variables from [Listening and measurement](listening.md), try an existing shift event.

```sh
group="$HOME/Documents/rally/celica-hoshi/grp-a.wav"
"$py" "$lab" inspect "$group" "$work/shift.wav" --start 143 --duration 0.80
"$py" "$lab" hit "$group" --start 143.368
```

1. Listen around each candidate. Inspect the waveform at the original rate for the exact onset.
   The 4 ms detector marks peaks and can merge double cracks. Separate shift, lift, pre-launch
   and unrelated impacts by the surrounding throttle, RPM and gear change.
2. `hit` measures the first 22 ms in octave bands from 100 to 6400 Hz. Review the 5 ms envelope,
   decay towards −20 dB, secondary attacks, echo and gaps. If a running engine hides the tail,
   use the early slope and neighbouring events to bound decay. Label estimates. The raw dBFS
   readings include background and microphone response. Preserve relative levels across the set
   and calibrate the overall level against the in-game engine.
3. Use `strike`, seeded noise and `finish` in `src/exhaustSynthesis.ts`. See `src/hoshiExhaust.ts`
   for seven damped bands, attack offsets and echo. Keep measured variation within each event
   family. Check soft clipping, silent endpoints, playback overlap and the scheduling rules in
   `src/exhaustPops.ts`. Listen for a sharp crack, low thump and decay in the full mix.
4. For limiter chatter, extract a sequence of gaps and relative accents. Drive the running engine
   with `limiterCuts` and add only supported transients. See `src/limiterSound.ts` and start-line
   handling in `src/audio.ts`. Check the loop seam, pedal release, launch and normal shifts.
   Avoid retriggering overrun effects on each fuel cut.

## Turbo and release

Separate continuous spool under boost from a short pressure release or a train of chirps.
Measure onset after lift, sweep direction, frequency range, pulse spacing and noise decay.
Inspect `src/brennerFlutter.ts` for synthesis and `src/turboFlutter.ts` for triggering.
Check low boost, full boost, limiter, shifts and immediate throttle reapplication. A steady narrow
whistle can obscure the engine even when the peak level is safe.

## Verification

Run the tests relevant to the change. Add focused regression cases for new synthesis or trigger
behaviour, including finite values, gain bounds, distinct events and transitions. For a broad pass use

```sh
npm run typecheck
for test in tests/*Sound.test.ts tests/{turboFlutter,exhaustPops,hoshiExhaust,rallyEffects,exhaustResonance}.test.ts
do
  node --import tsx "$test" || exit 1
done
```

Check the actual Web Audio render as well. Allow small rounding differences between browser runs.
Compare timing, peak levels and waveform differences before attributing a change to the synthesis.
