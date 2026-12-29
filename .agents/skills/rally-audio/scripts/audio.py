"""Local rally-sim measurements. Run from the repository root with --help."""
import argparse
import json
from pathlib import Path
import secrets
import subprocess
import wave

import numpy as np
from numpy.lib.stride_tricks import sliding_window_view
from scipy.io import wavfile
from scipy.signal import butter, find_peaks, sosfilt


def decode(path, rate, start=0, duration=None):
    cmd = ["ffmpeg", "-v", "error", "-nostdin", "-ss", str(start), "-i", str(path)]
    if duration is not None:
        cmd.extend(["-t", str(duration)])
    cmd.extend(["-vn", "-ac", "1", "-ar", str(rate), "-f", "f32le", "-"])
    x = np.frombuffer(subprocess.check_output(cmd), dtype="<f4").astype(float)
    if duration and abs(len(x) - round(duration * rate)) > 1:
        raise ValueError(f"{path} does not cover the requested window")
    if not len(x) or not np.isfinite(x).all() or not np.any(x):
        raise ValueError(f"Empty, silent or invalid audio in {path}")
    return x


def db(power):
    return 10 * np.log10(np.maximum(power, 1e-14))


def band(x, lo, hi, rate=16000):
    return sosfilt(butter(3, [lo, hi], fs=rate, btype="bandpass", output="sos"), x)


