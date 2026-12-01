#!/usr/bin/env python3
"""Procedural audio generator, part 2 (extra SFX and ambience for the horse game).

Reuses the DSP helpers of tools/gen_audio.py (imported, not modified) and writes
the additional sounds as 16-bit PCM mono WAV files into assets/audio/:

    python3 tools/gen_audio2.py            # writes into <repo>/assets/audio
    python3 tools/gen_audio2.py OUT_DIR    # writes somewhere else

Same conventions as gen_audio.py:
  * deterministic (fixed per-sound seeds via rng_for),
  * one-shots: 20 Hz DC high-pass, 2 ms edge fades, peak-normalised to -3 dBFS
    (a few deliberately distant/quiet sounds use a lower peak, see PEAKS),
  * loops: rendered circularly (events wrap around, noise beds are shaped in the
    frequency domain over exactly one period, reverb is a circular convolution),
    so the last sample flows into the first without a click.

Sample rate is 44100 Hz except birds_day_loop (22050 Hz: birdsong here stays
below ~8 kHz and the 20 s loop would otherwise cost 1.7 MB).
"""

import os
import sys
import wave

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import gen_audio as ga  # noqa: E402  (helpers only; importing runs nothing)
from gen_audio import (  # noqa: E402
    SR, SFX_PEAK_DB, DEFAULT_OUT, rng_for, nsamp, mtof, lp, hp, bp, peq, lp4,
    circ_shape, g_lp, g_hp, g_bump, periodic_lfo, smooth_noise, env_ad,
    smoothstep, fade_edges, normalize, reverb_ir, add_reverb, circ_conv,
    circ_add, put, write_wav, saw_blep, bell, glass_tone, crackle_grains,
    seam_ratio,
)

AMB_SR = 22050
# Per-file peak overrides (dBFS). Everything else uses SFX_PEAK_DB (-3).
PEAKS = {
    "tack_jingle_1": -9.0, "tack_jingle_2": -9.0, "tack_jingle_3": -9.0,
    "distant_neigh": -8.0,
}


# ---------------------------------------------------------------------------
# Extra DSP helpers
# ---------------------------------------------------------------------------

def svf(x, fc, q, sr=SR, mode="bp"):
    """Time-varying TPT state-variable filter (fc and q may be arrays).

    mode: 'bp' (0 dB peak), 'lp' or 'hp'."""
    x = np.asarray(x, dtype=float)
    n = len(x)
    fc = np.broadcast_to(np.clip(np.asarray(fc, dtype=float), 10.0, 0.45 * sr), (n,))
    q = np.broadcast_to(np.asarray(q, dtype=float), (n,))
    g = np.tan(np.pi * fc / sr)
    k = 1.0 / q
    a1 = 1.0 / (1.0 + g * (g + k))
    a2 = g * a1
    a3 = g * a2
    X, A1, A2, A3 = x.tolist(), a1.tolist(), a2.tolist(), a3.tolist()
    v1o = [0.0] * n
    v2o = [0.0] * n
    ic1 = ic2 = 0.0
    for i in range(n):
        v3 = X[i] - ic2
        v1 = A1[i] * ic1 + A2[i] * v3
        v2 = ic2 + A2[i] * ic1 + A3[i] * v3
        ic1 = 2.0 * v1 - ic1
        ic2 = 2.0 * v2 - ic2
        v1o[i] = v1
        v2o[i] = v2
    v1 = np.array(v1o)
    v2 = np.array(v2o)
    if mode == "bp":
        return k * v1
    if mode == "lp":
        return v2
    return x - k * v1 - v2


def unit(x):
    return x / (np.std(x) + 1e-12)


def tail_fade(x, secs, sr=SR):
    """Cosine fade over the last `secs` seconds (keeps one-shots from cutting off)."""
    n = len(x)
    m = min(n, nsamp(secs, sr))
    x = x.copy()
    x[n - m:] *= np.cos(np.linspace(0, 1, m) * np.pi / 2) ** 2
    return x


def noise_through_formants(src, formants, sr=SR):
    """Sum of band-passes (F, Q, gain)."""
    y = np.zeros(len(src))
    for F, Q, A in formants:
        y += A * bp(src, F, Q, sr)
    return y


def tone(fcurve, sr, rng, harms=((1, 1.0), (2, 0.12), (3, 0.04))):
    """Harmonic tone following an instantaneous-frequency curve (phase continuous)."""
    ph = 2 * np.pi * np.cumsum(fcurve) / sr
    y = np.zeros(len(fcurve))
    for k, a in harms:
        y += a * np.sin(k * ph + rng.uniform(0, 6.28)) * (k * fcurve < 0.45 * sr)
    return y


# ---------------------------------------------------------------------------
# Tack / riding foley
# ---------------------------------------------------------------------------

def saddle_creak(v):
    rng = rng_for("saddle_creak", v)
    dur = [0.42, 0.55, 0.34][v]
    n = nsamp(dur)
    t = np.arange(n) / SR
    # stick-slip: irregular impulse train, rate and pressure contours per variant
    rate_k = [[60, 140, 190, 110, 70], [45, 80, 160, 210, 120], [90, 180, 130, 80, 60]][v]
    amp_k = [[0.2, 1.0, 0.9, 0.7, 0.0], [0.15, 0.7, 1.0, 0.8, 0.0], [0.3, 1.0, 0.8, 0.5, 0.0]][v]
    kt = np.linspace(0.0, dur * 0.95, 5)
    imp = np.zeros(n)
    tc = 0.01
    while tc < dur * 0.94:
        rate = np.interp(tc, kt, rate_k) * rng.uniform(0.8, 1.2)
        tc += 1.0 / rate
        i = int(tc * SR)
        if i >= n:
            break
        a = np.interp(tc, kt, amp_k) * rng.lognormal(0, 0.35)
        # each slip is a tiny smeared burst, not a single-sample click
        L = int(rng.uniform(0.0006, 0.0018) * SR)
        g = rng.standard_normal(L) * np.hanning(L)
        put(imp, a * g, i)
    # thick, damped leather body resonances (low-mid)
    base = [1.0, 0.92, 1.08][v] * rng.uniform(0.97, 1.03)
    creak = (bp(imp, 190 * base, 4.0) * 1.3 + bp(imp, 430 * base, 5.0) * 1.0 +
             bp(imp, 820 * base, 4.5) * 0.55 + bp(imp, 1450 * base, 3.0) * 0.22 +
             lp(imp, 300) * 0.4)
    # broadband rubbing friction under the creak, following the pressure contour
    press = np.interp(t, kt, amp_k)
    rub = bp(rng.standard_normal(n), 650, 0.7) * press * 0.05
    rub += bp(rng.standard_normal(n), 2400, 1.0) * press ** 2 * 0.012
    y = unit(creak) + unit(rub) * 0.18
    y *= smoothstep(t / 0.01)
    y = peq(y, 260, 1.0, 3.0)
    return lp(hp(y, 70), 6000)


