"""
Composes Isla ni Kuya's background music: an original chill tropical-house track, synthesized from
scratch with numpy, so there's nothing to license.

  python3 scripts/make-bgm.py            # writes src/assets/bgm-isla.mp3 (needs numpy, scipy, ffmpeg)

100 BPM, C major, a Fmaj7–G6–Em7–Am7 loop. Soft intro, a groove, a short breakdown, a bigger groove,
and an outro that ends on C, so the app's loop restarts cleanly. About two minutes.
"""
import subprocess
import sys
from pathlib import Path

import numpy as np
from scipy.signal import butter, fftconvolve, sosfilt

SR = 44100
BPM = 100
BEAT = 60 / BPM
BAR = 4 * BEAT
rng = np.random.default_rng(7)  # fixed seed: same track every run

SECTIONS = [('intro', 8), ('grooveA', 16), ('break', 4), ('grooveB', 16), ('outro', 4)]
BARS = sum(n for _, n in SECTIONS)
TAIL = 4.0
N = int((BARS * BAR + TAIL) * SR)


def section_of(bar):
    start = 0
    for name, n in SECTIONS:
        if bar < start + n:
            return name, bar - start, n
        start += n
    return 'end', 0, 1


def hz(midi):
    return 440.0 * 2 ** ((midi - 69) / 12)


def lowpass(x, cutoff, order=2):
    return sosfilt(butter(order, cutoff, 'low', fs=SR, output='sos'), x)


def highpass(x, cutoff, order=2):
    return sosfilt(butter(order, cutoff, 'high', fs=SR, output='sos'), x)


class Track:
    """A stereo bus to place notes on."""

    def __init__(self):
        self.l = np.zeros(N)
        self.r = np.zeros(N)

    def add(self, t0, sig, pan=0.0, gain=1.0):
        i = int(t0 * SR)
        if i >= N:
            return
        sig = sig[: N - i] * gain
        # Equal-power pan, -1 left … +1 right.
        a = (pan + 1) * np.pi / 4
        self.l[i:i + len(sig)] += sig * np.cos(a)
        self.r[i:i + len(sig)] += sig * np.sin(a)

    def stereo(self):
        return np.stack([self.l, self.r])


def env(n, attack, decay_tau=None, release=None, sustain_len=None):
    """Attack then exponential decay, or attack-sustain-release."""
    t = np.arange(n) / SR
    e = np.minimum(1, t / max(attack, 1e-4))
    if decay_tau:
        e *= np.exp(-np.maximum(0, t - attack) / decay_tau)
    if release and sustain_len is not None:
        e *= np.clip(1 - (t - sustain_len) / release, 0, 1)
    return e


# ── Instruments ──────────────────────────────────────────────────────────────

def marimba(midi, length=0.9):
    """Mallet: fundamental plus a fast-fading 4th partial and a soft knock."""
    f = hz(midi)
    n = int(length * SR)
    t = np.arange(n) / SR
    body = np.sin(2 * np.pi * f * t) * np.exp(-t / 0.42)
    over = 0.5 * np.sin(2 * np.pi * f * 3.93 * t) * np.exp(-t / 0.08)
    over += 0.15 * np.sin(2 * np.pi * f * 10 * t) * np.exp(-t / 0.025)  # tuned bar: partials near 4x and 10x
    knock = 0.15 * rng.standard_normal(n) * np.exp(-t / 0.004)
    return (body + over + lowpass(knock, 3000)) * env(n, 0.002)


def kalimba(midi, length=1.2):
    """Plucked tine: bright attack, slightly inharmonic partial, long soft tail."""
    f = hz(midi)
    n = int(length * SR)
    t = np.arange(n) / SR
    sig = np.sin(2 * np.pi * f * t) * np.exp(-t / 0.6)
    sig += 0.25 * np.sin(2 * np.pi * f * 5.4 * t) * np.exp(-t / 0.05)
    sig += 0.12 * np.sin(2 * np.pi * f * 2 * t) * np.exp(-t / 0.25)
    return sig * env(n, 0.003)


def pad(midis, length, cutoff):
    """Warm chord: detuned soft saws, low-passed, slow attack and release. Returns (left, right)."""
    n = int((length + 1.0) * SR)
    t = np.arange(n) / SR
    out = []
    for side, detune in ((0, -0.006), (1, 0.006)):
        s = np.zeros(n)
        for m in midis:
            f = hz(m) * (1 + detune)
            for k in range(1, 7):  # band-limited saw: first 6 harmonics
                s += np.sin(2 * np.pi * f * k * t + side * k) / k
        s = lowpass(s, cutoff, 2) / len(midis)
        out.append(s * env(n, 0.5, release=1.0, sustain_len=length))
    return out


