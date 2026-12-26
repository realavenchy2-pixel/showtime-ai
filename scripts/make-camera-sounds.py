"""The camera picker's sounds, made from scratch: a dial that clicks past each camera, and the shutter it lands on.

Run: python3 scripts/make-camera-sounds.py     (needs numpy and scipy)
"""
import wave

import numpy as np
from scipy.signal import butter, sosfilt

RATE = 44_100
rng = np.random.default_rng(35)


def silence(seconds):
    return np.zeros(int(seconds * RATE))


def snap(out, at, low, high, decay, loud, attack=0.0004):
    """A hard little burst of noise in one band: metal on metal."""
    n = int(max(decay * 9, 0.004) * RATE)
    t = np.arange(n) / RATE
    noise = sosfilt(butter(3, [low, high], 'band', fs=RATE, output='sos'), rng.standard_normal(n + 400))[400:]
    hit = noise * np.minimum(1, t / attack) * np.exp(-t / decay)
    add(out, at, hit / np.abs(hit).max() * loud)


def ring(out, at, pitch, decay, loud, drop=0.0):
    """What the body does when it's hit: a short note that dies right away."""
    n = int(decay * 8 * RATE)
    t = np.arange(n) / RATE
    tone = np.sin(2 * np.pi * (pitch * t - drop * t * t / 2)) * np.exp(-t / decay) * np.minimum(1, t / 0.0006)
    add(out, at, tone * loud)


def add(out, at, piece):
    i = int(at * RATE)
    piece = piece[: len(out) - i]
    out[i : i + len(piece)] += piece


def save(name, out, peak):
    out = np.tanh(out / np.abs(out).max() * 1.15)
    out = out / np.abs(out).max() * peak
    fade = int(0.004 * RATE)
    out[-fade:] *= np.linspace(1, 0, fade)
    with wave.open(f'assets/sounds/{name}.wav', 'wb') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(RATE)
        w.writeframes((out * 32767).astype(np.int16).tobytes())
    print(f'assets/sounds/{name}.wav  {len(out) / RATE:.2f}s')


# One stop on the dial: the ball drops into its notch, and the ring settles against it.
dial = silence(0.06)
snap(dial, 0.0, 2600, 7800, 0.0022, 1.0, attack=0.0002)
ring(dial, 0.0, 3150, 0.0045, 0.30)
ring(dial, 0.0, 410, 0.007, 0.34, drop=6000)
snap(dial, 0.0085, 3200, 9500, 0.0016, 0.34, attack=0.0002)
save('dial', dial, 0.5)

# The shutter: mirror up, first curtain, second curtain, mirror down, and the body around it.
shutter = silence(0.30)
snap(shutter, 0.000, 700, 3600, 0.0075, 0.85)
ring(shutter, 0.000, 185, 0.024, 0.55, drop=900)
snap(shutter, 0.004, 3000, 9000, 0.0030, 0.45)
snap(shutter, 0.041, 2800, 9500, 0.0036, 0.80, attack=0.0002)
ring(shutter, 0.041, 2350, 0.006, 0.16)
snap(shutter, 0.096, 2200, 8200, 0.0050, 1.00, attack=0.0002)
ring(shutter, 0.096, 235, 0.018, 0.42, drop=1200)
snap(shutter, 0.128, 900, 3200, 0.0110, 0.40)
ring(shutter, 0.128, 150, 0.026, 0.26, drop=400)
tail = np.arange(len(shutter)) / RATE
shutter += sosfilt(butter(2, [500, 4200], 'band', fs=RATE, output='sos'), rng.standard_normal(len(shutter))) * np.exp(-tail / 0.07) * 0.018
save('shutter', shutter, 0.72)
