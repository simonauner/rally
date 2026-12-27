"""Vertical filtering shared by the route pipeline and in-game road surveys."""
from statistics import median

STEP = 20


def smooth(values, radius):
    return [sum(values[max(0, min(len(values)-1, i+k))] * (radius+1-abs(k))
                for k in range(-radius, radius+1)) / (radius+1)**2 for i in range(len(values))]


def filtered_profile(scan, reference, bridges, jumps):
    # A cross-section can lock onto a ditch, side road or riverbed. Reject isolated
    # outliers, constrain sustained offsets and retain the established bridge decks.
    end = len(scan) - 1
    clean = []
    for d, h in enumerate(scan):
        mid = median(scan[max(0, d-4):d+5])
        if abs(h-mid) > 0.14:
            h = mid
        base = reference[d]
        delta = max(-0.45, min(0.45, h-base))
        distance = min((abs(d-b) for b in bridges), default=100)
        clean.append(base + delta * max(0, min(1, (distance-10)/20)))
    # The scanner sometimes switches to a parallel bank for several metres.
    # Fade back to the coarse survey around abrupt steps that survive the median.
    confidence = [1.0] * len(clean)
    for d in range(1, end + 1):
        if abs(clean[d] - clean[d-1]) > 0.26:
            for i in range(max(0, d-18), min(end+1, d+19)):
                confidence[i] = min(confidence[i], max(0, (abs(i-d)-5)/13))
    # Soften changes of confidence too, to avoid a lip at the edge of a fallback.
    confidence = smooth(confidence, 6)
    profile = smooth([h*w + reference[d]*(1-w)
                      for d, (h, w) in enumerate(zip(clean, confidence))], 4)

    # Suppress short ripples from switching between the road and verge. Keep the
    # measured takeoff and landing around jumps, easing back over another 30 m.
    def retained_detail(d):
        t = max(0, min(1, (65 - min((abs(d-j) for j in jumps), default=100)) / 30))
        return t*t*(3 - 2*t)

    filtered = smooth(profile, 9)
    profile = [low + retained_detail(d) * (high - low)
               for d, (low, high) in enumerate(zip(filtered, profile))]
    return profile


def sample_step(bend, angle, near):
    if near <= 30 or angle > 0.45 or bend > 0.12:
        return 2
    if angle > 0.13 or bend > 0.055:
        return 5
    if angle > 0.055 or bend > 0.025:
        return 10
    return STEP