def bass(midi, length):
    """Round bass: sine with a little 2nd and 3rd harmonic so it carries on phone speakers."""
    f = hz(midi)
    n = int(length * SR)
    t = np.arange(n) / SR
    s = np.sin(2 * np.pi * f * t) + 0.3 * np.sin(4 * np.pi * f * t) + 0.12 * np.sin(6 * np.pi * f * t)
    return np.tanh(1.4 * s) * env(n, 0.01, release=0.08, sustain_len=length - 0.08)


def kick():
    n = int(0.45 * SR)
    t = np.arange(n) / SR
    pitch = 48 + 70 * np.exp(-t / 0.035)
    phase = 2 * np.pi * np.cumsum(pitch) / SR
    return np.sin(phase) * np.exp(-t / 0.16) * env(n, 0.001)


def snap():
    """Soft finger snap / rim: a short filtered noise burst plus a tick."""
    n = int(0.25 * SR)
    t = np.arange(n) / SR
    noise = highpass(lowpass(rng.standard_normal(n), 6000), 1200) * np.exp(-t / 0.045)
    tick = 0.4 * np.sin(2 * np.pi * 1800 * t) * np.exp(-t / 0.01)
    return (noise + tick) * env(n, 0.001)


def shaker(accent):
    n = int(0.12 * SR)
    t = np.arange(n) / SR
    noise = highpass(lowpass(rng.standard_normal(n), 12000), 4500)
    shape = np.minimum(1, t / (0.03 if accent else 0.012)) * np.exp(-t / 0.035)
    return noise * shape


def hat():
    """Soft closed hi-hat."""
    n = int(0.08 * SR)
    t = np.arange(n) / SR
    return highpass(rng.standard_normal(n), 7000, 3) * np.exp(-t / 0.018) * env(n, 0.001)


def swell(length):
    """Filtered noise rising into a section change."""
    n = int(length * SR)
    t = np.arange(n) / SR
    noise = lowpass(highpass(rng.standard_normal(n), 800), 5000)
    return noise * (t / length) ** 2.5


# ── Music ────────────────────────────────────────────────────────────────────

# One chord per bar, looping: Fmaj7 – G6 – Em7 – Am7 (IV–V–iii–vi in C).
CHORDS = [
    {'pad': [53, 57, 60, 64], 'root': 41, 'arp': [65, 69, 72, 76]},   # Fmaj7
    {'pad': [55, 59, 62, 64], 'root': 43, 'arp': [67, 71, 74, 76]},   # G6
    {'pad': [52, 55, 59, 62], 'root': 40, 'arp': [64, 67, 71, 74]},   # Em7
    {'pad': [57, 60, 64, 67], 'root': 45, 'arp': [69, 72, 76, 79]},   # Am7
]
FINAL = {'pad': [48, 55, 60, 62, 64], 'root': 36, 'arp': [72, 76, 79, 84]}  # Cadd9 to end on

# The hook: (eighth-note step, MIDI note) per chord bar; a second, higher answer phrase.
HOOK = [
    [(0, 76), (2, 72), (4, 69), (5, 72), (7, 76)],
    [(0, 74), (2, 71), (4, 67), (5, 71), (7, 74)],
    [(0, 76), (2, 74), (4, 71), (5, 74), (7, 79)],
    [(0, 76), (2, 72), (4, 69), (6, 67)],
]
ANSWER = [
    [(0, 81), (1, 79), (2, 76), (4, 72), (6, 76)],
    [(0, 79), (1, 76), (2, 74), (4, 71), (6, 74)],
    [(0, 79), (2, 76), (3, 74), (4, 71), (6, 74), (7, 76)],
    [(0, 76), (2, 72), (4, 74), (6, 72)],
]
BASS = [(0, 0, 0.75), (1.5, 0, 0.45), (2.5, 0, 0.4), (3.25, 12, 0.5)]  # (beat, semitones up, beats long)

pads, keys, arps, low, drums, fx = Track(), Track(), Track(), Track(), Track(), Track()
kick_times = []

