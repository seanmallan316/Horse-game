#!/usr/bin/env python3
"""Procedural audio generator for the horse-riding game.

Synthesizes every sound effect, ambience loop and music loop used by the game
and writes them as 16-bit PCM WAV files into assets/audio/.

    python3 tools/gen_audio.py            # writes into <repo>/assets/audio
    python3 tools/gen_audio.py OUT_DIR    # writes somewhere else

Requirements: numpy. scipy.signal is used for IIR filtering when available;
otherwise an equivalent numpy-only fallback is used (slower, same result
up to tiny truncation differences).

Everything is deterministic (fixed seeds). Loops are rendered *circularly*
(events that run past the end wrap around to the start, ambience noise is
filtered in the frequency domain over exactly one loop period, reverb is a
circular convolution), so the last sample flows straight into the first and
the files loop without a click or a gap.

Sample rates: SFX and ambience are 44100 Hz mono. Music is stereo at the
reduced rates in MUSIC_RATES (16000 / 22050 Hz) to keep the total asset size
near the ~12 MB budget; Godot resamples at playback. Set the rates to 44100
for full-band music (the three music files then take about 24 MB).
"""

import os
import sys
import wave

import numpy as np

try:
    if os.environ.get("GEN_AUDIO_NO_SCIPY"):
        raise ImportError("scipy disabled by GEN_AUDIO_NO_SCIPY")
    from scipy.signal import lfilter as _sp_lfilter
    HAVE_SCIPY = True
except Exception:  # pragma: no cover - fallback path
    HAVE_SCIPY = False

SR = 44100
MUSIC_SR = 22050
# Per-track music rates. The two ambient tracks have almost no content above
# ~6 kHz (dark pads, soft plucks, damped reverb), so 16 kHz loses nothing
# audible and keeps the total asset size near the ~12 MB budget. The race
# track keeps 22050 Hz for its hi-hats and bright stabs.
MUSIC_RATES = {"music_explore": 16000, "music_race": 22050, "music_mystery": 16000}
SFX_PEAK_DB = -3.0
MUSIC_PEAK_DB = -6.0

HERE = os.path.dirname(os.path.abspath(__file__))
DEFAULT_OUT = os.path.normpath(os.path.join(HERE, "..", "assets", "audio"))


# ---------------------------------------------------------------------------
# Basic DSP helpers
# ---------------------------------------------------------------------------

def rng_for(name, variant=0):
    """Deterministic RNG per sound (stable across Python runs)."""
    seed = (sum((i + 1) * ord(c) for i, c in enumerate(name)) * 7919 + variant * 104729) % (2**32)
    return np.random.default_rng(seed)


def nsamp(dur, sr=SR):
    return int(round(dur * sr))


def tvec(dur, sr=SR):
    return np.arange(nsamp(dur, sr)) / sr


def mtof(m):
    return 440.0 * 2.0 ** ((np.asarray(m, dtype=float) - 69.0) / 12.0)


def _fft_conv(x, h):
    n = len(x) + len(h) - 1
    nfft = 1 << (n - 1).bit_length()
    y = np.fft.irfft(np.fft.rfft(x, nfft) * np.fft.rfft(h, nfft), nfft)
    return y[:n]


def lfilter(b, a, x):
    x = np.asarray(x, dtype=float)
    if HAVE_SCIPY:
        return _sp_lfilter(b, a, x)
    # numpy fallback: compute truncated impulse response, then FFT-convolve.
    b = np.asarray(b, float) / a[0]
    a = np.asarray(a, float) / a[0]
    L = 32768
    imp = np.zeros(L)
    imp[0] = 1.0
    h = np.zeros(L)
    z1 = z2 = 0.0  # transposed direct form II, order <= 2
    b0, b1, b2 = (list(b) + [0, 0])[:3]
    a1, a2 = (list(a) + [0, 0])[1:3]
    for i in range(L):
        xi = imp[i]
        yi = b0 * xi + z1
        z1 = b1 * xi - a1 * yi + z2
        z2 = b2 * xi - a2 * yi
        h[i] = yi
        if i > 2000 and abs(yi) < 1e-9 and abs(z1) < 1e-9 and abs(z2) < 1e-9:
            h = h[:i + 1]
            break
    return _fft_conv(x, h)[:len(x)]


def _biquad_coefs(kind, f0, q, sr, gain_db=0.0):
    f0 = min(max(f0, 5.0), 0.47 * sr)
    w0 = 2 * np.pi * f0 / sr
    cw, sw = np.cos(w0), np.sin(w0)
    alpha = sw / (2 * q)
    if kind == "lp":
        b = [(1 - cw) / 2, 1 - cw, (1 - cw) / 2]
        a = [1 + alpha, -2 * cw, 1 - alpha]
    elif kind == "hp":
        b = [(1 + cw) / 2, -(1 + cw), (1 + cw) / 2]
        a = [1 + alpha, -2 * cw, 1 - alpha]
    elif kind == "bp":  # 0 dB peak gain
        b = [alpha, 0.0, -alpha]
        a = [1 + alpha, -2 * cw, 1 - alpha]
    elif kind == "peak":
        A = 10 ** (gain_db / 40)
        b = [1 + alpha * A, -2 * cw, 1 - alpha * A]
        a = [1 + alpha / A, -2 * cw, 1 - alpha / A]
    else:
        raise ValueError(kind)
    return np.array(b) / a[0], np.array(a) / a[0]


def lp(x, f, q=0.707, sr=SR):
    return lfilter(*_biquad_coefs("lp", f, q, sr), x)


def hp(x, f, q=0.707, sr=SR):
    return lfilter(*_biquad_coefs("hp", f, q, sr), x)


def bp(x, f, q=1.0, sr=SR):
    return lfilter(*_biquad_coefs("bp", f, q, sr), x)


def peq(x, f, q, gain_db, sr=SR):
    return lfilter(*_biquad_coefs("peak", f, q, sr, gain_db), x)


def lp4(x, f, sr=SR):
    return lp(lp(x, f, 0.54, sr), f, 1.31, sr)


def hp4(x, f, sr=SR):
    return hp(hp(x, f, 0.54, sr), f, 1.31, sr)


def circ_shape(x, gain_fn, sr=SR):
    """Zero-phase filtering over exactly one period (for seamless loops)."""
    n = len(x)
    X = np.fft.rfft(x)
    f = np.fft.rfftfreq(n, 1.0 / sr)
    return np.fft.irfft(X * gain_fn(f), n)


def g_lp(f, fc, order=2):
    return 1.0 / np.sqrt(1.0 + (f / fc) ** (2 * order))


def g_hp(f, fc, order=2):
    with np.errstate(divide="ignore"):
        r = np.where(f > 0, fc / np.maximum(f, 1e-9), 1e9)
    return 1.0 / np.sqrt(1.0 + r ** (2 * order))


def g_bump(f, fc, width):
    return np.exp(-0.5 * ((f - fc) / width) ** 2)


def periodic_lfo(n, cutoff_hz, rng, sr=SR):
    """Smooth random control signal in [0,1] that is periodic over n samples."""
    x = rng.standard_normal(n)
    y = circ_shape(x, lambda f: np.exp(-0.5 * (f / cutoff_hz) ** 2) * (f > 0), sr)
    y -= y.min()
    return y / max(y.max(), 1e-12)


def smooth_noise(n, cutoff_hz, rng, sr=SR):
    """Smoothed zero-mean noise, unit-ish std (non-periodic use is fine too)."""
    x = rng.standard_normal(n)
    y = circ_shape(x, lambda f: np.exp(-0.5 * (f / cutoff_hz) ** 2) * (f > 0), sr)
    return y / (np.std(y) + 1e-12)


def env_ad(n, attack, decay_tau, sr=SR, curve=1.0):
    t = np.arange(n) / sr
    a = np.clip(t / max(attack, 1e-6), 0, 1) ** curve
    d = np.exp(-np.maximum(t - attack, 0) / decay_tau)
    return a * d


def env_adsr(n, a, d, s, r, hold, sr=SR):
    """Attack, decay to sustain, hold until `hold` seconds, then release r."""
    t = np.arange(n) / sr
    e = np.where(t < a, t / max(a, 1e-6), s + (1 - s) * np.exp(-(t - a) / max(d, 1e-6)))
    rel = np.where(t > hold, np.exp(-(t - hold) / max(r, 1e-6)), 1.0)
    return e * rel


