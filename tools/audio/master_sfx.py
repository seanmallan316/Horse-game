#!/usr/bin/env python3
"""Masters the ElevenLabs takes (raw/*.mp3) into the game's sound set.

  python3 master_sfx.py RAW_DIR OUT_DIR

one-shots  -> trimmed to the sound, faded, peak-normalised, mono WAV 44.1 kHz
hoofbeats  -> cut from the first strike, fixed length per surface
slices     -> several events cut out of one take (gallop breaths)
loops      -> seamless (equal-power crossfade of the tail into the head),
              loudness-matched, OGG Vorbis (stereo kept for ambience)
music      -> same as loops, stereo, OGG
"""
import os, subprocess, sys, wave
import numpy as np

SR = 44100
RAW, OUT = sys.argv[1], sys.argv[2]
os.makedirs(OUT, exist_ok=True)


def load(name, mono=True):
    p = os.path.join(RAW, name + ".mp3")
    ch = 1 if mono else 2
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", p, "-f", "s16le", "-ac", str(ch), "-ar", str(SR), "-"],
                         capture_output=True, check=True).stdout
    x = np.frombuffer(raw, np.int16).astype(np.float32) / 32768.0
    return x if mono else x.reshape(-1, 2)


def env(x, win=0.01):
    m = x if x.ndim == 1 else x.mean(1)
    n = max(1, int(SR * win))
    return np.sqrt(np.convolve(m * m, np.ones(n) / n, mode="same") + 1e-12)


def trim(x, thr_db=-45.0, pad=0.01):
    e = env(x)
    ref = e.max()
    on = np.where(e > ref * 10 ** (thr_db / 20))[0]
    if len(on) == 0:
        return x
    a = max(0, on[0] - int(pad * SR))
    b = min(len(x), on[-1] + int(pad * 4 * SR))
    return x[a:b]


def fades(x, fin=0.003, fout=0.03):
    x = x.copy()
    a, b = int(fin * SR), int(fout * SR)
    if len(x) > a + b:
        x[:a] *= np.linspace(0, 1, a)[:, None] if x.ndim == 2 else np.linspace(0, 1, a)
        x[-b:] *= np.linspace(1, 0, b)[:, None] if x.ndim == 2 else np.linspace(1, 0, b)
    return x


def peak_norm(x, db=-3.0):
    return x / (np.abs(x).max() + 1e-9) * 10 ** (db / 20)


def rms_norm(x, db=-20.0):
    r = np.sqrt(np.mean(x ** 2)) + 1e-9
    y = x * (10 ** (db / 20) / r)
    pk = np.abs(y).max()
    return y / pk * 0.95 if pk > 0.95 else y


def write_wav(name, x):
    x = np.clip(x, -1, 1)
    with wave.open(os.path.join(OUT, name + ".wav"), "wb") as w:
        w.setnchannels(1 if x.ndim == 1 else 2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes((x * 32767).astype(np.int16).tobytes())


def write_ogg(name, x, q=5):
    tmp = os.path.join(OUT, name + ".tmp.wav")
    x = np.clip(x, -1, 1)
    with wave.open(tmp, "wb") as w:
        w.setnchannels(1 if x.ndim == 1 else 2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes((x * 32767).astype(np.int16).tobytes())
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", tmp, "-c:a", "libvorbis", "-q:a", str(q),
                    os.path.join(OUT, name + ".ogg")], check=True)
    os.remove(tmp)


def oneshot(src, dst, db=-3.0, max_len=None, mono=True, thr=-32.0):
    x = trim(load(src, mono), thr)
    if max_len and len(x) > max_len * SR:
        x = x[: int(max_len * SR)]
        x = fades(x, fout=min(0.15, max_len * 0.3))
    write_wav(dst, peak_norm(fades(x), db))