def tack_jingle(v):
    rng = rng_for("tack_jingle", v)
    dur = [0.32, 0.26, 0.38][v]
    n = nsamp(dur)
    t = np.arange(n) / SR
    y = np.zeros(n)
    hits = int(rng.integers(4, 7))
    times = np.sort(rng.uniform(0.004, dur * 0.55, hits))
    times[0] = 0.004
    for j, st in enumerate(times):
        kind = rng.uniform()
        if kind < 0.6:  # bit ring / snaffle ring: bright torus modes
            f0 = rng.uniform(2300, 3900)
            ratios = [1.0, 2.68, 5.06, 7.9]
            amps = [1.0, 0.55, 0.3, 0.12]
            taus = [rng.uniform(0.05, 0.11), 0.045, 0.025, 0.012]
        else:  # buckle / keeper: lower, more damped
            f0 = rng.uniform(1300, 2100)
            ratios = [1.0, 1.73, 3.1, 4.6]
            amps = [1.0, 0.6, 0.35, 0.2]
            taus = [rng.uniform(0.02, 0.04), 0.02, 0.012, 0.008]
        L = n - int(st * SR)
        s = bell(f0, L / SR, SR, ratios, amps, taus, attack=0.0004, detune_rng=rng)
        tt = np.arange(L) / SR
        s += hp(rng.standard_normal(L), 3000) * np.exp(-tt / 0.0008) * 0.8  # contact tick
        a = rng.uniform(0.35, 1.0) * (0.85 ** j)
        put(y, a * s, int(st * SR))
        if rng.uniform() < 0.5:  # micro bounce
            put(y, 0.3 * a * s, int((st + rng.uniform(0.006, 0.014)) * SR))
    # faint chain/leather rattle in between
    rattle = crackle_grains(n, rng, 40, 0.0, dur * 0.6, glen=(0.0003, 0.0012), decay=0.15)
    y += bp(rattle, 4500, 0.8) * 0.25
    y *= np.exp(-np.maximum(t - dur * 0.6, 0) / 0.05)
    return lp(hp(y, 600), 12000)


def gallop_breath(v):
    rng = rng_for("gallop_breath", v)
    dur = [0.26, 0.23, 0.28][v]
    n = nsamp(dur)
    t = np.arange(n) / SR
    noise = rng.standard_normal(n)
    sc = [1.0, 1.07, 0.93][v]
    # nasal tract: strong low resonance + upper turbulence
    src = (bp(noise, 240 * sc, 2.2) * 1.6 + bp(noise, 620 * sc, 2.5) * 0.9 +
           bp(noise, 1350 * sc, 3.0) * 0.45 + bp(noise, 2600 * sc, 2.5) * 0.2 +
           hp(noise, 4000) * 0.05)
    huff = lp(rng.standard_normal(n), 150) * 2.2  # chest push
    peak = [0.03, 0.025, 0.035][v]
    env = smoothstep(t / peak) * np.exp(-np.maximum(t - peak, 0) / [0.065, 0.055, 0.075][v])
    # nostril flutter during the strongest part
    fr = rng.uniform(22, 30)
    flut = 1 - 0.3 * np.exp(-t / 0.08) * (0.5 + 0.5 * np.sin(2 * np.pi * fr * t + rng.uniform(0, 6.28)))
    y = (unit(src) + 0.6 * unit(huff)) * env * flut
    y += hp(rng.standard_normal(n), 1800) * env_ad(n, 0.002, 0.008) * 0.3  # lip release
    return lp(hp(y, 60), 8000)


def land_thud():
    rng = rng_for("land_thud")
    dur = 0.62
    n = nsamp(dur)
    t = np.arange(n) / SR
    y = np.zeros(n)
    # front hooves, then hindquarters a moment later
    for st, a, f0 in [(0.0, 0.75, 78), (0.075, 1.0, 62)]:
        i0 = nsamp(st)
        L = n - i0
        tt = np.arange(L) / SR
        f = 50 + (f0 - 50) * np.exp(-tt / 0.05) + 25 * np.exp(-tt / 0.006)
        boom = np.sin(2 * np.pi * np.cumsum(f) / SR) * smoothstep(tt / 0.002) * np.exp(-tt / 0.11)
        body = lp4(rng.standard_normal(L), 140) * np.exp(-tt / 0.04) * 1.2
        knock = bp(rng.standard_normal(L), 280, 1.3) * np.exp(-tt / 0.02) * 0.7
        put(y, a * (boom * 1.3 + unit(body) * 0.45 * np.exp(-tt / 0.04) + knock), i0)
    # earth scatter: displaced soil and clods falling back
    soil = bp(rng.standard_normal(n), 550, 0.9) * env_ad(n, 0.004, 0.09) * 0.3
    grit = crackle_grains(n, rng, 260, 0.01, 0.42, glen=(0.0005, 0.003), decay=0.12)
    grit = bp(hp(grit, 1200), 2800, 0.7) * 0.5
    clods = crackle_grains(n, rng, 25, 0.12, 0.48, glen=(0.004, 0.012), decay=0.2)
    clods = bp(clods, 700, 1.2) * 0.4
    y += soil + grit + clods
    # grunt exhale (voiced pulses + breath through the nasal tract)
    i0 = nsamp(0.06)
    L = nsamp(0.32)
    tt = np.arange(L) / SR
    f = 95 * (1 + 0.15 * np.exp(-tt / 0.05)) * (1 + 0.02 * smooth_noise(L, 30, rng))
    pulses = np.zeros(L)
    ph = np.cumsum(f) / SR
    idx = np.where(np.diff(np.floor(ph)) > 0)[0]
    pulses[idx] = rng.uniform(0.7, 1.0, len(idx))
    voiced = bp(pulses, 300, 2.5) * 3 + bp(pulses, 650, 3) * 1.5 + bp(pulses, 1200, 4) * 0.6
    nz = rng.standard_normal(L)
    breath = bp(nz, 320, 1.6) * 1.2 + bp(nz, 950, 2.5) * 0.8 + bp(nz, 2300, 2.0) * 0.35
    genv = smoothstep(tt / 0.02) * np.exp(-np.maximum(tt - 0.04, 0) / 0.09)
    grunt = (0.5 * unit(voiced) * np.exp(-tt / 0.08) + unit(breath)) * genv
    put(y, grunt * 0.32, i0)
    y = tail_fade(y, 0.12)
    return lp(hp(y, 30), 9000)


def hoof_sand(v):
    rng = rng_for("hoof_sand", v)
    dur = [0.28, 0.26, 0.3, 0.27][v]
    n = nsamp(dur)
    t = np.arange(n) / SR
    f0 = [72, 80, 66, 76][v] * rng.uniform(0.97, 1.03)
    f = f0 * (1 + 0.5 * np.exp(-t / 0.01))
    body = np.sin(2 * np.pi * np.cumsum(f) / SR) * env_ad(n, 0.003, 0.04)
    thud = lp4(rng.standard_normal(n), 160) * env_ad(n, 0.004, 0.035)
    sink = bp(rng.standard_normal(n), rng.uniform(300, 420), 1.0) * env_ad(n, 0.006, 0.045)
    # sand: a soft hiss as grains are pushed aside, then a fine pour
    hiss = bp(rng.standard_normal(n), rng.uniform(3200, 4800), 0.7) * env_ad(n, 0.008, 0.07)
    grains = crackle_grains(n, rng, 420, 0.004, dur * 0.8, glen=(0.0002, 0.0008), decay=0.07)
    grains = hp(grains, 2500)
    pour = crackle_grains(n, rng, 160, 0.05, dur * 0.95, glen=(0.0002, 0.0006), decay=0.12)
    pour = bp(pour, 6000, 0.8)
    y = (body * 0.9 + unit(thud) * 0.3 * env_ad(n, 0.004, 0.035) + unit(sink) * 0.12 *
         env_ad(n, 0.006, 0.045) + unit(hiss) * 0.11 * env_ad(n, 0.008, 0.07) +
         grains * 0.25 + pour * 0.15)
    return lp(hp(y, 40), 9000)