def smoothstep(x):
    x = np.clip(x, 0, 1)
    return x * x * (3 - 2 * x)


def fade_edges(x, ms=2.0, sr=SR):
    n = max(1, int(sr * ms / 1000))
    x = x.copy()
    r = np.linspace(0, 1, n)
    if x.ndim == 1:
        x[:n] *= r
        x[-n:] *= r[::-1]
    else:
        x[:n] *= r[:, None]
        x[-n:] *= r[::-1, None]
    return x


def normalize(x, peak_db):
    p = np.max(np.abs(x))
    if p < 1e-12:
        return x
    return x * (10 ** (peak_db / 20) / p)


def reverb_ir(sr, rt60, rng, predelay=0.015, damp_hz=5000, length=None, stereo=False):
    n = int(sr * (length if length else rt60 * 1.1))
    t = np.arange(n) / sr
    env = np.exp(-6.91 * t / rt60)
    outs = []
    for _ in range(2 if stereo else 1):
        noise = rng.standard_normal(n)
        dark = lp(lp(noise, damp_hz * 0.35, 0.7, sr), damp_hz * 0.35, 0.7, sr)
        bright = lp(noise, damp_hz, 0.7, sr)
        w = np.exp(-t / (rt60 * 0.22))
        ir = (w * bright + (1 - w) * dark * 1.4) * env
        # soften the onset so the reverb blooms rather than clicks
        ir *= smoothstep(t / 0.012)
        ir = np.concatenate([np.zeros(int(predelay * sr)), ir])
        ir /= np.sqrt(np.sum(ir ** 2))
        outs.append(ir)
    return outs if stereo else outs[0]


def add_reverb(x, wet, rt60, rng, sr=SR, damp_hz=6000, tail=None):
    """Linear reverb for one-shots; output is extended by `tail` seconds."""
    ir = reverb_ir(sr, rt60, rng, damp_hz=damp_hz)
    tail_n = nsamp(tail if tail is not None else 0.0, sr)
    xp = np.concatenate([x, np.zeros(tail_n)])
    w = _fft_conv(xp, ir)[:len(xp)]
    return xp + wet * w * 0.35


def circ_conv(x, h):
    n = len(x)
    if len(h) > n:
        h2 = np.zeros(n)
        for i in range(0, len(h), n):
            seg = h[i:i + n]
            h2[:len(seg)] += seg
        h = h2
    return np.fft.irfft(np.fft.rfft(x) * np.fft.rfft(h, n), n)


def circ_add(buf, sig, start):
    """Add sig into buf starting at `start`, wrapping around the end."""
    n = len(buf)
    start %= n
    pos = 0
    while pos < len(sig):
        i0 = (start + pos) % n
        m = min(n - i0, len(sig) - pos)
        buf[i0:i0 + m] += sig[pos:pos + m]
        pos += m


def put(y, s, i):
    """Add s into y starting at sample i, truncating at the end of y."""
    if i >= len(y):
        return
    m = min(len(s), len(y) - i)
    y[i:i + m] += s[:m]


def write_wav(path, x, sr=SR):
    x = np.asarray(x, dtype=float)
    x = np.clip(x, -1.0, 1.0)
    data = np.round(x * 32767.0).astype("<i2")
    ch = 1 if data.ndim == 1 else data.shape[1]
    with wave.open(path, "wb") as w:
        w.setnchannels(ch)
        w.setsampwidth(2)
        w.setframerate(sr)
        w.writeframes(data.tobytes())


# ---------------------------------------------------------------------------
# Oscillators / instruments
# ---------------------------------------------------------------------------

def saw_blep(freq, n, sr, phase0=0.0):
    """Band-limited (polyBLEP) sawtooth; freq may be scalar or array."""
    f = np.broadcast_to(np.asarray(freq, dtype=float), (n,))
    dt = f / sr
    ph = (phase0 + np.cumsum(dt) - dt[0]) % 1.0
    y = 2.0 * ph - 1.0
    m = ph < dt
    tt = ph[m] / dt[m]
    y[m] -= tt + tt - tt * tt - 1.0
    m = ph > 1.0 - dt
    tt = (ph[m] - 1.0) / dt[m]
    y[m] -= tt * tt + tt + tt + 1.0
    return y


def ks_pluck(freq, dur, sr, rng, t60=2.5, bright=0.6, pick_pos=0.18):
    """Karplus-Strong plucked string, vectorized per period block, pitch-corrected."""
    P = max(2, int(np.floor(sr / freq)))
    f_gen = sr / P
    step = freq / f_gen  # <= 1 : playback slower to lower pitch to target
    n_out = nsamp(dur, sr)
    L = int(n_out * step) + P + 4
    # per-sample loss so the note reaches -60 dB after t60 seconds
    g = 0.001 ** (1.0 / (f_gen * t60 * 1.0))
    g = min(g, 0.99995)
    exc = rng.uniform(-1, 1, P)
    # soften excitation (finger / soft pick)
    k = max(1, int(round((1 - bright) * 6)))
    if k > 1:
        exc = np.convolve(np.concatenate([exc, exc[:k]]), np.ones(k) / k, mode="valid")[:P]
    # pluck-position comb (removes some harmonics, more guitar-like)
    d = max(1, int(P * pick_pos))
    exc = exc - np.roll(exc, d) * 0.9
    exc -= exc.mean()
    y = np.zeros(L + 1)
    y[1:P + 1] = exc
    for s in range(P + 1, L + 1, P):
        e = min(s + P, L + 1)
        m = e - s
        y[s:e] = g * (0.5 * y[s - P:s - P + m] + 0.5 * y[s - P - 1:s - P - 1 + m])
    y = y[1:]
    pos = np.arange(n_out) * step
    out = np.interp(pos, np.arange(L), y)
    # body: gentle low-mid resonance and top-end roll-off
    out = peq(out, 190, 1.2, 4.0, sr)
    out = lp(out, min(5200, 0.45 * sr), 0.7, sr)
    att = smoothstep(np.arange(n_out) / (0.003 * sr))
    return out * att


def bell(freq, dur, sr, ratios, amps, taus, attack=0.002, detune_rng=None):
    t = np.arange(nsamp(dur, sr)) / sr
    y = np.zeros_like(t)
    for r, a, tau in zip(ratios, amps, taus):
        f = freq * r
        if f >= 0.45 * sr:
            continue
        ph = detune_rng.uniform(0, 2 * np.pi) if detune_rng is not None else 0.0
        y += a * np.sin(2 * np.pi * f * t + ph) * np.exp(-t / tau)
    return y * smoothstep(t / attack)


def glass_tone(freq, dur, sr, rng, attack=0.6, tau=2.0, shimmer=0.25):
    t = np.arange(nsamp(dur, sr)) / sr
    ratios = [1.0, 2.32, 4.25, 6.63]
    amps = [1.0, 0.32, 0.12, 0.05]
    y = np.zeros_like(t)
    for r, a in zip(ratios, amps):
        f = freq * r * (1 + rng.uniform(-0.0015, 0.0015))
        if f >= 0.45 * sr:
            continue
        y += a * np.sin(2 * np.pi * f * t + rng.uniform(0, 6.28)) * np.exp(-t * r ** 0.5 / tau)
    trem = 1.0 + shimmer * np.sin(2 * np.pi * rng.uniform(4.5, 7.0) * t + rng.uniform(0, 6.28))
    env = smoothstep(t / attack)
    return y * env * trem


def pad_note(freq, dur, sr, rng, attack, release, hold, cutoff=1400.0, voices=3,
             detune_cents=8.0, bright_swell=0.0):
    """Warm detuned-saw pad note. Returns (left, right)."""
    n = nsamp(dur, sr)
    t = np.arange(n) / sr
    L = np.zeros(n)
    R = np.zeros(n)
    for v in range(voices):
        c = (v - (voices - 1) / 2) * detune_cents * 2 / max(voices - 1, 1)
        drift = 1 + 0.0015 * np.sin(2 * np.pi * rng.uniform(0.08, 0.2) * t + rng.uniform(0, 6.28))
        f = freq * 2 ** (c / 1200) * drift
        s = saw_blep(f, n, sr, rng.uniform())
        pan = (v - (voices - 1) / 2) / max((voices - 1) / 2, 1) * 0.6
        th = (pan + 1) * np.pi / 4
        L += s * np.cos(th)
        R += s * np.sin(th)
    env = smoothstep(np.clip(t / attack, 0, 1)) * np.where(
        t > hold, np.exp(-(t - hold) / (release / 3.0)), 1.0)
    out = []
    for ch in (L, R):
        dark = lp(lp(ch, cutoff * 0.55, 0.6, sr), cutoff * 0.55, 0.6, sr)
        if bright_swell > 0:
            bright = lp(lp(ch, cutoff * 1.6, 0.6, sr), cutoff * 1.6, 0.6, sr)
            w = bright_swell * smoothstep(np.clip(t / (attack * 1.2), 0, 1))
            ch = dark * (1 - w) + bright * w
        else:
            ch = dark
        out.append(ch * env / voices)
    return out[0], out[1]