def first_hit(x, length):
    """Cut around the strongest strike: start where it rises, short pre-roll."""
    e = env(x, 0.003)
    i = int(np.argmax(e))
    a = i
    while a > 0 and e[a] > e[i] * 0.12 and i - a < int(0.05 * SR):
        a -= 1
    a = max(0, a - int(0.004 * SR))
    y = x[a: a + int(length * SR)]
    return fades(y, 0.002, length * 0.45)


def pitched(x, ratio):
    """Resample to shift pitch/length slightly (variation from a good take)."""
    n = int(len(x) / ratio)
    return np.interp(np.linspace(0, len(x) - 1, n), np.arange(len(x)), x).astype(np.float32)


def slices(src, dsts, length, db=-4.0):
    """Cut the strongest separate events (>= length apart) out of one take."""
    x = load(src)
    e = env(x, 0.02)
    out = []
    used = np.zeros(len(x), bool)
    order = np.argsort(e)[::-1]
    for i in order:
        if len(out) >= len(dsts):
            break
        if used[max(0, i - int(length * SR)): i + int(length * SR)].any():
            continue
        if e[i] < e.max() * 0.3:
            break
        # start of this event: walk back to where it rises
        a = i
        while a > 0 and e[a] > e[i] * 0.15 and i - a < int(length * SR):
            a -= 1
        y = x[a: a + int(length * SR)]
        used[a: a + int(length * SR)] = True
        out.append(fades(y, 0.004, length * 0.4))
    return out


def loop(src, dst, seconds=None, xfade=1.5, db=-20.0, mono=False, music=False):
    x = load(src, mono)
    x = trim(x, -50.0, 0.0)
    # drop the generator's soft head/tail ramps
    cut = int(0.3 * SR)
    x = x[cut: len(x) - cut]
    if seconds and len(x) > (seconds + xfade) * SR:
        x = x[: int((seconds + xfade) * SR)]
    n = int(xfade * SR)
    body, tail = x[: len(x) - n], x[len(x) - n:]
    t = np.linspace(0, np.pi / 2, n)
    fi, fo = np.sin(t), np.cos(t)
    if x.ndim == 2:
        fi, fo = fi[:, None], fo[:, None]
    head = body[:n] * fi + tail * fo        # the end flows into the start
    y = np.concatenate([head, body[n:]])
    write_ogg(dst, rms_norm(y, db), 6 if music else 4)


R = lambda *a: a  # noqa

# --- hoofbeats: fixed lengths per surface. Takes that are too quiet (would be
# mostly noise once normalised) are replaced by pitch-varied copies of good ones.
for surf, ln, db in [("dirt", 0.32, -4), ("grass", 0.36, -5), ("rock", 0.42, -4), ("sand", 0.4, -6), ("water", 0.55, -5)]:
    n = 3 if surf == "water" else 4
    takes = [load(f"hoof_{surf}_{i}") for i in range(1, n + 1)]
    peaks = [20 * np.log10(np.abs(x).max() + 1e-9) for x in takes]
    good = [first_hit(trim(x, -40), ln) for x, pk in zip(takes, peaks) if pk > max(peaks) - 12]
    good = [np.pad(g, (0, max(0, int(ln * SR) - len(g)))) for g in good if len(g) > 0.08 * SR]
    ratios = [1.0, 0.95, 1.06, 0.9]
    for i in range(n):
        y = good[i % len(good)]
        if i >= len(good):
            y = fades(pitched(y, ratios[i % 4]), 0.002, ln * 0.45)
        write_wav(f"hoof_{surf}_{i + 1}", peak_norm(y, db))
    print(surf, "good takes", len(good))

# --- breaths cut out of the gallop-breath takes
br = []
for s in ["gbreath_a", "gbreath_b", "gbreath_c", "gbreath_d"]:
    br += slices(s, [0, 1], 0.45)
for i, y in enumerate(br[:3]):
    write_wav(f"gallop_breath_{i + 1}", peak_norm(y, -5))