for bar in range(BARS):
    name, i, length = section_of(bar)
    t_bar = bar * BAR
    last_bar = bar == BARS - 1
    chord = FINAL if last_bar else CHORDS[bar % 4]
    groove = name in ('grooveA', 'grooveB')

    # Pads everywhere; darker in the intro, opening up as it goes.
    cutoff = {'intro': 700 + 1300 * i / length, 'break': 1300, 'outro': 1600}.get(name, 2200)
    pl, pr = pad(chord['pad'], BAR * (2 if last_bar else 1), cutoff)
    pads.add(t_bar, pl, pan=-0.6, gain=0.12)
    pads.add(t_bar, pr, pan=0.6, gain=0.12)

    # Kalimba arpeggio in eighths (sparser in the intro's first half).
    for step in range(8):
        if name == 'intro' and i < 4 and step % 2:
            continue
        if last_bar and step > 3:
            break
        note = chord['arp'][[0, 1, 2, 3, 2, 1, 2, 3][step]]
        arps.add(t_bar + step * BEAT / 2, kalimba(note), pan=0.35, gain=0.13 if groove else 0.15)

    # Marimba hook: from the second half of the intro on; doubled an octave up late in groove B.
    if (name == 'intro' and i >= 4) or groove or name == 'break' or (name == 'outro' and i < 2):
        phrase = ANSWER if (name == 'grooveB' and (i // 4) % 2 == 1) else HOOK
        for step, note in phrase[bar % 4]:
            g = 0.24 if groove else 0.16
            keys.add(t_bar + step * BEAT / 2, marimba(note), pan=-0.2, gain=g)
            if name == 'grooveB' and i >= 8:
                keys.add(t_bar + step * BEAT / 2 + 0.012, marimba(note + 12, 0.5), pan=0.3, gain=0.08)

    # Drums and bass in the grooves.
    if groove:
        for beat in (0, 2):
            drums.add(t_bar + beat * BEAT, kick(), gain=0.55)
            kick_times.append(t_bar + beat * BEAT)
        if i % 2 == 1:  # a ghost kick every other bar for some bounce
            drums.add(t_bar + 2.75 * BEAT, kick(), gain=0.25)
        for beat in (1, 3):
            drums.add(t_bar + beat * BEAT, snap(), pan=0.1, gain=0.32)
        for step in range(8):
            drums.add(t_bar + step * BEAT / 2, shaker(step % 2 == 1), pan=0.45, gain=0.10 if step % 2 else 0.06)
        for step in (1, 3, 5, 7):  # hats on the off-beats
            drums.add(t_bar + step * BEAT / 2, hat(), pan=-0.3, gain=0.07)
        for beat, up, dur in BASS:
            low.add(t_bar + beat * BEAT, bass(chord['root'] + up, dur * BEAT), gain=0.24)
    elif name == 'intro' and i >= 4:
        for step in range(8):
            drums.add(t_bar + step * BEAT / 2, shaker(step % 2 == 1), pan=0.45, gain=0.05)

    # Swells into each groove.
    if (name == 'intro' and i == length - 1) or (name == 'break' and i == length - 1):
        fx.add(t_bar, swell(BAR), gain=0.05)

# Sidechain pump: pads and bass dip under each kick.
t = np.arange(N) / SR
duck = np.ones(N)
for tk in kick_times:
    i0 = int(tk * SR)
    seg = t[i0:i0 + int(0.5 * SR)] - tk
    duck[i0:i0 + len(seg)] = np.minimum(duck[i0:i0 + len(seg)], 1 - 0.35 * np.exp(-seg / 0.15))


def reverb(x, seconds=2.2, seed=0):
    r = np.random.default_rng(seed)
    n = int(seconds * SR)
    tt = np.arange(n) / SR
    ir = r.standard_normal(n) * np.exp(-tt / (seconds / 6.9))
    ir = lowpass(ir, 6000)
    return fftconvolve(x, ir / np.sqrt((ir ** 2).sum()))[:N]


mix = np.zeros((2, N))
for track, g, wet, sidechain in ((pads, 1.0, 0.25, True), (keys, 1.0, 0.18, False), (arps, 1.0, 0.25, False),
                                  (low, 1.0, 0.0, True), (drums, 1.0, 0.06, False), (fx, 1.0, 0.3, False)):
    st = track.stereo() * g
    if sidechain:
        st = st * duck
    if wet:
        st = st + wet * np.stack([reverb(st[0], seed=1), reverb(st[1], seed=2)])
    mix += st

# Gentle tone shaping to sit warm and a bit soft on top, then a soft limiter and fades.
mix = np.stack([lowpass(c, 15000) for c in mix])
mix /= np.abs(mix).max()
mix = np.tanh(1.6 * mix) / np.tanh(1.6)
fade_in = np.minimum(1, t / 1.5)
fade_out = np.clip((N / SR - t) / TAIL, 0, 1) ** 1.5
mix *= fade_in * fade_out
mix *= 0.89 / np.abs(mix).max()  # peak at about -1 dBFS

out = Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).resolve().parent.parent / 'src/assets/bgm-isla.mp3')
pcm = (np.clip(mix.T, -1, 1) * 32767).astype('<i2').tobytes()
subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 's16le', '-ar', str(SR), '-ac', '2', '-i', '-',
                '-c:a', 'libmp3lame', '-b:a', '128k', str(out)], input=pcm, check=True)
print(f'wrote {out} ({N / SR:.1f}s)')