# ---------------------------------------------------------------------------
# Ambience loops (circular)
# ---------------------------------------------------------------------------

def _bird_env(L, sr, att=0.25):
    tt = np.linspace(0, 1, L)
    return smoothstep(tt / att) * smoothstep((1 - tt) / 0.35)


def _bird_note(fc_curve, sr, rng, harms=((1, 1.0), (2, 0.1), (3, 0.03)), breath=0.04, att=0.25):
    L = len(fc_curve)
    y = tone(fc_curve, sr, rng, harms)
    y *= 1 + 0.12 * smooth_noise(L, 80, rng, sr)
    if breath:
        y += breath * unit(bp(rng.standard_normal(L), float(np.median(fc_curve)), 6, sr))
    return y * _bird_env(L, sr, att)


def bird_trill(rng, sr):
    """Chaffinch-like: descending accelerating series ending in a flourish."""
    parts = []
    notes = int(rng.integers(8, 13))
    fs = rng.uniform(5000, 6200)
    gap = rng.uniform(0.07, 0.09)
    for i in range(notes):
        L = nsamp(rng.uniform(0.03, 0.042), sr)
        tt = np.linspace(0, 1, L)
        f = fs * (1 - 0.38 * tt ** 0.8)
        parts.append(_bird_note(f, sr, rng) * rng.uniform(0.7, 1.0))
        parts.append(np.zeros(nsamp(gap * rng.uniform(0.9, 1.1), sr)))
        fs *= rng.uniform(0.965, 0.985)
        gap *= 0.93
    L = nsamp(rng.uniform(0.14, 0.2), sr)
    tt = np.linspace(0, 1, L)
    f = 4800 - 2300 * tt + 600 * tt ** 4
    f *= 1 + 0.02 * np.sin(2 * np.pi * 60 * tt * L / sr)
    parts.append(_bird_note(f, sr, rng, att=0.1) * 1.1)
    return np.concatenate(parts)


def bird_whistle(rng, sr):
    """Clear slurred whistles (2-3 notes) with fast tremolo."""
    parts = []
    base = rng.uniform(2600, 3600)
    for i in range(int(rng.integers(2, 4))):
        L = nsamp(rng.uniform(0.16, 0.3), sr)
        tt = np.linspace(0, 1, L)
        r = rng.uniform(0.75, 1.15)
        bend = rng.uniform(-0.12, 0.12)
        f = base * r * (1 + bend * np.sin(np.pi * tt) - 0.05 * tt)
        f *= 1 + 0.012 * np.sin(2 * np.pi * rng.uniform(25, 40) * tt * L / sr)
        parts.append(_bird_note(f, sr, rng, harms=((1, 1.0), (2, 0.05)), breath=0.03, att=0.15))
        parts.append(np.zeros(nsamp(rng.uniform(0.04, 0.12), sr)))
    return np.concatenate(parts)


def bird_warble(rng, sr):
    """Jumbled FM chirps (warbler / lark-like)."""
    parts = []
    for i in range(int(rng.integers(12, 22))):
        L = nsamp(rng.uniform(0.022, 0.06), sr)
        tt = np.linspace(0, 1, L)
        c = rng.uniform(2800, 7000)
        sweep = rng.uniform(-0.4, 0.4)
        fm = rng.uniform(0.0, 0.08) * np.sin(2 * np.pi * rng.uniform(60, 160) * tt * L / sr)
        f = c * (1 + sweep * (tt - 0.5)) * (1 + fm)
        parts.append(_bird_note(f, sr, rng, att=0.2) * rng.uniform(0.4, 1.0))
        if rng.uniform() < 0.7:
            parts.append(np.zeros(nsamp(rng.uniform(0.008, 0.04), sr)))
    return np.concatenate(parts)


def bird_chips(rng, sr):
    parts = []
    for i in range(int(rng.integers(1, 4))):
        L = nsamp(rng.uniform(0.015, 0.028), sr)
        tt = np.linspace(0, 1, L)
        f = rng.uniform(6500, 7800) * (1 - 0.45 * tt)
        parts.append(_bird_note(f, sr, rng, att=0.1))
        parts.append(np.zeros(nsamp(rng.uniform(0.1, 0.2), sr)))
    return np.concatenate(parts)


def bird_dove(rng, sr):
    """Soft distant coo: hoo-OOO-oo-oo."""
    parts = []
    base = rng.uniform(480, 560)
    for d, r, a in [(0.22, 1.0, 0.6), (0.45, 1.12, 1.0), (0.3, 1.0, 0.8), (0.3, 0.97, 0.7)]:
        L = nsamp(d, sr)
        tt = np.linspace(0, 1, L)
        f = base * r * (1 + 0.06 * np.sin(np.pi * tt) - 0.04 * tt)
        s = _bird_note(f, sr, rng, harms=((1, 1.0), (2, 0.25), (3, 0.08)), breath=0.15, att=0.3)
        parts.append(a * s)
        parts.append(np.zeros(nsamp(0.08, sr)))
    return np.concatenate(parts)


def birds_day_loop():
    sr = AMB_SR
    rng = rng_for("birds_day_loop")
    T = 20.0
    n = nsamp(T, sr)
    dry = np.zeros(n)
    send = np.zeros(n)
    # (song fn, start times, distance 0 near .. 1 far)
    voices = [
        (bird_trill, [1.0, 8.2, 14.6], 0.35),
        (bird_whistle, [4.3, 11.5, 17.9], 0.75),
        (bird_warble, [2.9, 12.8], 0.5),
        (bird_chips, [0.4, 7.1, 15.8, 19.0], 0.85),
        (bird_dove, [6.4, 16.3], 0.95),
        (bird_trill, [9.9, 18.4], 0.9),
        (bird_chips, [3.6, 13.9], 0.4),
    ]
    for fn, times, dist in voices:
        for st in times:
            s = fn(rng, sr)
            d = np.clip(dist + rng.uniform(-0.08, 0.08), 0, 1)
            s = lp(s, 9500 - 5500 * d, 0.7, sr)
            g = (1.0 - 0.8 * d) * rng.uniform(0.8, 1.0)
            st += rng.uniform(-0.25, 0.25)
            circ_add(dry, s * g * (1 - 0.5 * d), int(st * sr))
            circ_add(send, s * g * (0.25 + 0.75 * d), int(st * sr))
    ir = reverb_ir(sr, 1.4, rng, predelay=0.03, damp_hz=4500)
    wet = circ_conv(send, ir)
    y = dry + 0.55 * wet
    # very faint air bed + distant leaves
    bed = unit(circ_shape(rng.standard_normal(n), lambda f: g_hp(f, 120, 2) * g_lp(f, 1600, 2), sr))
    bed *= 0.5 + 0.5 * periodic_lfo(n, 0.15, rng, sr)
    leaves = unit(circ_shape(rng.standard_normal(n), lambda f: g_bump(f, 3500, 1500), sr))
    leaves *= periodic_lfo(n, 0.3, rng, sr) ** 3
    ref = np.max(np.abs(y))
    y += ref * (0.025 * bed + 0.008 * leaves)
    return y