def pan_gains(p):
    th = (p + 1) * np.pi / 4
    return np.cos(th), np.sin(th)


# ---------------------------------------------------------------------------
# Hooves
# ---------------------------------------------------------------------------

def crackle_grains(n, rng, count, t0, t1, glen=(0.0008, 0.004), sr=SR, decay=0.03):
    out = np.zeros(n)
    for _ in range(count):
        st = int(rng.uniform(t0, t1) * sr)
        gl = int(rng.uniform(*glen) * sr)
        if st + gl >= n:
            continue
        amp = rng.lognormal(0, 0.6) * np.exp(-(st / sr - t0) / decay)
        out[st:st + gl] += amp * rng.standard_normal(gl) * np.hanning(gl)
    return out


def hoof_grass(v):
    rng = rng_for("hoof_grass", v)
    dur = [0.22, 0.20, 0.24, 0.21][v]
    n = nsamp(dur)
    t = np.arange(n) / SR
    f0 = [86, 78, 98, 72][v] * rng.uniform(0.97, 1.03)
    # dull thump: pitch-dropping sine + low-passed noise body
    fsw = f0 * (1 + 0.7 * np.exp(-t / 0.008))
    ph = 2 * np.pi * np.cumsum(fsw) / SR
    body = np.sin(ph) * env_ad(n, 0.0015, 0.038 + 0.006 * v)
    body += 0.25 * np.sin(2.3 * ph) * env_ad(n, 0.001, 0.015)
    thud = lp(rng.standard_normal(n), 180, 0.9) * env_ad(n, 0.002, 0.03) * 2.2
    # turf / soil: low-mid muffled noise
    soil = bp(rng.standard_normal(n), rng.uniform(380, 620), 0.9) * env_ad(n, 0.003, 0.045) * 0.5
    # grass blades crunch: sparse filtered crackle
    cr = crackle_grains(n, rng, 55, 0.004, 0.11, decay=0.05)
    cr = bp(hp(cr, 1400), rng.uniform(2600, 4200), 0.8) * 0.35
    swish = hp(rng.standard_normal(n), 2500) * env_ad(n, 0.01, 0.05) * 0.06
    y = body * 0.9 + thud + soil + cr + swish
    return lp(y, 7500)


def hoof_dirt(v):
    rng = rng_for("hoof_dirt", v)
    dur = [0.19, 0.21, 0.18, 0.2][v]
    n = nsamp(dur)
    t = np.arange(n) / SR
    f0 = [108, 118, 100, 126][v] * rng.uniform(0.97, 1.03)
    fsw = f0 * (1 + 0.9 * np.exp(-t / 0.006))
    ph = 2 * np.pi * np.cumsum(fsw) / SR
    body = np.sin(ph) * env_ad(n, 0.001, 0.026)
    body += 0.3 * np.sin(1.9 * ph + 0.5) * env_ad(n, 0.001, 0.012)
    thud = bp(rng.standard_normal(n), rng.uniform(230, 320), 1.2) * env_ad(n, 0.001, 0.022) * 1.6
    knock = hp(rng.standard_normal(n), 600) * env_ad(n, 0.0005, 0.004) * 0.5
    grit = crackle_grains(n, rng, 70, 0.002, 0.08, glen=(0.0004, 0.0018), decay=0.035)
    grit = hp(grit, 2200) * 0.22
    sand = bp(rng.standard_normal(n), 3500, 0.6) * env_ad(n, 0.004, 0.05) * 0.05
    y = body + thud + knock + grit + sand
    return lp(y, 9000)


def hoof_rock(v):
    rng = rng_for("hoof_rock", v)
    dur = [0.2, 0.18, 0.22, 0.19][v]
    n = nsamp(dur)
    t = np.arange(n) / SR
    # sharp click transient
    click = np.zeros(n)
    k = int(0.0012 * SR)
    click[:k] = rng.standard_normal(k) * np.hanning(2 * k)[k:]
    click = hp(click, 2500) * 1.3
    # hollow wood-like resonances
    base = [410, 360, 470, 520][v] * rng.uniform(0.97, 1.03)
    modes = [(base, 1.0, 0.028), (base * 1.47, 0.55, 0.02), (base * 2.21, 0.3, 0.012),
             (base * 0.62, 0.45, 0.035), (base * 3.4, 0.15, 0.006)]
    res = np.zeros(n)
    for f, a, tau in modes:
        fs = f * (1 + 0.04 * np.exp(-t / 0.004))
        res += a * np.sin(2 * np.pi * np.cumsum(fs) / SR + rng.uniform(0, 6.28)) * np.exp(-t / tau)
    res *= smoothstep(t / 0.0006)
    # little stone grit and low knock
    grit = hp(crackle_grains(n, rng, 20, 0.001, 0.03, glen=(0.0003, 0.001), decay=0.02), 3000) * 0.25
    knock = np.sin(2 * np.pi * 140 * t) * env_ad(n, 0.0008, 0.018) * 0.5
    y = click + res * 0.8 + grit + knock
    # second softer contact (hoof rocks heel-to-toe) on some variants
    if v in (1, 3):
        off = int(rng.uniform(0.018, 0.028) * SR)
        y[off:] += 0.35 * (res[:n - off] * 0.8 + click[:n - off])
    return lp(y, 11000)


def hoof_water(v):
    rng = rng_for("hoof_water", v)
    dur = 0.36
    n = nsamp(dur)
    t = np.arange(n) / SR
    noise = rng.standard_normal(n)
    # splash: bright burst sweeping darker
    bright = bp(noise, 2600, 0.6)
    dark = bp(noise, 900, 0.8)
    w = np.exp(-t / 0.05)
    splash = (bright * w + dark * (1 - w)) * env_ad(n, 0.004, 0.07, curve=0.7)
    # droplets falling back
    drops = hp(crackle_grains(n, rng, 60, 0.03, 0.3, glen=(0.001, 0.004), decay=0.12), 1800) * 0.35
    # bubbles: upward chirping damped sines
    bub = np.zeros(n)
    for _ in range(int(rng.integers(7, 12))):
        st = int(rng.uniform(0.02, 0.26) * SR)
        f = rng.uniform(550, 1800)
        L = int(rng.uniform(0.02, 0.05) * SR)
        if st + L >= n:
            continue
        tt = np.arange(L) / SR
        fs = f * (1 + 6.0 * tt)
        bub[st:st + L] += rng.uniform(0.3, 1.0) * np.sin(2 * np.pi * np.cumsum(fs) / SR) * np.exp(-tt / 0.012)
    thud = lp(noise, 160) * env_ad(n, 0.003, 0.03) * 1.2
    y = splash * 1.2 + drops + bub * 0.22 + thud
    return lp(hp(y, 90), 9500)


# ---------------------------------------------------------------------------
# Ambience loops (circular -> seamless)
# ---------------------------------------------------------------------------

def wind_loop():
    rng = rng_for("wind_loop")
    n = nsamp(8.0)
    gust = periodic_lfo(n, 0.22, rng)
    gust2 = periodic_lfo(n, 0.6, rng)
    g = 0.35 + 0.65 * (0.7 * gust + 0.3 * gust2)
    with np.errstate(divide="ignore"):
        base = circ_shape(rng.standard_normal(n),
                          lambda f: g_hp(f, 70) * g_lp(f, 650, 2) / np.sqrt(np.maximum(f, 20) / 100))
    mid = circ_shape(rng.standard_normal(n),
                     lambda f: g_hp(f, 350, 2) * g_lp(f, 1800, 2))
    whistle = circ_shape(rng.standard_normal(n),
                         lambda f: g_bump(f, 720, 60) + 0.6 * g_bump(f, 1150, 45))
    base /= np.std(base)
    mid /= np.std(mid)
    whistle /= np.std(whistle)
    y = base * g + 0.45 * mid * g ** 2 + 0.07 * whistle * g ** 4
    return y