# --- horse vocals and tack
write_wav("snort", peak_norm(first_hit(trim(load("snort_a"), -40), 1.5), -3))
oneshot("whinny_a", "whinny", -2, 3.0)
oneshot("distant_neigh_a", "distant_neigh", -9, 4.0)
for i, s in enumerate(["saddle_a", "saddle_b", "saddle_c"]):
    sl = slices(s, [0], 0.6, -6)
    write_wav(f"saddle_creak_{i + 1}", peak_norm(sl[0], -8))
for i, s in enumerate(["tack_a", "tack_b", "tack_c"]):
    sl = slices(s, [0], 0.5, -6)
    write_wav(f"tack_jingle_{i + 1}", peak_norm(sl[0], -10))
write_wav("land_thud", peak_norm(first_hit(load("land_a"), 1.0), -2))
oneshot("splash_a", "splash_big", -3, 2.5)
oneshot("pass_a", "whoosh_pass", -4, 3.0)

# --- races, rewards, magic
oneshot("crowd_a", "crowd_cheer", -6, 6.0, mono=False)
oneshot("bell_a", "checkpoint", -6, 1.6)
oneshot("drum_a", "countdown_beep", -4, 0.9)
oneshot("pistol_a", "countdown_go", -2, 2.0)
oneshot("chest_a", "chest_open", -4, 3.5)
oneshot("fanfare_a", "reward_fanfare", -4, 4.5, mono=False)
oneshot("lore_a", "lore_discover", -5, 4.0, mono=False)
oneshot("chime_a", "crystal_chime", -7, 4.0, mono=False)
oneshot("wing_a", "crystal_wing_flap", -5, 1.5)
oneshot("eagle_a", "eagle_cry", -8, 3.0)
oneshot("thunder_a", "thunder_1", -3, 12.0, mono=False, thr=-55)
oneshot("thunder_b", "thunder_2", -3, 12.0, mono=False, thr=-55)
oneshot("thunder_c", "thunder_3", -1, 8.0, mono=False, thr=-55)
oneshot("gust_a", "wind_gust_1", -6, 6.0, mono=False)
oneshot("gust_b", "wind_gust_2", -6, 6.0, mono=False)

# --- ambience loops (stereo, quiet beds; the game sets the mix)
loop("wind_loop", "wind_loop", 20, 2.0, -22)
loop("rush_loop", "rush_loop", 12, 1.5, -20)
loop("rain_loop", "rain_loop", 20, 2.0, -22)
loop("rain_heavy_loop", "rain_heavy_loop", 24, 2.0, -20)
loop("grass_rustle_loop", "grass_rustle_loop", 12, 1.5, -22)
loop("fly_wind_loop", "fly_wind_loop", 20, 2.0, -20)
loop("river_loop", "river_loop", 20, 2.0, -22)
loop("birds_day_loop", "birds_day_loop", 22, 2.0, -24)
loop("crickets_night_loop", "crickets_night_loop", 22, 2.0, -24)
loop("breath_loop_a", "breath_loop", 12, 1.0, -22, mono=True)

# --- UI
for src, dst, db, ln in [("ui_hover_a", "ui_hover", -16, 0.15), ("ui_open_a", "ui_open", -10, 1.0), ("ui_close_a", "ui_close", -12, 0.6),
                         ("ui_select_a", "ui_select", -9, 0.6), ("ui_confirm_a", "ui_confirm", -9, 1.2), ("ui_sparkle_a", "ui_sparkle", -8, 1.8),
                         ("ui_hover_b", "ui_click", -10, 0.12)]:
    if os.path.exists(os.path.join(RAW, src + ".mp3")):
        oneshot(src, dst, db, ln, mono=False)

# --- music
for m in ["music_explore", "music_race", "music_mystery"]:
    if os.path.exists(os.path.join(RAW, m + ".mp3")):
        loop(m, m, 120, 3.0, -16, music=True)
print("mastered", len(os.listdir(OUT)), "files")