def crickets_night_loop():
    sr = SR
    rng = rng_for("crickets_night_loop")
    T = 12.0
    n = nsamp(T, sr)
    out = np.zeros(n)
    send = np.zeros(n)
    for c in range(16):
        buf = np.zeros(n)
        fc = rng.uniform(4000, 5100)
        dist = rng.uniform(0.0, 1.0) if c > 2 else rng.uniform(0.0, 0.3)
        pd = rng.uniform(0.011, 0.018)          # pulse (syllable) length
        pp = pd + rng.uniform(0.012, 0.025)     # pulse period
        # a few pulse templates per cricket (natural slight variation)
        temps = []
        for _ in range(6):
            L = nsamp(pd * rng.uniform(0.9, 1.1), sr)
            tt = np.arange(L) / sr
            f = fc * (1 + 0.003 * rng.standard_normal()) * (1 - 0.02 * tt / pd)
            s = tone(f, sr, rng, ((1, 1.0), (2, 0.07), (3, 0.015)))
            # tooth-strike roughness inside each pulse
            s *= 1 - 0.25 * (0.5 + 0.5 * np.sin(2 * np.pi * rng.uniform(300, 500) * tt))
            e = np.sin(np.pi * np.clip(tt / (L / sr), 0, 1)) ** 1.5
            e *= np.exp(-tt / (pd * 1.2))
            temps.append(s * e)
        events = []
        if c % 4 != 3:  # chirper: groups of pulses on a steady period
            k = int(round(T / rng.uniform(0.45, 1.0)))
            per = T / k
            npulse = int(rng.integers(3, 6))
            off = rng.uniform(0, per)
            for j in range(k):
                if rng.uniform() < 0.07:
                    continue
                for p in range(npulse):
                    events.append(off + j * per + p * pp + rng.uniform(-0.001, 0.001))
        else:  # triller: long trains of pulses with pauses
            k = int(rng.integers(3, 6))
            per = T / k
            on = rng.uniform(0.5, 0.8) * per
            off = rng.uniform(0, per)
            for j in range(k):
                tp = 0.0
                while tp < on:
                    events.append(off + j * per + tp)
                    tp += pp * rng.uniform(0.97, 1.03)
        for et in events:
            s = temps[int(rng.integers(0, 6))] * rng.lognormal(0, 0.15)
            circ_add(buf, s, int(et * sr) % n)
        buf = circ_shape(buf, lambda f, d=dist: g_lp(f, 9000 - 4000 * d, 2), sr)
        g = (1.0 - 0.75 * dist) ** 1.5
        out += buf * g
        send += buf * g * (0.2 + 0.8 * dist)
    out += 0.5 * circ_conv(send, reverb_ir(sr, 0.9, rng, predelay=0.02, damp_hz=6000))
    ref = np.std(out)
    # far-away chorus (unresolved crickets) and a calm night air bed
    t = np.arange(n) / sr
    chorus = unit(circ_shape(rng.standard_normal(n), lambda f: g_bump(f, 4550, 280), sr))
    chorus *= (0.55 + 0.45 * np.sin(2 * np.pi * 26 * t) ** 2) * (0.6 + 0.4 * periodic_lfo(n, 0.2, rng))
    air = unit(circ_shape(rng.standard_normal(n), lambda f: g_hp(f, 60, 2) * g_lp(f, 700, 2), sr))
    air *= 0.6 + 0.4 * periodic_lfo(n, 0.1, rng)
    return out + ref * (0.35 * chorus + 0.2 * air)


def river_loop():
    sr = SR
    rng = rng_for("river_loop")
    T = 8.0
    n = nsamp(T, sr)
    # broadband rush
    rush = unit(circ_shape(rng.standard_normal(n),
                           lambda f: g_hp(f, 70, 2) * g_lp(f, 6000, 1) * (0.5 + g_bump(f, 900, 700)), sr))
    rush *= 0.8 + 0.2 * periodic_lfo(n, 0.4, rng)
    # surface chatter: bright noise gated by fast random swells
    chat = unit(circ_shape(rng.standard_normal(n), lambda f: g_bump(f, 2600, 1400) + 0.3 * g_hp(f, 5000, 2), sr))
    chat *= periodic_lfo(n, 22.0, rng) ** 3
    chat = unit(chat)
    # bubbles (Minnaert-type rising damped tones)
    bub = np.zeros(n)
    for _ in range(int(T * 150)):
        f = np.exp(rng.uniform(np.log(450), np.log(3200)))
        tau = rng.uniform(0.004, 0.012) * (1000 / f) ** 0.3
        L = int(5 * tau * sr)
        tt = np.arange(L) / sr
        fs = f * (1 + rng.uniform(1.5, 6.0) * tt / 0.03)
        a = rng.lognormal(0, 0.6) * (1000 / f) ** 0.5
        s = np.sin(2 * np.pi * np.cumsum(fs) / sr) * np.exp(-tt / tau) * smoothstep(tt / 0.0008)
        circ_add(bub, a * s, int(rng.uniform(0, n)))
    # gurgles: clusters of larger, deeper bubbles
    gur = np.zeros(n)
    for _ in range(int(T * 4)):
        c = rng.uniform(0, T)
        for _ in range(int(rng.integers(3, 8))):
            f = rng.uniform(180, 650)
            tau = rng.uniform(0.015, 0.04)
            L = int(5 * tau * sr)
            tt = np.arange(L) / sr
            fs = f * (1 + rng.uniform(1.0, 4.0) * tt / 0.05)
            s = np.sin(2 * np.pi * np.cumsum(fs) / sr) * np.exp(-tt / tau) * smoothstep(tt / 0.002)
            circ_add(gur, rng.uniform(0.4, 1.0) * s, int((c + rng.uniform(0, 0.09)) * sr) % n)
    y = 0.55 * rush + 0.35 * chat + 0.28 * unit(bub) + 0.22 * unit(gur)
    s = 3.5 * np.std(y)
    return s * np.tanh(y / s)