def rush_loop():
    rng = rng_for("rush_loop")
    n = nsamp(4.0)
    air = circ_shape(rng.standard_normal(n),
                     lambda f: g_hp(f, 600, 2) * g_lp(f, 11000, 1) * (0.6 + g_bump(f, 3200, 1600)))
    air /= np.std(air)
    swirl = 0.6 + 0.4 * periodic_lfo(n, 1.6, rng)
    flutter = periodic_lfo(n, 7.0, rng)
    rumble = circ_shape(rng.standard_normal(n), lambda f: g_hp(f, 35, 2) * g_lp(f, 170, 2))
    rumble /= np.std(rumble)
    hiss = circ_shape(rng.standard_normal(n), lambda f: g_hp(f, 5000, 2))
    hiss /= np.std(hiss)
    y = air * swirl + 0.9 * rumble * (0.3 + 0.7 * flutter) + 0.25 * hiss * swirl ** 2
    return y


def rain_loop():
    rng = rng_for("rain_loop")
    n = nsamp(6.0)
    bed = circ_shape(rng.standard_normal(n),
                     lambda f: g_hp(f, 900, 2) * g_lp(f, 8000, 2) * (0.5 + g_bump(f, 4500, 2000)))
    bed /= np.std(bed)
    bed *= 0.75 + 0.25 * periodic_lfo(n, 0.5, rng)
    drops = np.zeros(n)
    pings = np.zeros(n)
    for _ in range(int(6.0 * 95)):
        st = int(rng.uniform(0, n))
        L = int(rng.uniform(0.002, 0.009) * SR)
        a = rng.lognormal(-0.3, 0.7)
        g = rng.standard_normal(L) * np.exp(-np.arange(L) / (L / 3.5))
        circ_add(drops, a * g, st)
        if rng.uniform() < 0.12:
            L2 = int(0.02 * SR)
            tt = np.arange(L2) / SR
            f = rng.uniform(2200, 5200)
            circ_add(pings, a * 0.35 * np.sin(2 * np.pi * f * tt) * np.exp(-tt / 0.004), st)
    drops = circ_shape(drops, lambda f: g_hp(f, 1200, 2) * g_lp(f, 7000, 2))
    # a few closer, heavier drops on leaves
    near = np.zeros(n)
    for _ in range(int(6.0 * 6)):
        st = int(rng.uniform(0, n))
        L = int(0.012 * SR)
        circ_add(near, rng.uniform(0.5, 1.2) * rng.standard_normal(L) * np.exp(-np.arange(L) / (L / 4)), st)
    near = circ_shape(near, lambda f: g_bump(f, 1300, 600))
    y = bed * 0.5 + drops / (np.std(drops) + 1e-9) * 0.35 + pings * 0.35 + near * 0.9
    # gentle soft-knee limiting so isolated close drops don't dominate the level
    s = 4.0 * np.std(y)
    return s * np.tanh(y / s)


def breath_loop():
    rng = rng_for("breath_loop")
    n = nsamp(2.0)
    y = np.zeros(n)
    for i in range(4):
        exhale = i % 2 == 0
        L = nsamp(0.34 if exhale else 0.26)
        t = np.arange(L) / SR
        noise = rng.standard_normal(L)
        if exhale:
            src = (bp(noise, 320, 1.6) * 1.3 + bp(noise, 950, 2.5) * 0.9 +
                   bp(noise, 2300, 2.0) * 0.45 + hp(noise, 3500) * 0.1)
            huff = lp(rng.standard_normal(L), 220) * 1.6
            env = smoothstep(t / 0.035) * np.exp(-np.maximum(t - 0.05, 0) / 0.09)
            flut = 1 - 0.25 * (0.5 + 0.5 * np.sin(2 * np.pi * 24 * t))
            puff = (src + huff) * env * flut * rng.uniform(0.9, 1.05)
        else:
            src = bp(noise, 600, 1.4) * 0.8 + bp(noise, 1800, 2.0) * 0.6 + hp(noise, 3000) * 0.15
            env = smoothstep(t / 0.08) * np.exp(-np.maximum(t - 0.09, 0) / 0.06)
            puff = src * env * 0.42
        st = int((i * 0.5 + rng.uniform(-0.01, 0.01)) * SR)
        circ_add(y, puff, st)
    return circ_shape(y, lambda f: g_hp(f, 60, 2) * g_lp(f, 9000, 2))


# ---------------------------------------------------------------------------
# Horse vocalizations
# ---------------------------------------------------------------------------

def snort():
    rng = rng_for("snort")
    dur = 0.62
    n = nsamp(dur)
    t = np.arange(n) / SR
    noise = rng.standard_normal(n)
    nasal = (bp(noise, 340, 2.0) * 1.2 + bp(noise, 1100, 3.0) * 1.0 +
             bp(noise, 2600, 2.5) * 0.55 + hp(noise, 4000) * 0.12)
    rate = 25 + 2.5 * smooth_noise(n, 3.0, rng) - 4 * t
    fph = 2 * np.pi * np.cumsum(rate) / SR
    flap = 0.5 + 0.5 * np.sin(fph)
    flutter = 0.3 + 0.7 * flap ** 2
    # "brrr" body: flapping nostril pulses through a low resonance
    pulses = np.zeros(n)
    idx = np.where(np.diff(np.floor(fph / (2 * np.pi))) > 0)[0]
    pulses[idx] = rng.uniform(0.6, 1.0, len(idx))
    brr = bp(pulses, 130, 2.5) * 6 + bp(pulses, 420, 3) * 2.5
    env = smoothstep(t / 0.02) * np.where(t < 0.16, 1.0, np.exp(-(t - 0.16) / 0.13))
    y = (nasal * flutter * 1.0 + brr * flutter) * env
    # short preceding intake click
    y += hp(rng.standard_normal(n), 1500) * env_ad(n, 0.002, 0.01) * 0.2
    return lp(hp(y, 70), 9000)


def whinny():
    rng = rng_for("whinny")
    dur = 1.45
    n = nsamp(dur)
    t = np.arange(n) / SR
    kt = [0.0, 0.07, 0.28, 0.48, 0.72, 0.98, 1.2, 1.45]
    kf = [640, 820, 1100, 1060, 900, 720, 560, 500]
    f0 = np.interp(t, kt, kf)
    # vibrato/trill: rate and depth increase toward the end ("hi-hi-hi-hi")
    vr = np.interp(t, [0, 0.5, 1.45], [7.0, 9.5, 12.0])
    vph = 2 * np.pi * np.cumsum(vr) / SR
    vdepth = np.interp(t, [0, 0.35, 0.8, 1.45], [0.012, 0.03, 0.08, 0.11])
    jitter = 0.008 * smooth_noise(n, 40, rng)
    f = f0 * (1 + vdepth * np.sin(vph) + jitter)
    ph = 2 * np.pi * np.cumsum(f) / SR

    formants = [(780, 260, 1.0), (1900, 420, 0.7), (3100, 600, 0.35), (4300, 800, 0.15)]

    def fgain(freq):
        g = 0.05 * np.ones_like(freq)
        for F, B, A in formants:
            g = g + A / (1 + ((freq - F) / B) ** 2)
        return g

    voiced = np.zeros(n)
    for k in range(1, 14):
        fk = k * f
        amp = fgain(fk) * k ** -0.9 * (fk < 11000)
        voiced += amp * np.sin(k * ph + rng.uniform(0, 6.28))
    # period-doubling roughness and a second, independent low "voice" (biphonation)
    rough = np.interp(t, [0, 0.2, 0.5, 0.9, 1.45], [0.0, 0.25, 0.4, 0.2, 0.1])
    voiced *= 1 + rough * np.sin(ph / 2)
    g0 = 0.41 * f0 * (1 + 0.03 * np.sin(2 * np.pi * 5.3 * t)) * (1 + 0.006 * smooth_noise(n, 25, rng))
    gph = 2 * np.pi * np.cumsum(g0) / SR
    low = np.zeros(n)
    for k in range(1, 8):
        gk = k * g0
        low += fgain(gk) * k ** -1.1 * np.sin(k * gph)
    low *= np.interp(t, [0, 0.12, 0.3, 0.8, 1.1, 1.45], [0, 0.15, 0.45, 0.35, 0.15, 0.05])

    # amplitude: tremolo locked to vibrato, growing pulses at the tail
    trem_d = np.interp(t, [0, 0.4, 0.8, 1.45], [0.1, 0.25, 0.6, 0.8])
    trem = 1 - trem_d * (0.5 - 0.5 * np.sin(vph + 0.6))
    env = smoothstep(t / 0.06) * np.interp(t, [0, 0.15, 0.6, 1.0, 1.3, 1.45], [0.6, 1.0, 0.95, 0.7, 0.4, 0.0])
    env *= 1 + 0.08 * smooth_noise(n, 15, rng)  # shimmer
    v = (voiced + low) * trem * env
    # breath noise through same tract
    noise = rng.standard_normal(n)
    breath = bp(noise, 800, 2.0) + bp(noise, 1900, 3.0) * 0.7 + bp(noise, 3100, 3.0) * 0.4 + hp(noise, 5000) * 0.1
    benv = np.interp(t, [0, 0.03, 0.15, 1.1, 1.38, 1.45], [0.0, 0.9, 0.25, 0.25, 0.6, 0.0])
    breath *= benv * (0.7 + 0.3 * trem)
    vn = v / (np.std(v) + 1e-9)
    bn = breath / (np.std(breath) + 1e-9)
    y = vn + 0.28 * bn
    # light "outdoor" ambience
    y = add_reverb(y, 0.18, 0.8, rng, tail=0.0)
    return lp(hp(y, 160), 9000)


