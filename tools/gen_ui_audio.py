#!/usr/bin/env python3
"""UI sounds for the menus: soft leather/wood tick on hover, a warm brass chime
when a panel opens, a short low thump when it closes, a sparkle for rewards.
python3 tools/gen_ui_audio.py  -> assets/audio/ui_*.wav (16-bit mono 44.1 kHz)"""
import os, wave
import numpy as np
SR = 44100
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "assets", "audio")
rng = np.random.default_rng(7)

def t(sec): return np.arange(int(SR * sec)) / SR
def env(x, a, d): 
    n = len(x); tt = np.arange(n) / SR
    return np.minimum(tt / max(a, 1e-4), 1.0) * np.exp(-tt / d)
def bell(f, sec, d, partials=((1, 1), (2.76, 0.4), (5.4, 0.2), (8.9, 0.08))):
    tt = t(sec); y = np.zeros_like(tt)
    for m, a in partials:
        y += a * np.sin(2 * np.pi * f * m * tt) * np.exp(-tt / (d / m ** 0.5))
    return y
def lowpass(x, fc):
    a = np.exp(-2 * np.pi * fc / SR); y = np.zeros_like(x); s = 0.0
    for i, v in enumerate(x):
        s = (1 - a) * v + a * s; y[i] = s
    return y
def write(name, y, peak_db=-6.0):
    y = y - np.mean(y)
    n = int(0.004 * SR); y[-n:] *= np.linspace(1, 0, n)
    y = y / (np.max(np.abs(y)) + 1e-9) * 10 ** (peak_db / 20)
    with wave.open(os.path.join(OUT, name + ".wav"), "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes((y * 32767).astype(np.int16).tobytes())

# hover: tiny wooden tick + faint high chime
x = rng.standard_normal(int(SR * 0.09)); x = lowpass(x, 2600) * env(x, 0.0008, 0.012)
x[:len(bell(2350, 0.09, 0.05))] += bell(2350, 0.09, 0.05) * 0.18
write("ui_hover", x, -14.0)
# open: leather whoosh + two-note brass chime (fifth)
n = rng.standard_normal(int(SR * 0.7)); tt = np.arange(len(n)) / SR
wh = lowpass(n, 900) * np.sin(np.pi * np.clip(tt / 0.35, 0, 1)) ** 2 * (tt < 0.35)
ch = np.zeros_like(n)
b1 = bell(523.25, 0.7, 0.35); b2 = bell(783.99, 0.6, 0.3)
ch[int(0.08 * SR):int(0.08 * SR) + len(b1)] += b1[: len(ch) - int(0.08 * SR)] * 0.7
ch[int(0.16 * SR):int(0.16 * SR) + len(b2)] += b2[: len(ch) - int(0.16 * SR)] * 0.55
write("ui_open", wh * 0.6 + ch, -9.0)
# close: soft low thump + short reverse-ish swish
n = rng.standard_normal(int(SR * 0.3)); tt = np.arange(len(n)) / SR
th = np.sin(2 * np.pi * 110 * tt) * np.exp(-tt / 0.05)
sw = lowpass(n, 700) * (tt / 0.3) ** 2 * np.exp(-((tt - 0.12) / 0.06) ** 2)
write("ui_close", th * 0.8 + sw * 0.7, -12.0)
# sparkle: rising glassy arpeggio for rewards/new horse
y = np.zeros(int(SR * 1.4))
for i, f in enumerate([1046.5, 1318.5, 1568.0, 2093.0, 2637.0]):
    b = bell(f, 1.0, 0.45); o = int(i * 0.07 * SR); y[o:o + len(b)] += b[: len(y) - o] * (0.8 - i * 0.1)
write("ui_sparkle", y, -8.0)
# select: firmer press, brass tap
b = bell(880, 0.35, 0.12); n = rng.standard_normal(len(b)); k = lowpass(n, 3000) * env(n, 0.0005, 0.008)
write("ui_select", b * 0.8 + k * 0.6, -8.0)
print("ok")