def rain_heavy_loop():
    sr = SR
    rng = rng_for("rain_heavy_loop")
    T = 6.0
    n = nsamp(T, sr)
    bed = unit(circ_shape(rng.standard_normal(n),
                          lambda f: g_hp(f, 500, 2) * g_lp(f, 9000, 2) * (0.6 + g_bump(f, 4000, 2200)), sr))
    bed *= 0.85 + 0.15 * periodic_lfo(n, 0.6, rng)
    roar = unit(circ_shape(rng.standard_normal(n), lambda f: g_bump(f, 900, 600) + 0.4 * g_bump(f, 250, 150), sr))
    roar *= 0.8 + 0.2 * periodic_lfo(n, 0.3, rng)
    drops = np.zeros(n)
    pings = np.zeros(n)
    for _ in range(int(T * 520)):
        st = int(rng.uniform(0, n))
        L = int(rng.uniform(0.0015, 0.007) * sr)
        a = rng.lognormal(-0.3, 0.7)
        circ_add(drops, a * rng.standard_normal(L) * np.exp(-np.arange(L) / (L / 3.5)), st)
        if rng.uniform() < 0.08:
            L2 = int(0.015 * sr)
            tt = np.arange(L2) / sr
            f = rng.uniform(1800, 5000) * (1 + 2.0 * tt / 0.015)
            circ_add(pings, a * 0.3 * np.sin(2 * np.pi * np.cumsum(f) / sr) * np.exp(-tt / 0.003), st)
    drops = unit(circ_shape(drops, lambda f: g_hp(f, 1000, 2) * g_lp(f, 8000, 2), sr))
    near = np.zeros(n)
    for _ in range(int(T * 30)):
        L = int(rng.uniform(0.008, 0.018) * sr)
        circ_add(near, rng.uniform(0.4, 1.2) * rng.standard_normal(L) * np.exp(-np.arange(L) / (L / 4)),
                 int(rng.uniform(0, n)))
    near = circ_shape(near, lambda f: g_bump(f, 1400, 700) + 0.3 * g_bump(f, 3500, 1000), sr)
    y = 0.6 * bed + 0.3 * roar + 0.45 * drops + 0.3 * unit(pings) * 0.5 + 0.8 * near / (np.std(near) * 4 + 1e-9)
    s = 3.5 * np.std(y)
    return s * np.tanh(y / s)


def grass_rustle_loop():
    sr = SR
    rng = rng_for("grass_rustle_loop")
    T = 4.0
    n = nsamp(T, sr)
    sw = np.zeros(n)
    envsum = np.zeros(n)
    # two leg swishes per second (walking through tall grass), slightly uneven
    for k in range(8):
        st = k * 0.5 + rng.uniform(-0.06, 0.06)
        L = nsamp(rng.uniform(0.22, 0.36), sr)
        tt = np.arange(L) / sr
        e = smoothstep(tt / (L / sr * 0.35)) * smoothstep((L / sr - tt) / (L / sr * 0.6))
        nz = rng.standard_normal(L)
        fc = rng.uniform(2800, 4500) * (1 + 0.4 * (tt / (L / sr)))
        s = svf(nz, fc, 0.8, sr) * 0.8 + hp(nz, 6000, sr=sr) * 0.25
        blades = crackle_grains(L, rng, int(rng.integers(40, 80)), 0.0, L / sr * 0.9,
                                glen=(0.0003, 0.0015), decay=0.5)
        blades = hp(blades, 2500)
        a = rng.uniform(0.6, 1.0)
        circ_add(sw, a * (s * e + 0.6 * blades * e), int(st * sr))
        circ_add(envsum, a * e, int(st * sr))
    # continuous body/chest brushing, swelling with the strides
    bed = unit(circ_shape(rng.standard_normal(n), lambda f: g_hp(f, 1200, 2) * g_lp(f, 9000, 2) *
                          (0.5 + g_bump(f, 3000, 1500)), sr))
    mod = circ_shape(envsum, lambda f: g_lp(f, 3.0, 2), sr)
    mod = (mod - mod.min()) / (mod.max() - mod.min() + 1e-9)
    bed *= 0.35 + 0.65 * mod
    y = unit(sw) + 0.45 * bed
    s = 3.0 * np.std(y)
    y = s * np.tanh(y / s)
    return circ_shape(y, lambda f: g_hp(f, 300, 2) * g_lp(f, 12000, 2), sr)


def fly_wind_loop():
    sr = SR
    rng = rng_for("fly_wind_loop")
    T = 6.0
    n = nsamp(T, sr)
    with np.errstate(divide="ignore"):
        roar = unit(circ_shape(rng.standard_normal(n),
                               lambda f: g_hp(f, 28, 2) * g_lp(f, 280, 2) / np.sqrt(np.maximum(f, 20) / 60), sr))
    body = unit(circ_shape(rng.standard_normal(n), lambda f: g_hp(f, 200, 2) * g_lp(f, 1400, 2), sr))
    hiss = unit(circ_shape(rng.standard_normal(n), lambda f: g_hp(f, 2500, 2) * g_lp(f, 10000, 2), sr))
    whine = unit(circ_shape(rng.standard_normal(n), lambda f: g_bump(f, 520, 40) + 0.6 * g_bump(f, 880, 50), sr))
    swell = periodic_lfo(n, 0.35, rng)                 # big slow pressure changes
    buff = periodic_lfo(n, 9.0, rng)                   # buffeting
    flutter = periodic_lfo(n, 25.0, rng)               # ear / mane flutter
    g = 0.55 + 0.45 * swell
    y = (1.0 * roar * g * (0.55 + 0.45 * buff ** 1.5) +
         0.45 * body * g * (0.6 + 0.4 * buff) * (0.8 + 0.2 * flutter) +
         0.18 * hiss * g ** 2 +
         0.05 * whine * g ** 3)
    s = 3.5 * np.std(y)
    return s * np.tanh(y / s)


# ---------------------------------------------------------------------------
# Weather one-shots
# ---------------------------------------------------------------------------

def thunder(v):
    rng = rng_for("thunder", v)
    dur = [6.8, 7.6, 5.8][v]
    dist = [0.3, 0.6, 0.9][v]
    onset = [0.02, 0.04, 0.06][v]
    n = nsamp(dur)
    t = np.arange(n) / SR
    # irregular swells of rumble, decaying overall
    env = np.zeros(n)
    k = int(rng.integers(6, 10))
    ti = onset + rng.uniform(0.05, 0.3)
    amp = 1.0
    for j in range(k):
        att = rng.uniform(0.08, 0.35) if j else rng.uniform(0.05, 0.15)
        tau = rng.uniform(0.35, 1.0)
        env += amp * smoothstep((t - ti) / att) * np.exp(-np.maximum(t - ti - att, 0) / tau)
        ti += rng.uniform(0.3, 1.1)
        amp *= rng.uniform(0.55, 0.95)
        if ti > dur - 1.5:
            break
    env += 0.25 * smoothstep((t - onset) / 0.5) * np.exp(-np.maximum(t - onset, 0) / 2.5)  # long tail
    flicker = np.clip(1 + 0.4 * smooth_noise(n, 5, rng), 0.2, None)
    noise = rng.standard_normal(n)
    deep = unit(lp4(noise, 85))
    low = unit(bp(noise, 170, 0.7))
    mid = unit(bp(rng.standard_normal(n), 480, 0.7))
    bright_w = np.exp(-np.maximum(t - onset, 0) / 1.3) * (1 - dist)
    rumble = (deep * 1.0 + low * 0.7 + mid * (0.1 + 0.6 * bright_w)) * env * flicker
    # rolling crackle inside the closer rumble
    roll = crackle_grains(n, rng, int(500 * (1 - dist)) + 40, onset, onset + 3.0,
                          glen=(0.002, 0.012), decay=1.2)
    roll = bp(roll, 350, 0.8) * env
    y = rumble + unit(roll) * 0.35 * (1 - dist)
    if v == 0:  # close initial crack and tearing
        crack = hp(rng.standard_normal(n), 300) * env_ad(n, 0.0015, 0.04) * 2.5
        tear = crackle_grains(n, rng, 600, 0.01, 0.55, glen=(0.0004, 0.004), decay=0.18)
        tear = bp(tear, 1800, 0.6) * 1.2
        boom = lp4(rng.standard_normal(n), 70) * env_ad(n, 0.01, 0.35)
        y += 0.55 * (unit(crack) * 1.6 * env_ad(n, 0.0015, 0.04) + unit(tear) * 0.6 +
                     unit(boom) * 1.4 * env_ad(n, 0.01, 0.35))
    y = lp(y, [7000, 1800, 900][v], 0.6)
    y = add_reverb(y, 0.6, 2.8, rng, damp_hz=2500, tail=0.0)
    y = tail_fade(y, 1.2)
    return hp(y, 28)