# ---------------------------------------------------------------------------
# UI / reward sounds
# ---------------------------------------------------------------------------

def ui_click():
    rng = rng_for("ui_click")
    n = nsamp(0.06)
    t = np.arange(n) / SR
    tick = hp(rng.standard_normal(n), 2500) * env_ad(n, 0.0003, 0.0025)
    tone = np.sin(2 * np.pi * 1850 * t) * env_ad(n, 0.0005, 0.007) * 0.6
    body = np.sin(2 * np.pi * 620 * t) * env_ad(n, 0.0005, 0.01) * 0.4
    return lp(tick * 0.6 + tone + body, 9000)


def ui_confirm():
    rng = rng_for("ui_confirm")
    dur = 0.65
    n = nsamp(dur)
    y = np.zeros(n)
    for f, st, a in [(mtof(81), 0.0, 0.8), (mtof(86), 0.075, 1.0)]:
        s = bell(f, dur - st, SR, [1, 2, 3, 4.2], [1, 0.22, 0.07, 0.03], [0.22, 0.12, 0.07, 0.04],
                 attack=0.004, detune_rng=rng)
        i = nsamp(st)
        put(y, a * s, i)
    y = add_reverb(y, 0.25, 0.6, rng, tail=0.0)
    return lp(y, 10000)


def countdown_beep():
    n = nsamp(0.22)
    t = np.arange(n) / SR
    f = 880.0
    y = np.sin(2 * np.pi * f * t) + 0.3 * np.sin(4 * np.pi * f * t) + 0.12 * np.sin(6 * np.pi * f * t)
    env = smoothstep(t / 0.004) * np.where(t < 0.12, 1.0, np.exp(-(t - 0.12) / 0.025))
    return y * env


def countdown_go():
    n = nsamp(0.6)
    t = np.arange(n) / SR
    f = 1760.0 * (1 + 0.004 * smoothstep(t / 0.05))
    y = np.zeros(n)
    for m, a in [(1.0, 1.0), (0.5, 0.7), (0.75, 0.45)]:
        ph = 2 * np.pi * np.cumsum(f * m) / SR
        y += a * (np.sin(ph) + 0.25 * np.sin(2 * ph) + 0.1 * np.sin(3 * ph))
    y *= 1 + 0.05 * np.sin(2 * np.pi * 6 * t)
    env = smoothstep(t / 0.006) * np.where(t < 0.32, 1.0, np.exp(-(t - 0.32) / 0.07))
    return lp(y * env, 10000)


def checkpoint():
    rng = rng_for("checkpoint")
    dur = 1.0
    n = nsamp(dur)
    y = np.zeros(n)
    ratios = [1, 2.0, 2.76, 5.4, 8.93]
    amps = [1, 0.45, 0.3, 0.12, 0.05]
    taus = [0.35, 0.2, 0.15, 0.06, 0.03]
    for f, st, a in [(mtof(88), 0.0, 0.75), (mtof(93), 0.08, 1.0)]:
        s = bell(f, dur - st, SR, ratios, amps, taus, attack=0.001, detune_rng=rng)
        i = nsamp(st)
        put(y, a * s, i)
    y += hp(rng.standard_normal(n), 6000) * env_ad(n, 0.001, 0.02) * 0.08
    y = add_reverb(y, 0.3, 0.9, rng, tail=0.0)
    return y


def crystal_chime():
    rng = rng_for("crystal_chime")
    dur = 3.0
    n = nsamp(dur)
    t = np.arange(n) / SR
    y = np.zeros(n)
    notes = [86, 90, 93, 98, 102, 105, 97, 93, 100, 98]  # D major colours, high register
    for i, m in enumerate(notes):
        st = 0.02 + i * 0.12 + rng.uniform(0, 0.05)
        L = n - nsamp(st)
        s = glass_tone(mtof(m), L / SR, SR, rng, attack=rng.uniform(0.01, 0.05),
                       tau=rng.uniform(0.6, 1.2), shimmer=0.2)
        a = rng.uniform(0.5, 1.0) * (0.8 ** (i / 3))
        put(y, a * s, nsamp(st))
    # airy shimmer bed
    air = hp(rng.standard_normal(n), 6000) * smoothstep(t / 0.4) * np.exp(-t / 0.9) * 0.08
    y += air * (1 + 0.5 * np.sin(2 * np.pi * 9 * t))
    # soft sub-glow
    y += 0.15 * np.sin(2 * np.pi * mtof(62) * t) * smoothstep(t / 0.5) * np.exp(-t / 1.0)
    y = add_reverb(y, 0.8, 2.2, rng, tail=0.0)
    y *= np.where(t > 2.6, np.cos((t - 2.6) / 0.4 * np.pi / 2) ** 2, 1.0)
    return lp(y, 12000)


def lore_discover():
    rng = rng_for("lore_discover")
    dur = 2.5
    n = nsamp(dur)
    t = np.arange(n) / SR
    y = np.zeros(n)
    for m, a in [(38, 0.9), (45, 0.7), (50, 0.6), (53, 0.45), (57, 0.3)]:
        L, R = pad_note(mtof(m), dur, SR, rng, attack=1.1, release=1.0, hold=1.5,
                        cutoff=700, voices=3, detune_cents=10, bright_swell=0.8)
        y += a * (L + R)
    y += 0.5 * np.sin(2 * np.pi * mtof(26) * t) * smoothstep(t / 1.2)
    breath = bp(rng.standard_normal(n), 700, 1.2) * smoothstep(t / 1.3) * 0.15
    y += breath
    # a faint high glint in the middle
    g = glass_tone(mtof(88), 1.5, SR, rng, attack=0.4, tau=0.8, shimmer=0.3) * 0.12
    i = nsamp(0.9)
    put(y, g, i)
    env = np.where(t < 1.6, 1.0, np.cos(np.clip((t - 1.6) / 0.9, 0, 1) * np.pi / 2) ** 2)
    y = add_reverb(y * env, 0.6, 2.0, rng, tail=0.0)
    y *= np.where(t > 2.2, np.cos((t - 2.2) / 0.3 * np.pi / 2) ** 2, 1.0)
    return hp(y, 30)


def brass_note(freq, dur, sr, rng, hold, attack=0.04, release=0.15):
    n = nsamp(dur, sr)
    t = np.arange(n) / sr
    vib = 1 + 0.004 * np.sin(2 * np.pi * 5.5 * t) * smoothstep((t - 0.25) / 0.3)
    f = freq * vib * (1 - 0.01 * np.exp(-t / 0.03))
    ph = 2 * np.pi * np.cumsum(f) / sr
    bright = smoothstep(t / attack) * (0.65 + 0.35 * np.exp(-t / 0.3))
    y = np.zeros(n)
    for k in range(1, 16):
        if k * freq > 0.45 * sr:
            break
        y += (1.0 / k) * np.exp(-(k - 1) / (0.8 + 5.0 * bright)) * np.sin(k * ph + rng.uniform(0, 0.4))
    env = smoothstep(t / attack) * np.where(t > hold, np.exp(-(t - hold) / release), 1.0)
    return y * env