def levels(x, size):
    return db(np.mean(x[:len(x) // size * size].reshape(-1, size) ** 2, axis=1))


def inspect(args):
    """Report low spectral peaks and high-frequency attacks on the source timeline."""
    if args.duration < .20:
        raise ValueError("Spectral inspection needs at least 200 ms")
    x = decode(args.source, 32000, args.start, args.duration)
    wavfile.write(args.out, 32000, x.astype("f"))
    print("seconds   strongest peaks below 1 kHz (Hz)")
    for i, frame in enumerate(sliding_window_view(x, 6400)[::3200]):
        power = abs(np.fft.rfft(frame * np.hanning(6400), 32000)) ** 2
        peaks = find_peaks(power[:1000], distance=8)[0]
        top = sorted(peaks[peaks >= 18], key=power.__getitem__, reverse=True)[:6]
        print(f"{args.start + 0.1 * (i + 1):8.3f}", *top)
    env = levels(band(x, 1200, 8000, 32000), 128)
    ids = find_peaks(env, prominence=10, distance=9, height=env.max() - 24)[0]
    print("Possible attacks (seconds, verify by ear)")
    print(" ".join(f"{args.start + i * .004:.3f}" for i in ids))


def hit(args):
    x = decode(args.source, 32000, args.start, .20)
    octave = []
    for hz in [100, 200, 400, 800, 1600, 3200, 6400]:
        y = band(x, hz / np.sqrt(2), hz * np.sqrt(2), 32000)
        octave.append(round(db(np.mean(y[:22 * 32] ** 2))))
    env = levels(band(x, 800, 8000, 32000), 5 * 32)
    peak = np.argmax(env[:5])
    # Require headroom above the late engine bed and two consecutive quiet bins.
    quiet = env[peak:] <= env[peak] - 20
    drops = np.flatnonzero(quiet[:-1] & quiet[1:]) if env[peak] - np.median(env[-10:]) >= 23 else []
    print("Attack dBFS (100 to 6400 Hz)", octave)
    print("First 20 dB drop after peak (ms)", int(drops[0]) * 5 if len(drops) else "unresolved")
    print("800–8000 Hz level every 5 ms (dBFS)", *np.rint(env).astype(int))


def trace(args):
    rate = 50
    frames = round(args.duration * rate)
    if (frames < 15 or abs(frames / rate - args.duration) > 1e-6 or
            not 0 <= args.pedal <= 1 or
            not all(np.isfinite(hz) and hz > 0 for hz in args.hz)):
        raise ValueError("Use ≥0.30 s in 20 ms steps, positive Hz and cylinders, and pedal 0–1")
    anchors = np.linspace(0, frames, len(args.hz))
    rpm = np.interp(np.arange(frames), anchors, args.hz) * 120 / args.cylinders
    print(f"Estimated range {min(rpm):.0f}–{max(rpm):.0f} rpm")
    args.out.write_text(json.dumps([[round(r, 2), args.pedal] for r in rpm]))


def metrics(x, rpm, cylinders):
    # 200 ms Hann windows every 40 ms, 2 Hz bins. Frequencies follow the RPM trace.
    frames = sliding_window_view(x, 3200)[::640]
    power = abs(np.fft.rfft(frames * np.hanning(3200), 8000)) ** 2
    hz = np.arange(power.shape[1]) * 2
    cycle = rpm[5::2][:len(frames)] / 120

    def energy(lo, hi):
        return power[:, (hz >= lo) & (hz < hi)].sum(axis=1)

    def order(k):
        f = cycle[:, None] * k
        return (power * (abs(hz - f) < np.maximum(7, .039 * f))).sum(axis=1)

    def relative(a, b):
        return np.median(db(a) - db(b))

    def change(lo, hi, size):
        return np.median(abs(np.diff(levels(band(x, lo, hi), size))))

    # Compare successive two-revolution cycles with a little phase tolerance.
    speed = np.interp(np.arange(len(x)) / 16000, np.arange(len(rpm)) / 50, rpm)
    phase = np.cumsum(speed / (120 * 16000))
    cycles = np.interp(np.arange(1, np.floor(phase[-1]), 1/128), phase, band(x, 50, 1200)).reshape(-1, 128)
    if len(cycles) < 2:
        raise ValueError("Need at least three engine cycles, use a longer window")
    cycles /= np.maximum(np.linalg.norm(cycles, axis=1, keepdims=True), 1e-12)
    similarity = [(cycles[:-1] * np.roll(cycles[1:], shift, axis=1)).sum(axis=1)
                  for shift in range(-6, 7)]
    core = energy(60, 700)
    firing = order(cylinders)
    between = sum(order(k) for k in range(cylinders + 1, 2 * cylinders))
    return {
        "rumble": relative(energy(35, 120), core),
        "mid": relative(energy(700, 1600), core),
        "rasp": relative(energy(1600, 5200), core),
        "crank": relative(order(2), firing),
        "between": relative(between, firing),
        "H2": relative(order(2 * cylinders), firing),
        "H3": relative(order(3 * cylinders), firing),
        "low change": change(60, 750, 640),
        "rasp change": change(1400, 5400, 160),
        "cycle corr": np.median(np.max(similarity, axis=0)),
    }


def compare(args):
    rpm = np.asarray(json.loads(args.trace.read_text()), float)[:, 0]
    paths = [args.reference, *args.takes]
    clips = [decode(p, 16000) for p in paths]
    if len(rpm) < 15 or any(len(x) != len(rpm) * 320 for x in clips):
        raise ValueError("All windows must match the trace length exactly and cover ≥0.30 s")
    if args.blind:
        if len(args.takes) != 2:
            raise ValueError("Blind playback requires two takes")
        order = [1, 2]
        secrets.SystemRandom().shuffle(order)
        parts = []
        for i in [0, *order]:
            y = clips[i] / np.sqrt(np.mean(clips[i] ** 2))
            y[:320] *= np.linspace(0, 1, 320)
            y[-320:] *= np.linspace(1, 0, 320)
            parts.extend([y, np.zeros(4000)])
        mix = np.concatenate(parts)
        wavfile.write(args.blind, 16000, (mix * 31000 / max(abs(mix))).astype("<i2"))
        args.blind.with_suffix(".key.json").write_text(json.dumps([str(paths[i]) for i in order]))
        return
    results = [metrics(x, rpm, args.cylinders) for x in clips]
    print("Metric", *map(str, paths), sep="\t")
    for key in results[0]:
        print(key, *(f"{row[key]:.2f}" for row in results), sep="\t")


def pair(args):
    files = sorted(args.before.glob("*.wav"))
    if not files or [p.name for p in files] != sorted(p.name for p in args.after.glob("*.wav")):
        raise ValueError("Use matching, non-empty folders of standard renders")
    args.out.mkdir(parents=True, exist_ok=True)
    for path in files:
        chunks = []
        for src in [path, args.after / path.name]:
            with wave.open(str(src)) as f:
                if f.getparams()[:4] != (2, 2, 48000, 22 * 48000) or src.name.endswith("-trace.wav"):
                    raise ValueError(f"Expected a standard 22 s stereo run in {src}")
                chunks.append(f.readframes(f.getnframes()))
        dest = args.out / path.name
        with dest.open("xb") as stream, wave.open(stream, "wb") as out:
            out.setparams((2, 2, 48000, 0, "NONE", ""))
            out.writeframes(chunks[0] + bytes(48000 * 4) + chunks[1])
        print(dest)


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    commands = cli.add_subparsers(required=True)

    def command(fn, help_text, *paths):
        p = commands.add_parser(fn.__name__, help=help_text)
        p.set_defaults(run=fn)
        for key in paths:
            p.add_argument(key, type=Path)
        return p

    scan = command(inspect, "isolate a window and list peaks and attacks", "source", "out")
    strike = command(hit, "measure a verified onset and 200 ms tail", "source")
    rpm = command(trace, "convert evenly spaced firing Hz anchors to 50 Hz controls", "out")
    check = command(compare, "measure matched takes or prepare a blind test", "trace", "reference")
    command(pair, "combine two directories of standard runs", "before", "after", "out")
    for p in [scan, strike]:
        p.add_argument("--start", type=float, required=True, help="seconds from source start")
    for p in [scan, rpm]:
        p.add_argument("--duration", type=float, required=True, help="seconds")
    for p in [rpm, check]:
        p.add_argument("--cylinders", type=int, required=True)
    rpm.add_argument("--hz", type=float, nargs="+", required=True, help="firing frequencies from start to end")
    rpm.add_argument("--pedal", type=float, default=1)
    check.add_argument("takes", type=Path, nargs="+")
    check.add_argument("--blind", type=Path, help="output WAV and adjacent key instead of metrics")
    args = cli.parse_args()
    if hasattr(args, "start") and args.start < 0:
        cli.error("Use a nonnegative start time")
    if hasattr(args, "cylinders") and args.cylinders < 1:
        cli.error("Use a positive cylinder count")
    destinations = []
    if args.run in (inspect, trace):
        destinations.append(args.out)
    if getattr(args, "blind", None):
        destinations.extend([args.blind, args.blind.with_suffix(".key.json")])
    for dest in destinations:
        if dest.exists():
            cli.error(f"Choose a fresh output path, {dest} already exists")
    args.run(args)