def wind_gust(v):
    rng = rng_for("wind_gust", v)
    dur = [2.7, 2.2][v]
    tp = dur * [0.48, 0.4][v]
    n = nsamp(dur)
    t = np.arange(n) / SR
    rise = smoothstep(t / tp) ** 1.4
    fall = (1 - smoothstep((t - tp) / (dur - tp))) ** 1.3
    env = np.where(t < tp, rise, fall)
    env *= np.clip(1 + 0.22 * smooth_noise(n, 5, rng), 0.3, None)
    env = np.clip(env, 0, None)
    body = unit(svf(rng.standard_normal(n), 260 + 1300 * env ** 1.3, 0.8))
    low = unit(lp4(rng.standard_normal(n), 160))
    whistle = unit(svf(rng.standard_normal(n), (620 + 650 * env) * (1 + 0.03 * smooth_noise(n, 3, rng)), 12))
    hiss = unit(hp(rng.standard_normal(n), 3500))
    y = body * env + 0.7 * low * env ** 0.8 + 0.16 * whistle * env ** 3 + 0.1 * hiss * env ** 2
    return lp(hp(y, 30), 11000)


# ---------------------------------------------------------------------------
# Fantasy / event sounds
# ---------------------------------------------------------------------------

def crystal_wing_flap():
    rng = rng_for("crystal_wing_flap")
    dur = 0.85
    n = nsamp(dur)
    t = np.arange(n) / SR
    # soft air whoosh (downstroke)
    tp = 0.2
    env = np.where(t < tp, smoothstep(t / tp) ** 1.2, np.exp(-(t - tp) / 0.12))
    fc = 350 + 1300 * np.where(t < tp, t / tp, np.exp(-(t - tp) / 0.1))
    wh = unit(svf(rng.standard_normal(n), fc, 0.9)) * env
    thump = unit(lp4(rng.standard_normal(n), 130)) * np.exp(-np.maximum(t - tp + 0.03, 0) / 0.06) * smoothstep((t - 0.1) / 0.08)
    feather = unit(hp(rng.standard_normal(n), 4000)) * env ** 2
    y = wh + 0.5 * thump + 0.12 * feather
    # glassy shimmering partials blooming with the stroke
    gl = np.zeros(n)
    for m, st, a in [(93, 0.16, 1.0), (100, 0.19, 0.7), (97, 0.22, 0.6), (105, 0.25, 0.4), (88, 0.2, 0.5)]:
        L = n - nsamp(st)
        s = glass_tone(mtof(m) * rng.uniform(0.998, 1.002), L / SR, SR, rng,
                       attack=rng.uniform(0.008, 0.02), tau=rng.uniform(0.25, 0.45), shimmer=0.35)
        put(gl, a * s, nsamp(st))
    sp = np.zeros(n)
    for k in range(14):
        st = 0.15 + rng.uniform(0, 0.35)
        b = bell(rng.uniform(5500, 9500), 0.2, SR, [1, 2.76], [1, 0.25], [rng.uniform(0.02, 0.06), 0.015],
                 attack=0.001)
        put(sp, rng.uniform(0.2, 0.6) * b, nsamp(st))
    y = y / np.max(np.abs(y)) + 0.45 * gl / np.max(np.abs(gl)) + 0.12 * sp / np.max(np.abs(sp))
    y = add_reverb(y, 0.45, 1.2, rng, tail=0.0)
    y = tail_fade(y, 0.2)
    return lp(hp(y, 50), 14000)


VOWELS = {  # F1, F2, F3 (Hz) roughly for raised, shouting voices
    "a": (850, 1250, 2600), "e": (600, 1900, 2600), "o": (600, 950, 2500),
    "u": (400, 850, 2400), "ae": (750, 1750, 2600), "i": (420, 2200, 2900),
}


def crowd_cheer():
    rng = rng_for("crowd_cheer")
    dur = 3.0
    n = nsamp(dur)
    t = np.arange(n) / SR
    voices = np.zeros(n)
    for vi in range(30):
        female = rng.uniform() < 0.45
        f_base = rng.uniform(190, 300) if female else rng.uniform(110, 170)
        dist = rng.uniform(0, 1)
        st = rng.uniform(0.0, 0.5) if vi < 22 else rng.uniform(0.6, 1.6)
        shouts = int(rng.integers(1, 3))
        for s_i in range(shouts):
            L = nsamp(rng.uniform(0.5, 1.4))
            if nsamp(st) >= n:
                break
            tt = np.arange(L) / SR
            T = L / SR
            rise = smoothstep(tt / rng.uniform(0.08, 0.2))
            f0 = f_base * (1 + rng.uniform(0.25, 0.6) * rise - 0.15 * smoothstep((tt - 0.6 * T) / (0.4 * T)))
            f0 *= 1 + 0.02 * np.sin(2 * np.pi * rng.uniform(4.5, 6.5) * tt) + 0.012 * smooth_noise(L, 30, rng)
            src = lp(saw_blep(f0, L, SR, rng.uniform()), 3500)
            asp = rng.standard_normal(L) * 0.25
            v1, v2 = rng.choice(list(VOWELS.keys()), 2)
            w = smoothstep((tt - 0.1) / (0.5 * T))
            out = np.zeros(L)
            for vowel, ww in ((v1, 1 - w), (v2, w)):
                F = VOWELS[vowel]
                fm = [(F[0] * rng.uniform(0.95, 1.05), 5, 1.0), (F[1] * rng.uniform(0.95, 1.05), 8, 0.6),
                      (F[2], 10, 0.3)]
                out += ww * noise_through_formants(src + asp, fm)
            e = smoothstep(tt / rng.uniform(0.04, 0.12)) * smoothstep((T - tt) / rng.uniform(0.15, 0.4))
            out = lp(out * e, 6500 - 3500 * dist)
            put(voices, unit(out) * (1 - 0.6 * dist) * rng.uniform(0.6, 1.0), nsamp(st))
            st += T + rng.uniform(0.05, 0.4)
    # claps: each spectator has a hand shape (resonance) and a tempo
    claps = np.zeros(n)
    for c in range(16):
        fres = rng.uniform(900, 2300)
        rate = rng.uniform(3.8, 5.6)
        tc = rng.uniform(0.15, 0.7)
        stop = rng.uniform(2.4, 2.95)
        dist = rng.uniform(0, 1)
        while tc < stop:
            L = nsamp(0.03)
            tt = np.arange(L) / SR
            nz = rng.standard_normal(L) * np.exp(-tt / rng.uniform(0.003, 0.006)) * smoothstep(tt / 0.0005)
            s = bp(nz, fres, 1.6) + 0.35 * hp(nz, 3000)
            put(claps, s * rng.uniform(0.6, 1.0) * (1 - 0.6 * dist), nsamp(tc))
            tc += (1 / rate) * rng.uniform(0.9, 1.1)
    # unresolved crowd bed
    bed = unit(noise_through_formants(rng.standard_normal(n), [(700, 2, 1.0), (1500, 3, 0.6), (2600, 4, 0.3)]))
    bed *= smoothstep(t / 0.4) * (1 + 0.15 * smooth_noise(n, 4, rng))
    y = unit(voices) + 0.9 * unit(claps) + 0.25 * bed
    y *= smoothstep(t / 0.06)
    y = add_reverb(y, 0.35, 0.9, rng, tail=0.0)
    y = tail_fade(y, 0.6)
    return lp(hp(y, 90), 12000)