def reward_fanfare():
    rng = rng_for("reward_fanfare")
    dur = 2.5
    n = nsamp(dur)
    t = np.arange(n) / SR
    y = np.zeros(n)
    arp = [62, 66, 69, 74, 78]
    step = 0.085
    for i, m in enumerate(arp):
        st = i * step
        s = brass_note(mtof(m), 0.4, SR, rng, hold=0.12, attack=0.015, release=0.1)
        b = bell(mtof(m + 12), 0.5, SR, [1, 2, 3], [1, 0.3, 0.1], [0.15, 0.08, 0.05], attack=0.001)
        i0 = nsamp(st)
        put(y, 0.6 * s, i0)
        put(y, 0.18 * b, i0)
    c0 = len(arp) * step
    chord = [50, 57, 62, 66, 69, 74, 78, 81]
    for m in chord:
        L = dur - c0
        s = brass_note(mtof(m) * rng.uniform(0.999, 1.001), L, SR, rng, hold=1.35, attack=0.05, release=0.25)
        i0 = nsamp(c0)
        put(y, (0.45 if m < 60 else 0.35) * s, i0)
    # timpani-ish hit on the chord
    i0 = nsamp(c0)
    L = n - i0
    tt = np.arange(L) / SR
    timp = np.sin(2 * np.pi * np.cumsum(mtof(38) * (1 + 0.15 * np.exp(-tt / 0.03))) / SR) * np.exp(-tt / 0.5)
    timp += lp(rng.standard_normal(L), 400) * np.exp(-tt / 0.06) * 0.6
    y[i0:] += 0.9 * timp
    # sparkling cymbal swell and glints
    cym = hp(rng.standard_normal(L), 5500) * np.exp(-tt / 0.7) * 0.18
    y[i0:] += cym
    for k in range(10):
        st = c0 + 0.05 + k * 0.11 + rng.uniform(0, 0.04)
        m = [86, 90, 93, 98, 102][k % 5]
        b = bell(mtof(m), 0.6, SR, [1, 2.76, 5.4], [1, 0.25, 0.08], [0.2, 0.08, 0.04], attack=0.001)
        j = nsamp(st)
        put(y, 0.12 * (0.85 ** k) * b, j)
    y = add_reverb(y, 0.45, 1.6, rng, tail=0.0)
    y *= np.where(t > 2.2, np.cos((t - 2.2) / 0.3 * np.pi / 2) ** 2, 1.0)
    return lp(hp(y, 40), 12000)


def chest_open():
    rng = rng_for("chest_open")
    dur = 1.9
    n = nsamp(dur)
    t = np.arange(n) / SR
    y = np.zeros(n)
    # creak: stick-slip impulse train through wood resonances
    imp = np.zeros(n)
    tc = 0.02
    while tc < 0.55:
        rate = np.interp(tc, [0, 0.15, 0.35, 0.55], [45, 95, 70, 40])
        tc += (1.0 / rate) * rng.uniform(0.85, 1.15)
        a = np.interp(tc, [0, 0.08, 0.45, 0.55], [0.2, 1.0, 0.8, 0.0]) * rng.uniform(0.6, 1.0)
        imp[int(tc * SR)] += a
    creak = (bp(imp, 230, 6) * 1.0 + bp(imp, 520, 9) * 0.9 + bp(imp, 980, 10) * 0.6 +
             bp(imp, 1750, 7) * 0.35 + hp(imp, 3000) * 0.05)
    y += creak * 3.0
    # lid thunk
    i0 = nsamp(0.58)
    L = n - i0
    tt = np.arange(L) / SR
    thunk = np.sin(2 * np.pi * np.cumsum(120 * (1 + 0.4 * np.exp(-tt / 0.01))) / SR) * np.exp(-tt / 0.06)
    thunk += bp(rng.standard_normal(L), 400, 1.5) * np.exp(-tt / 0.03) * 0.8
    y[i0:] += thunk * 0.9
    # sparkle
    sp = np.zeros(n)
    for k in range(28):
        st = 0.6 + (k / 28) ** 1.3 * 1.0 + rng.uniform(0, 0.05)
        m = rng.choice([86, 90, 93, 98, 102, 105, 110])
        b = bell(mtof(m), 0.45, SR, [1, 2.76], [1, 0.2], [rng.uniform(0.08, 0.2), 0.04], attack=0.001)
        j = nsamp(st)
        if j >= n:
            continue
        put(sp, rng.uniform(0.3, 1.0) * (0.92 ** k) * b, j)
    shimmer = hp(rng.standard_normal(n), 7000) * np.interp(t, [0, 0.6, 0.8, 1.7, 1.9], [0, 0, 1, 0.1, 0]) * 0.1
    y += sp * 0.35 + shimmer
    y = add_reverb(y, 0.3, 1.2, rng, tail=0.0)
    y *= np.where(t > 1.7, np.cos((t - 1.7) / 0.2 * np.pi / 2) ** 2, 1.0)
    return lp(hp(y, 50), 12000)


# ---------------------------------------------------------------------------
# Music (circular rendering -> seamless loops)
# ---------------------------------------------------------------------------

class Mix:
    def __init__(self, n, sr):
        self.n, self.sr = n, sr
        self.L = np.zeros(n)
        self.R = np.zeros(n)
        self.send = np.zeros(n)

    def add(self, sig, t0, pan=0.0, gain=1.0, send=0.2):
        gl, gr = pan_gains(pan)
        st = int(round(t0 * self.sr))
        circ_add(self.L, sig * gain * gl * 1.414, st)
        circ_add(self.R, sig * gain * gr * 1.414, st)
        if send:
            circ_add(self.send, sig * gain * send, st)

    def add_stereo(self, L, R, t0, gain=1.0, send=0.2):
        st = int(round(t0 * self.sr))
        circ_add(self.L, L * gain, st)
        circ_add(self.R, R * gain, st)
        if send:
            circ_add(self.send, (L + R) * 0.5 * gain * send, st)

    def render(self, rng, rt60, wet, damp_hz=5000):
        irL, irR = reverb_ir(self.sr, rt60, rng, predelay=0.025, damp_hz=damp_hz, stereo=True)
        wl = circ_conv(self.send, irL)
        wr = circ_conv(self.send, irR)
        L = self.L + wet * wl
        R = self.R + wet * wr
        # circular DC / rumble removal keeps the loop seamless
        sh = lambda x: circ_shape(x, lambda f: g_hp(f, 28, 2), self.sr)
        return np.stack([sh(L), sh(R)], axis=1)


