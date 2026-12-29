# Listening and measurement

## Local setup

Use the checkout's Node dependencies, FFmpeg on PATH, Python with NumPy and SciPy, and Playwright with
Chromium. Reuse an existing installation when possible. Keep optional dependencies outside the checkout.
Set `CHROMIUM_PATH` only for an alternative executable. From the repo root, in one shell, start with

```sh
work=$(mktemp -d)
lab=.agents/skills/rally-audio/scripts/audio.py
py=python3
```

If the analysis or browser dependencies are missing, install the missing set locally.

```sh
python3 -m venv "$work/venv"
py="$work/venv/bin/python"
"$py" -m pip install numpy scipy
npm install --prefix "$work/browser" playwright
export NODE_PATH="$work/browser/node_modules"
"$work/browser/node_modules/.bin/playwright" install chromium
```

## Baseline and final comparison

Use the same renderer, car, exhaust setting, browser and listening view on both sides. Capture the first
run before editing. For an explicitly requested older revision, point `--root` at a separate checkout with
dependencies. Keep the current working tree intact.

```sh
car='Hoshi 2.0 4WD'
node tools/acceleration.mjs --out "$work/before" --loud 0.3 "$car"
# After tuning and checking the matched passages
node tools/acceleration.mjs --out "$work/after" --loud 0.3 "$car"
"$py" "$lab" pair "$work/before" "$work/after" "$work/AB"
```

Omit `--loud` for stock. Read the profile's `free.loud` for the calibrated exhaust blend. For a batch,
replace the car and loudness arguments with `--references` on both runs. Check that list against the
requested vehicles and render additional models by exact name. With no arguments the default is a subset.
Use fresh directories. The renderer reuses filenames.

Each standard take is a scripted, 48 kHz stereo run with the game's audio graph and gearing.
It measures sound, not acceleration performance. The sequence is

| Seconds | Action |
| --- | --- |
| 0–2 | Idle |
| 2–2.4 | Rev up on the line |
| 2.4–4.4 | Hold full throttle against the limiter for two seconds |
| 4.4–7 | Launch in first and accelerate to the limiter |
| 7–10 | Shift into second and accelerate to the limiter |
| 10–12 | Shift into third and accelerate to 1,000 rpm below the limiter |
| 12–14 | Release throttle for two seconds |
| 14–17 | Full throttle in third to the limiter |
| 17–21 | Shift into fourth and accelerate to the limiter |
| 21–22 | Shift into fifth |

`pair` joins identically named runs without changing levels. The 45 s result has the original at 0:00,
silence at 0:22 and the revision at 0:23. When providing a listening page, switching versions should
preserve the position within the run. Keep reference recordings and blind tests separate from delivery.

## Match a real passage

The upgraded Hoshi example below uses an existing local recording. Replace the source, time, duration,
firing frequencies and car for the current case. Use fresh output names for each window.

```sh
src="$HOME/Documents/rally/celica-hoshi/exhaust-stock-vs-comparison.wav"
"$py" "$lab" inspect "$src" "$work/ref.wav" --start 161.8 --duration 2.30
"$py" "$lab" trace "$work/rpm.json" --duration 2.30 --cylinders 4 --hz 88 100 122 134
node tools/acceleration.mjs --out "$work/match-before" --trace "$work/rpm.json" --loud 0.3 "$car"
# Repeat after changes with the identical trace
node tools/acceleration.mjs --out "$work/match-after" --trace "$work/rpm.json" --loud 0.3 "$car"
```

- `inspect` saves mono at 32 kHz, lists peaks every 100 ms and flags possible high-frequency attacks.
  Work in short windows. Follow a continuous firing ridge with supporting harmonics. The strongest peak
  can be a harmonic. Check half and double candidates against idle, limiter, engine type and audible pitch.
- For a four-stroke, estimate `rpm = firing_Hz * 120 / cylinders`. Use evenly spaced anchors from the start
  through the end. Use one frequency and `--pedal 0` for steady idle. Select durations in 20 ms steps,
  at least 0.30 s and preferably several seconds. Mark inferred RPM and load as estimates.
- Each JSON row is `[rpm, pedal]` at 50 Hz. Edit the pedal column for a lift. The renderer plays third gear
  with a hidden 0.5 s warmup. Use this for timbre and load. Evaluate start-line logic, gear changes and
  limiter behaviour separately in the standard run.

## Blind listening and diagnostics

```sh
before="$work/match-before/Hoshi-2-0-4WD-sport-trace.wav"
after="$work/match-after/Hoshi-2-0-4WD-sport-trace.wav"
"$py" "$lab" compare "$work/rpm.json" "$work/ref.wav" "$before" "$after" --cylinders 4 --blind "$work/test.wav"
# Listen and log preference or tie before opening test.key.json and running the measurements
"$py" "$lab" compare "$work/rpm.json" "$work/ref.wav" "$before" "$after" --cylinders 4
```

The blind WAV plays the reference then two randomised takes with equal RMS, short fades and gaps.
The key lists A then B. Listen for pitch tracking, low-end weight, rasp, individual pulses, unnatural
repetition, clicks and transitions. Repeat uncertain choices with another passage. Also check the
unadjusted stereo runs for mix level, clipping, turbo dominance and continuity into first gear.

`compare` expects identical lengths and prints one column per file. Interpret these as diagnostics.

- Rumble (35–120 Hz), mid (700–1600) and rasp (1600–5200) are median dB relative to 60–700 Hz.
  Wind can inflate rumble and fans can inflate rasp.
- Crank, energy between the firing frequency and its second harmonic, H2 and H3 are relative to firing
  energy. The 200 ms windows smear rapid sweeps. Disregard ratios with weak or unresolved firing peaks.
- Low and rasp change are median absolute level steps in dB over 40 ms and 10 ms respectively.
  Cycle correlation compares adjacent two-revolution waveforms with small phase offsets. High values
  can indicate overly regular synthesis. Noise and incorrect RPM reduce correlation too.

Keep the individual differences and listening notes. A single realism percentage hides conflicting
signals. Give the user's listening preferences priority when the measurements disagree.