def distant_neigh():
    """Whinny variant: higher start, longer rising-then-falling call, then far away."""
    rng = rng_for("distant_neigh")
    dur = 1.6
    body = 1.3
    n = nsamp(dur)
    nb = nsamp(body)
    t = np.arange(nb) / SR
    kt = [0.0, 0.05, 0.18, 0.36, 0.62, 0.9, 1.12, 1.3]
    kf = [820, 1150, 1320, 1240, 1060, 860, 700, 600]
    f0 = np.interp(t, kt, kf)
    vr = np.interp(t, [0, 0.4, 1.3], [8.0, 10.5, 13.0])
    vph = 2 * np.pi * np.cumsum(vr) / SR
    vdepth = np.interp(t, [0, 0.3, 0.7, 1.3], [0.015, 0.035, 0.09, 0.12])
    f = f0 * (1 + vdepth * np.sin(vph) + 0.008 * smooth_noise(nb, 40, rng))
    ph = 2 * np.pi * np.cumsum(f) / SR
    formants = [(760, 260, 1.0), (1850, 420, 0.7), (3000, 600, 0.3)]

    def fgain(fr):
        g = 0.05 * np.ones_like(fr)
        for F, B, A in formants:
            g = g + A / (1 + ((fr - F) / B) ** 2)
        return g

    voiced = np.zeros(nb)
    for k in range(1, 10):
        fk = k * f
        voiced += fgain(fk) * k ** -0.9 * (fk < 9000) * np.sin(k * ph + rng.uniform(0, 6.28))
    rough = np.interp(t, [0, 0.2, 0.6, 1.3], [0.0, 0.3, 0.35, 0.15])
    voiced *= 1 + rough * np.sin(ph / 2)
    trem_d = np.interp(t, [0, 0.4, 0.8, 1.3], [0.1, 0.3, 0.65, 0.85])
    trem = 1 - trem_d * (0.5 - 0.5 * np.sin(vph + 0.6))
    env = smoothstep(t / 0.05) * np.interp(t, [0, 0.12, 0.55, 0.95, 1.2, 1.3], [0.6, 1.0, 0.9, 0.6, 0.3, 0.0])
    v = unit(voiced * trem * env)
    nz = rng.standard_normal(nb)
    breath = unit((bp(nz, 800, 2.0) + bp(nz, 1900, 3.0) * 0.6) *
                  np.interp(t, [0, 0.03, 0.15, 1.0, 1.25, 1.3], [0, 0.9, 0.25, 0.25, 0.5, 0]))
    y = np.zeros(n)
    y[:nb] = v + 0.3 * breath
    # distance: air absorption, thin low end, strong reverb and a hillside echo
    y = lp(lp(y, 2600), 3200)
    y = hp(y, 300)
    echo = np.zeros(n)
    put(echo, lp(y, 1500) * 0.3, nsamp(0.21))
    y = y + echo
    y = 0.55 * y + add_reverb(y, 1.6, 2.0, rng, damp_hz=3000, tail=0.0) * 0.45
    return tail_fade(y, 0.25)


def eagle_cry():
    rng = rng_for("eagle_cry")
    dur = 1.25
    n = nsamp(dur)
    t = np.arange(n) / SR
    y = np.zeros(n)
    # "kee" (short, rising) then "eeeerr" (long, descending, raspy)
    for st, L, kf_t, kf_f, a in [
        (0.0, 0.11, [0, 0.4, 1], [2700, 3300, 3200], 0.6),
        (0.15, 0.78, [0, 0.08, 0.35, 0.75, 1], [3100, 3450, 3000, 2300, 1900], 1.0),
    ]:
        m = nsamp(L)
        tt = np.arange(m) / SR
        u = tt / L
        f = np.interp(u, kf_t, kf_f) * (1 + 0.01 * smooth_noise(m, 50, rng))
        ph = 2 * np.pi * np.cumsum(f) / SR
        voiced = np.sin(ph) + 0.45 * np.sin(2 * ph + 0.3) + 0.15 * np.sin(3 * ph + 1.1)
        voiced += 0.25 * np.sin(ph / 2)  # subharmonic -> scream harshness
        rasp = 1 + 0.6 * unit(bp(rng.standard_normal(m), 220, 1.2)) * smoothstep(u / 0.4)
        voiced *= np.clip(rasp, 0, None)
        noise = svf(rng.standard_normal(m), f, 5.0)
        e = smoothstep(u / 0.08) * smoothstep((1 - u) / 0.35)
        put(y, a * (unit(voiced) + 0.6 * unit(noise)) * e, nsamp(st))
    y = lp(lp(y, 7000), 7000)  # distance
    y = hp(y, 900)
    y = 0.7 * y + 0.3 * add_reverb(y, 1.8, 1.6, rng, damp_hz=4000, tail=0.0)
    return tail_fade(y, 0.15)


def whoosh_pass():
    rng = rng_for("whoosh_pass")
    dur = 0.8
    n = nsamp(dur)
    t = np.arange(n) / SR
    tc = 0.36
    d = np.sqrt(((t - tc) / 0.11) ** 2 + 0.12)          # pseudo distance
    amp = 1 / d
    amp = (amp - amp.min()) / (amp.max() - amp.min())
    doppler = 1 + 0.45 * np.tanh(-(t - tc) / 0.06)       # high when approaching, low leaving
    fc = 1300 * doppler
    body = unit(svf(rng.standard_normal(n), fc, 1.1)) * amp
    air = unit(svf(rng.standard_normal(n), fc * 3.2, 0.8)) * amp ** 2
    rumble = unit(lp4(rng.standard_normal(n), 140)) * amp ** 1.5
    y = body + 0.35 * air + 0.5 * rumble
    y = tail_fade(y, 0.12)
    return lp(hp(y, 40), 12000)