def music_explore():
    sr = MUSIC_RATES["music_explore"]
    rng = rng_for("music_explore")
    T = 64.0
    n = nsamp(T, sr)
    mx = Mix(n, sr)
    chords = [  # (pad voicing, bass, arpeggio pool)
        ([57, 62, 66, 69], 38, [62, 66, 69, 74, 76, 78]),   # D
        ([54, 59, 62, 66], 35, [59, 62, 66, 71, 73, 74]),   # Bm
        ([55, 59, 62, 67], 43, [55, 59, 62, 67, 69, 71]),   # G
        ([57, 61, 64, 69], 45, [57, 61, 64, 69, 71, 73]),   # A
    ]
    chord_len = 8.0
    for rep in range(2):
        for ci, (voicing, bass, pool) in enumerate(chords):
            t0 = rep * 32.0 + ci * chord_len
            for m in voicing:
                L, R = pad_note(mtof(m), chord_len + 4.0, sr, rng, attack=2.6, release=3.5,
                                hold=chord_len - 0.3, cutoff=1300, voices=3, detune_cents=7,
                                bright_swell=0.35)
                mx.add_stereo(L, R, t0, gain=0.22, send=0.5)
            # warm round bass
            bn = nsamp(chord_len + 2.5, sr)
            bt = np.arange(bn) / sr
            bf = mtof(bass)
            bsig = (np.sin(2 * np.pi * bf * bt) + 0.25 * np.sin(4 * np.pi * bf * bt) +
                    0.08 * np.sin(6 * np.pi * bf * bt))
            benv = smoothstep(bt / 1.5) * np.where(bt > chord_len - 0.4, np.exp(-(bt - chord_len + 0.4) / 0.8), 1.0)
            mx.add(bsig * benv, t0, pan=0.0, gain=0.3, send=0.1)
            # plucked arpeggio, 1 beat = 1 s, slots on eighth notes
            slots = [0, 3, 4, 6, 9, 11, 12, 14] if rep == 0 else [0, 2, 4, 7, 8, 10, 13, 14]
            seq_up = sorted(pool)
            for si, s in enumerate(slots):
                if rng.uniform() < 0.12 and si not in (0,):
                    continue
                idx = (si * 2 + ci + rep) % len(seq_up)
                m = seq_up[idx] + (12 if (rep == 1 and si in (3, 6)) else 0)
                vel = rng.uniform(0.55, 0.9) * (1.0 if si == 0 else 0.85)
                tt = t0 + s * 0.5 + rng.uniform(-0.012, 0.012)
                pl = ks_pluck(mtof(m), 3.0, sr, rng, t60=rng.uniform(2.0, 3.0), bright=0.55)
                pan = rng.uniform(-0.45, 0.45)
                mx.add(pl, tt, pan=pan, gain=0.32 * vel, send=0.45)
    # very soft distant air so the loop never feels sterile
    air = circ_shape(rng.standard_normal(n), lambda f: g_hp(f, 300, 2) * g_lp(f, 2500, 2), sr)
    air /= np.std(air)
    air *= 0.4 + 0.6 * periodic_lfo(n, 0.1, rng, sr)
    mx.L += air * 0.012
    mx.R += np.roll(air, n // 3) * 0.012
    return mx.render(rng, rt60=2.8, wet=0.55, damp_hz=4500)


def drum_kick(sr, rng):
    L = nsamp(0.35, sr)
    t = np.arange(L) / sr
    f = 48 + 110 * np.exp(-t / 0.035)
    y = np.sin(2 * np.pi * np.cumsum(f) / sr) * np.exp(-t / 0.18)
    y += hp(rng.standard_normal(L), 1500, sr=sr) * np.exp(-t / 0.003) * 0.3
    return y


def drum_tom(sr, rng, f0=110, decay=0.16):
    L = nsamp(0.3, sr)
    t = np.arange(L) / sr
    f = f0 * (1 + 0.35 * np.exp(-t / 0.03))
    y = np.sin(2 * np.pi * np.cumsum(f) / sr) * np.exp(-t / decay)
    y += bp(rng.standard_normal(L), f0 * 3, 1.5, sr) * np.exp(-t / 0.03) * 0.4
    return y


def drum_clap(sr, rng):
    L = nsamp(0.25, sr)
    t = np.arange(L) / sr
    env = np.zeros(L)
    for d in (0.0, 0.009, 0.018):
        env += np.where(t >= d, np.exp(-(t - d) / 0.006), 0)
    env += np.where(t >= 0.025, np.exp(-(t - 0.025) / 0.07), 0) * 0.8
    y = bp(rng.standard_normal(L), 1500, 0.9, sr) * env
    y += np.sin(2 * np.pi * 190 * t) * np.exp(-t / 0.04) * 0.3
    return y


def drum_hat(sr, rng, decay=0.03):
    L = nsamp(0.12, sr)
    t = np.arange(L) / sr
    return hp(hp(rng.standard_normal(L), 6500, 0.7, sr), 6500, 0.7, sr) * np.exp(-t / decay)


def synth_bass(freq, dur, sr, rng):
    n = nsamp(dur, sr)
    t = np.arange(n) / sr
    s = saw_blep(freq, n, sr, rng.uniform()) * 0.6 + np.sin(2 * np.pi * freq * t) * 0.8
    cut = 250 + 1300 * np.exp(-t / 0.05)
    # crossfade two filters to emulate the envelope sweep
    a = lp4(s, 1500, sr)
    b = lp4(s, 260, sr)
    w = (cut - 250) / 1300
    y = a * w + b * (1 - w)
    env = smoothstep(t / 0.004) * np.where(t > dur - 0.03, np.clip((dur - t) / 0.03, 0, 1), 1.0)
    return y * env


def string_stab(midis, dur, sr, rng):
    n = nsamp(dur, sr)
    t = np.arange(n) / sr
    L = np.zeros(n)
    R = np.zeros(n)
    for m in midis:
        for v, c in enumerate((-9, 0, 9)):
            s = saw_blep(mtof(m) * 2 ** (c / 1200), n, sr, rng.uniform())
            gl, gr = pan_gains((v - 1) * 0.7)
            L += s * gl
            R += s * gr
    env = smoothstep(t / 0.006) * np.exp(-t / 0.13)
    out = []
    for ch in (L, R):
        br = lp(ch, 5200, 0.8, sr)
        dk = lp(ch, 1400, 0.7, sr)
        w = np.exp(-t / 0.07)
        out.append((br * w + dk * (1 - w)) * env / (3 * len(midis)))
    return out


def music_race():
    sr = MUSIC_RATES["music_race"]
    rng = rng_for("music_race")
    bpm = 130.0
    beat = 60.0 / bpm
    bars = 16
    T = bars * 4 * beat
    n = nsamp(T, sr)
    mx = Mix(n, sr)
    prog = [  # (stab voicing, bass root, arp pool) 2 bars each
        ([59, 62, 66, 71], 35, [71, 74, 78, 83]),   # Bm
        ([59, 62, 67, 71], 31, [71, 74, 79, 83]),   # G
        ([57, 62, 66, 69], 38, [69, 74, 78, 81]),   # D
        ([57, 61, 64, 69], 33, [69, 73, 76, 81]),   # A
    ]
    kick = drum_kick(sr, rng)
    toms = [drum_tom(sr, rng, 92, 0.18), drum_tom(sr, rng, 130, 0.12), drum_tom(sr, rng, 150, 0.1)]
    clap = drum_clap(sr, rng)
    hats = [drum_hat(sr, rng, 0.025), drum_hat(sr, rng, 0.06)]
    for bar in range(bars):
        voicing, root, pool = prog[(bar // 2) % 4]
        b0 = bar * 4 * beat
        for bt in range(4):
            tb = b0 + bt * beat
            # gallop figure: "da-da-DUM" -> DUM on the beat, da-da on 3rd/4th sixteenth
            mx.add(toms[0], tb, pan=0.0, gain=0.55, send=0.12)
            if bt in (0, 2):
                mx.add(kick, tb, gain=0.85, send=0.05)
            mx.add(toms[1], tb + 0.5 * beat, pan=-0.2, gain=0.36 * rng.uniform(0.9, 1.0), send=0.12)
            mx.add(toms[2], tb + 0.75 * beat, pan=0.2, gain=0.40 * rng.uniform(0.9, 1.0), send=0.12)
            if bt in (1, 3):
                mx.add(clap, tb, pan=0.05, gain=0.42, send=0.25)
            for h in range(4):
                open_h = h == 2
                mx.add(hats[1 if open_h else 0], tb + h * 0.25 * beat, pan=0.35,
                       gain=(0.16 if h % 2 == 0 else 0.09) * (1.2 if open_h else 1.0), send=0.05)
            # bass ostinato following the gallop
            for off, m, d in [(0.0, root, 0.45), (0.5, root, 0.22), (0.75, root + 12 if bt % 2 else root + 7, 0.22)]:
                bsig = synth_bass(mtof(m), d * beat, sr, rng)
                mx.add(bsig, tb + off * beat, pan=0.0, gain=0.5, send=0.03)
        # string stabs (syncopated), extra push on the second bar of each chord
        pos = [0.0, 1.5, 2.5] if bar % 2 == 0 else [0.0, 1.5, 2.5, 3.0, 3.5]
        for p in pos:
            L, R = string_stab(voicing + [voicing[-1] + 12], 0.45, sr, rng)
            mx.add_stereo(L, R, b0 + p * beat, gain=0.55 if p == 0 else 0.42, send=0.35)
        # sustained string pad underneath (one per chord)
        if bar % 2 == 0:
            for m in voicing[:3]:
                L, R = pad_note(mtof(m + 12), 8 * beat + 1.0, sr, rng, attack=0.6, release=0.8,
                                hold=8 * beat - 0.2, cutoff=2600, voices=3, detune_cents=10)
                mx.add_stereo(L, R, b0, gain=0.10, send=0.4)
        # sparkling 16th arpeggio in the second half
        if bar >= 8:
            for s16 in range(16):
                m = pool[[0, 1, 2, 3, 2, 1, 2, 3][s16 % 8]] + (12 if s16 in (7, 15) else 0)
                pl = ks_pluck(mtof(m), 0.35, sr, rng, t60=0.4, bright=0.8)
                mx.add(pl, b0 + s16 * 0.25 * beat, pan=0.45 if s16 % 2 else -0.45,
                       gain=0.12 * (1.0 if s16 % 4 == 0 else 0.75), send=0.3)
    # crash at the top of each 8-bar phrase
    for b in (0, 8):
        L = nsamp(2.0, sr)
        tt = np.arange(L) / sr
        cr = hp(rng.standard_normal(L), 4500, 0.7, sr) * np.exp(-tt / 0.6)
        mx.add(cr, b * 4 * beat, pan=-0.3, gain=0.12, send=0.3)
    return mx.render(rng, rt60=1.3, wet=0.35, damp_hz=6000)


def music_mystery():
    sr = MUSIC_RATES["music_mystery"]
    rng = rng_for("music_mystery")
    T = 40.0
    n = nsamp(T, sr)
    t = np.arange(n) / sr
    mx = Mix(n, sr)
    chords = [
        [50, 57, 62, 65, 69],   # Dm
        [46, 53, 57, 62],       # Bbmaj7
        [43, 50, 57, 58, 62],   # Gm(add9)
        [45, 52, 57, 62, 64],   # Asus4(add9) -> unresolved
    ]
    cl = 10.0
    for ci, ch in enumerate(chords):
        for m in ch:
            L, R = pad_note(mtof(m), cl + 5.0, sr, rng, attack=3.5, release=4.5, hold=cl - 0.5,
                            cutoff=900, voices=3, detune_cents=12, bright_swell=0.5)
            mx.add_stereo(L, R, ci * cl, gain=0.2, send=0.6)
    # continuous drone, frequencies snapped to whole cycles per loop for continuity
    def snap(f):
        return round(f * T) / T
    drone = np.zeros(n)
    for m, a in [(38, 0.5), (45, 0.25), (26, 0.35)]:
        f = snap(mtof(m))
        wob = 1 + 0.3 * np.sin(2 * np.pi * snap(0.05) * t + m)
        drone += a * wob * (np.sin(2 * np.pi * f * t) + 0.2 * np.sin(2 * np.pi * 2 * f * t))
    mx.L += drone * 0.12
    mx.R += drone * 0.12
    mx.send += drone * 0.05
    # slow shimmering glassy tones
    scale = [86, 88, 89, 93, 96, 98, 100, 101]
    tt = 0.7
    k = 0
    while tt < T:
        m = scale[int(rng.integers(0, len(scale)))]
        g = glass_tone(mtof(m), 7.0, sr, rng, attack=rng.uniform(0.8, 1.8), tau=rng.uniform(2.0, 3.5), shimmer=0.35)
        mx.add(g, tt, pan=rng.uniform(-0.7, 0.7), gain=0.07 * rng.uniform(0.6, 1.0), send=0.9)
        if rng.uniform() < 0.35:  # occasional fifth above, echoing
            g2 = glass_tone(mtof(m + 7), 6.0, sr, rng, attack=1.5, tau=2.5, shimmer=0.4)
            mx.add(g2, tt + rng.uniform(0.6, 1.4), pan=rng.uniform(-0.7, 0.7), gain=0.04, send=0.9)
        tt += rng.uniform(1.8, 3.2)
        k += 1
    # ghostly airy wind texture (periodic)
    air = circ_shape(rng.standard_normal(n), lambda f: g_bump(f, 900, 350) + 0.5 * g_bump(f, 2400, 500), sr)
    air /= np.std(air)
    air *= 0.2 + 0.8 * periodic_lfo(n, 0.08, rng, sr)
    mx.L += air * 0.02
    mx.R += np.roll(air, n // 2) * 0.02
    return mx.render(rng, rt60=5.0, wet=0.75, damp_hz=4000)


# ---------------------------------------------------------------------------
# Driver
# ---------------------------------------------------------------------------

def seam_ratio(x):
    """Jump across the loop boundary relative to typical sample-to-sample steps."""
    x = x if x.ndim == 1 else x.mean(axis=1)
    d = np.abs(np.diff(x))
    jump = abs(x[0] - x[-1])
    return jump / (np.percentile(d, 99.0) + 1e-12)


def main():
    out = sys.argv[1] if len(sys.argv) > 1 else DEFAULT_OUT
    os.makedirs(out, exist_ok=True)

    jobs = []  # (name, fn, kind) kind: oneshot | loop | music
    for v in range(4):
        jobs.append((f"hoof_grass_{v + 1}", lambda v=v: hoof_grass(v), "oneshot"))
    for v in range(4):
        jobs.append((f"hoof_dirt_{v + 1}", lambda v=v: hoof_dirt(v), "oneshot"))
    for v in range(4):
        jobs.append((f"hoof_rock_{v + 1}", lambda v=v: hoof_rock(v), "oneshot"))
    for v in range(3):
        jobs.append((f"hoof_water_{v + 1}", lambda v=v: hoof_water(v), "oneshot"))
    jobs += [
        ("wind_loop", wind_loop, "loop"),
        ("rush_loop", rush_loop, "loop"),
        ("rain_loop", rain_loop, "loop"),
        ("snort", snort, "oneshot"),
        ("whinny", whinny, "oneshot"),
        ("breath_loop", breath_loop, "loop"),
        ("ui_click", ui_click, "oneshot"),
        ("ui_confirm", ui_confirm, "oneshot"),
        ("reward_fanfare", reward_fanfare, "oneshot"),
        ("chest_open", chest_open, "oneshot"),
        ("countdown_beep", countdown_beep, "oneshot"),
        ("countdown_go", countdown_go, "oneshot"),
        ("checkpoint", checkpoint, "oneshot"),
        ("crystal_chime", crystal_chime, "oneshot"),
        ("lore_discover", lore_discover, "oneshot"),
        ("music_explore", music_explore, "music"),
        ("music_race", music_race, "music"),
        ("music_mystery", music_mystery, "music"),
    ]

    rows = []
    for name, fn, kind in jobs:
        x = np.asarray(fn(), dtype=float)
        sr = MUSIC_RATES.get(name, MUSIC_SR) if kind == "music" else SR
        if kind == "oneshot":
            x = hp(x, 20)  # DC safety
            x = fade_edges(x, 2.0, sr)
            x = normalize(x, SFX_PEAK_DB)
        elif kind == "loop":
            x = circ_shape(x, lambda f: g_hp(f, 20, 2), sr)
            x = normalize(x, SFX_PEAK_DB)
        else:
            x = normalize(x, MUSIC_PEAK_DB)
        path = os.path.join(out, name + ".wav")
        write_wav(path, x, sr)
        seam = seam_ratio(x) if kind in ("loop", "music") else None
        rows.append((name + ".wav", path, kind, seam))
        print(f"  wrote {name}.wav", flush=True)

    # verify + table
    print()
    print(f"{'file':<22}{'kind':<9}{'ch':>3}{'rate':>7}{'dur(s)':>9}{'size(KB)':>10}{'seam':>7}")
    print("-" * 67)
    total = 0
    problems = []
    for fname, path, kind, seam in rows:
        try:
            with wave.open(path, "rb") as w:
                ch, sw, fr, nf = w.getnchannels(), w.getsampwidth(), w.getframerate(), w.getnframes()
            if sw != 2:
                problems.append(f"{fname}: sample width {sw}")
        except Exception as e:  # pragma: no cover
            problems.append(f"{fname}: failed to read ({e})")
            continue
        size = os.path.getsize(path)
        total += size
        seam_s = f"{seam:5.2f}" if seam is not None else "    -"
        if seam is not None and seam > 1.0:
            problems.append(f"{fname}: loop seam jump ratio {seam:.2f}")
        print(f"{fname:<22}{kind:<9}{ch:>3}{fr:>7}{nf / fr:>9.3f}{size / 1024:>10.1f}{seam_s:>7}")
    print("-" * 67)
    print(f"{len(rows)} files, total {total / 1024 / 1024:.2f} MB  (scipy: {HAVE_SCIPY})")
    print("seam = |last-first sample| / 99th pct of sample steps (<1 means no click)")
    if problems:
        print("PROBLEMS:")
        for p in problems:
            print("  " + p)
        sys.exit(1)
    print("All files verified with the wave module.")


if __name__ == "__main__":
    main()
