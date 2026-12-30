"""Conservative, deterministic shot balance for normalized Rec.709 pixels.

A few small frames per take, no cloud call. No scene/face recognition: only
credible near-neutral samples and similarly distributed exposures qualify.
"""
import numpy as np

WEIGHTS = np.array([.2126, .7152, .0722])
MAX_STOPS = .30
MAX_WB = .07


def stats(rgb):
    pixels = np.asarray(rgb, dtype=float).reshape(-1, 3)
    y = pixels @ WEIGHTS
    # Ignore very dark/bright pixels (including black bars) for WB and reject
    # strongly clipped or nearly featureless frames for exposure matching.
    active = (y > .035) & (y < .965)
    if active.mean() < .60 or active.sum() < 100:
        return None
    p, light = pixels[active], y[active]
    q = np.quantile(light, [.10, .50, .90])
    if q[2] - q[0] < .18 or q[1] < .22 or q[1] > .78:
        return None
    chroma = np.ptp(p, axis=1)
    neutral = (chroma < .10) & (light > .22) & (light < .78)
    gains = np.ones(3)
    if neutral.mean() >= .12 and neutral.sum() >= 100:
        n, l = p[neutral], light[neutral]
        if np.quantile(l, .9) - np.quantile(l, .1) >= .10:
            ratio = n / l[:, None]
            cast = np.median(ratio, axis=0)
            # Require agreement across a broad neutral range, not one object.
            low = l <= np.median(l)
            if min(low.sum(), (~low).sum()) < 100:
                return {"q": q, "chroma": float(np.median(chroma)), "gains": gains}
            a, b = np.median(ratio[low], axis=0), np.median(ratio[~low], axis=0)
            if np.isfinite(cast).all() and np.max(np.abs(a-b)) < .045:
                gains = np.clip(1 + .65 * (1 / np.maximum(cast, .75) - 1), 1-MAX_WB, 1+MAX_WB)
    return {"q": q, "chroma": float(np.median(chroma)), "gains": gains}


def corrections(shots):
    """The same clip gets a constant correction; no pumping between frames."""
    result = []
    for shot in shots:
        if shot is None:
            result.append((0., np.ones(3)))
            continue
        q = shot["q"]
        peers = [other["q"][1] for other in shots if other is not None
                 and np.max(np.abs(other["q"]-q)) <= .14
                 and abs((other["q"][2]-other["q"][0])-(q[2]-q[0])) <= .10
                 and abs(other["chroma"]-shot["chroma"]) <= .09]
        # Do not turn a dark or bright scene into a midgray one. Small
        # single-shot trim only when the histogram supports it.
        target = float(np.median(peers)) if len(peers) > 1 else float(np.clip(q[1], .38, .58))
        stops = float(np.clip(2.2*np.log2(target/q[1]), -MAX_STOPS, MAX_STOPS))
        if q[2] > .86 and stops > 0 or q[0] < .08 and stops < 0:
            stops = 0.
        result.append((stops, shot["gains"]))
    return result


def table(size, stops, gains):
    """Display-code approximation to linear exposure, with a soft highlight
    shoulder. Preserve black and white; avoid clipping due to automatic gains."""
    bins = np.linspace(0., 1., size)
    b, g, r = np.meshgrid(bins, bins, bins, indexing="ij")
    rgb = np.stack([r.ravel(), g.ravel(), b.ravel()], axis=1)
    factor = 2 ** (stops/2.2) * np.asarray(gains)
    # Smoothly approach the original endpoints in shadows/highlights.
    weight = np.minimum(1., np.minimum(rgb / .07, (1-rgb) / .24))
    return np.clip(rgb * (1 + weight * (factor-1)), 0., 1.)