def splash_big():
    rng = rng_for("splash_big")
    dur = 0.85
    n = nsamp(dur)
    t = np.arange(n) / SR
    # impact thump and slap
    f = 45 + 35 * np.exp(-t / 0.03)
    thump = np.sin(2 * np.pi * np.cumsum(f) / SR) * env_ad(n, 0.002, 0.07)
    slap = unit(hp(rng.standard_normal(n), 600)) * env_ad(n, 0.0008, 0.012)
    # main splash body: bright sweeping darker
    fc = 900 + 2600 * np.exp(-t / 0.07)
    body = unit(svf(rng.standard_normal(n), fc, 0.6)) * env_ad(n, 0.004, 0.13, curve=0.7)
    # spray sheet
    spray = unit(hp(rng.standard_normal(n), 2200)) * env_ad(n, 0.01, 0.2)
    # slosh / displaced water returning
    slosh = unit(bp(rng.standard_normal(n), 550, 1.0)) * np.exp(-((t - 0.28) / 0.1) ** 2)
    # droplets raining back down
    drops = hp(crackle_grains(n, rng, 260, 0.08, 0.75, glen=(0.001, 0.005), decay=0.25), 1500)
    # bubbles
    bub = np.zeros(n)
    for _ in range(30):
        st = rng.uniform(0.02, 0.6)
        fb = rng.uniform(300, 1600)
        tau = rng.uniform(0.008, 0.03)
        L = int(5 * tau * SR)
        tt = np.arange(L) / SR
        fs = fb * (1 + rng.uniform(2, 6) * tt / 0.04)
        s = np.sin(2 * np.pi * np.cumsum(fs) / SR) * np.exp(-tt / tau) * smoothstep(tt / 0.001)
        put(bub, rng.uniform(0.3, 1.0) * np.exp(-st / 0.3) * s, int(st * SR))
    y = (0.9 * thump + 0.5 * slap + 1.0 * body + 0.4 * spray + 0.35 * slosh +
         0.5 * unit(drops) * np.exp(-t / 0.35) + 0.3 * unit(bub) * np.exp(-t / 0.4))
    y = add_reverb(y, 0.2, 0.7, rng, tail=0.0)
    y = tail_fade(y, 0.15)
    return lp(hp(y, 30), 12000)


# ---------------------------------------------------------------------------
# Driver
# ---------------------------------------------------------------------------

def main():
    out = sys.argv[1] if len(sys.argv) > 1 else DEFAULT_OUT
    os.makedirs(out, exist_ok=True)

    jobs = []  # (name, fn, kind, sr)
    for v in range(3):
        jobs.append((f"saddle_creak_{v + 1}", lambda v=v: saddle_creak(v), "oneshot", SR))
    for v in range(3):
        jobs.append((f"tack_jingle_{v + 1}", lambda v=v: tack_jingle(v), "oneshot", SR))
    for v in range(3):
        jobs.append((f"gallop_breath_{v + 1}", lambda v=v: gallop_breath(v), "oneshot", SR))
    jobs.append(("land_thud", land_thud, "oneshot", SR))
    for v in range(4):
        jobs.append((f"hoof_sand_{v + 1}", lambda v=v: hoof_sand(v), "oneshot", SR))
    jobs += [
        ("birds_day_loop", birds_day_loop, "loop", AMB_SR),
        ("crickets_night_loop", crickets_night_loop, "loop", SR),
        ("river_loop", river_loop, "loop", SR),
    ]
    for v in range(3):
        jobs.append((f"thunder_{v + 1}", lambda v=v: thunder(v), "oneshot", SR))
    jobs.append(("rain_heavy_loop", rain_heavy_loop, "loop", SR))
    for v in range(2):
        jobs.append((f"wind_gust_{v + 1}", lambda v=v: wind_gust(v), "oneshot", SR))
    jobs += [
        ("grass_rustle_loop", grass_rustle_loop, "loop", SR),
        ("fly_wind_loop", fly_wind_loop, "loop", SR),
        ("crystal_wing_flap", crystal_wing_flap, "oneshot", SR),
        ("crowd_cheer", crowd_cheer, "oneshot", SR),
        ("distant_neigh", distant_neigh, "oneshot", SR),
        ("eagle_cry", eagle_cry, "oneshot", SR),
        ("whoosh_pass", whoosh_pass, "oneshot", SR),
        ("splash_big", splash_big, "oneshot", SR),
    ]

    rows = []
    for name, fn, kind, sr in jobs:
        x = np.asarray(fn(), dtype=float)
        peak = PEAKS.get(name, SFX_PEAK_DB)
        if kind == "oneshot":
            x = hp(x, 20, sr=sr)  # DC safety
            x = fade_edges(x, 2.0, sr)
        else:
            x = circ_shape(x, lambda f: g_hp(f, 20, 2), sr)
        x = normalize(x, peak)
        path = os.path.join(out, name + ".wav")
        write_wav(path, x, sr)
        seam = seam_ratio(x) if kind == "loop" else None
        rows.append((name + ".wav", path, kind, seam))
        print(f"  wrote {name}.wav", flush=True)

    print()
    print(f"{'file':<26}{'kind':<9}{'ch':>3}{'rate':>7}{'dur(s)':>9}{'size(KB)':>10}{'seam':>7}")
    print("-" * 71)
    total = 0
    problems = []
    for fname, path, kind, seam in rows:
        try:
            with wave.open(path, "rb") as w:
                ch, sw, fr, nf = w.getnchannels(), w.getsampwidth(), w.getframerate(), w.getnframes()
                data = np.frombuffer(w.readframes(nf), dtype="<i2")
            if sw != 2 or ch != 1:
                problems.append(f"{fname}: {ch} ch, sample width {sw}")
            if len(data) != nf or nf == 0:
                problems.append(f"{fname}: frame count mismatch")
            if np.max(np.abs(data.astype(int))) >= 32767:
                problems.append(f"{fname}: clipping")
        except Exception as e:  # pragma: no cover
            problems.append(f"{fname}: failed to read ({e})")
            continue
        size = os.path.getsize(path)
        total += size
        seam_s = f"{seam:5.2f}" if seam is not None else "    -"
        if seam is not None and seam > 1.0:
            problems.append(f"{fname}: loop seam jump ratio {seam:.2f}")
        print(f"{fname:<26}{kind:<9}{ch:>3}{fr:>7}{nf / fr:>9.3f}{size / 1024:>10.1f}{seam_s:>7}")
    print("-" * 71)
    print(f"{len(rows)} files, total {total / 1024 / 1024:.2f} MB  (scipy: {ga.HAVE_SCIPY})")
    print("seam = |last-first sample| / 99th pct of sample steps (<1 means no click)")
    if problems:
        print("PROBLEMS:")
        for p in problems:
            print("  " + p)
        sys.exit(1)
    print("All files verified with the wave module.")


if __name__ == "__main__":
    main()
