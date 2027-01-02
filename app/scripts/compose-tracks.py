"""Render Toptick's original instrumental edits, offline, using NumPy and FFmpeg.
Run with .venv/bin/python scripts/compose-tracks.py. Optional arguments are track
numbers (1-based). No samples, soundfonts or network services are used.
"""

import concurrent.futures
import json
import math
import re
import subprocess
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "media/soundtracks"
WORK = ROOT / "build/soundtracks"
SR = 44100
TAU = math.tau
sin, exp = np.sin, np.exp

# Scores. The first character of each note gives its sixteenth position
# (0..v over two bars), then a semitone offset and optional /length.
# The bass follows the chords. Melody offsets are relative to the song key.
# Fields: title, style, bpm, tonic MIDI, changes, kit, bass voice / notes,
# backing voice / comping, solo voice / hook, second voice.
# fmt: off
SONGS = [
    ('Black Ice', 'Drift phonk', 144, 30, '0m 0m 1M 0m', 'drift',
     'fuzz', '0 6 9/2 b12 e7', 'choir', 'wash', 'iron',
     '07/3 37 61 97 b8 d7 e3 g0/4 m0 p3 s1 u-2', 'string'),
    ('Riva', 'Slowed house', 102, 34, '0n -5n -4J -2S', 'slow',
     'moog', '2 6 9 a/2 e12', 'velvet', 'skip', 'vox',
     '010/5 77/3 b3 d5/3 g7/5 n3 q2/3 u-2', 'glass'),
    ('Private Terminal', 'Luxury trap', 140, 32, '0n 0n -4J -5m', 'cartel',
     'glide', '0/7 7 9/4 f12', 'string', 'pulse', 'ivory',
     '012/4 67 83 b2 e3 g10/4 m7 q5 t3 u0', 'harp'),
    ('Pacific Gate', 'Synthwave', 112, 33, '-4J 0m 3M -2M', 'wave',
     'roll', '0 2 412 6 8 a7 c e12', 'saw', 'wash', 'bender',
     '03/6 72 97/5 e10 g12/7 n10 q7/3 u5', 'pluck'),
    ('Redline Fever', 'Brazilian funk', 132, 29, '0m 0m 0m 1M', 'baile',
     'thud', '0 3/2 6 8/2 b c12 e', 'brass', 'shout', 'chop',
     '00 30 67 81 b1 d0 g0 j12 m7 o3 r1 u-1', 'iron'),
    ('Blind Apex', 'Bass house', 128, 31, '0m -2M 0m -4M', 'club',
     'growl', '2 57 6 a c12 e', 'air', 'lift', 'brass',
     '00/2 67 80 b10 e5 g0/3 m12 o10 r7 t3 u2', 'acid'),
    ('Sable', 'Dark trap', 150, 35, '0m 0m 1M -5d', 'drill',
     'glide', '0/6 6 9/4 d12 e', 'choir', 'wash', 'harp',
     '07/3 87 a8 b7 e3 g3/4 n-2 o1 s0/3', 'vox'),
    ('Club Riviera', 'Disco funk', 116, 31, '0n 5D 3J -2S', 'funk',
     'slap', '0/2 312 57 6 8/2 a12 c f7', 'clav', 'funk', 'silk',
     '07 910 a12/3 d14 f10 g7/4 m5 n7 r3 u2', 'brass'),
    ('Carbon Dust', 'Industrial phonk', 136, 33, '0m 0m -2m 0m', 'metal',
     'reese', '0 4 67 8 b c e-2', 'string', 'shout', 'glock',
     '012 312 61 77 91 c0/3 g12 i15 l12 m10 p7 s6 u7', 'iron'),
    ('Silhouette', 'Night garage', 134, 30, '0n -4J -5n -2S', 'garage',
     'round', '0/3 512 6 9 c7 e', 'velvet', 'garage', 'chop',
     '03/3 57 610 a7 d2 f3 g5/3 l3 o0/4 t2', 'tine'),
    ('Boulevard Noir', 'Cinematic trap', 126, 29, '0m -4J 0m -5d', 'score',
     'deep', '0/8 a/4 e12', 'string', 'wash', 'horn',
     '00/6 63 a7/5 g8/5 m7 q3 s0/3', 'ivory'),
    ('Afterglow', 'Dreamwave', 96, 36, '-4J -2M 0n 3J', 'linn',
     'roll', '0 2 47 6 8 a12 c7 e', 'air', 'wash', 'silk',
     '07/6 88/3 c12/4 g10/5 m7 o5/4 u3', 'glass'),
    ('Fast Money', 'Memphis phonk', 156, 31, '0m -2m 0m 1M', 'south',
     'fuzz', '0 5 6 912 a e', 'tape', 'skip', 'iron',
     '03 27 50 60 a1 b0 d-2 g3 i7 k10 n7 q3 t1 v0', 'glock'),
    ('Sunset Toll', 'Afro house', 120, 32, '0n -5n -4J -2M', 'afro',
     'round', '0 3 6 a12 c e7', 'saw', 'lift', 'wood',
     '012 37 610 87 b3 d5 g7 j5 m3 p0 s2 u5', 'vox'),
    ('Dead Reckoning', 'Dark drum & bass', 174, 30, '0m 0m -4M -2M', 'jungle',
     'reese', '0/6 6 a/4 e7', 'choir', 'lift', 'acid',
     '07/3 60 83/4 d0 g3/4 l2 n0 s-2/3', 'brass'),
    ('Corsa Notte', 'Slowed phonk', 104, 35, '0m 1M 0m -2m', 'slowdrift',
     'thud', '0/3 4 6 8 b c e12', 'tape', 'wash', 'glock',
     '07/3 31 60 87 b8 d7 g3/4 m1 n3 q1 t0', 'vox'),
    ('Penthouse Key', 'Jazz trap', 138, 33, '0n 5D -4J -5d', 'jazz',
     'deep', '0/6 7 a/4 e7', 'velvet', 'skip', 'tine',
     '014/5 710 97 b3 e5 g7/5 n5 p3 t2 v-1', 'silk'),
    ('Oil Slick', 'Electro breaks', 130, 29, '0m 0m -5m -2M', 'breaks',
     'growl', '0 3 6 87 a d12 f', 'brass', 'garage', 'acid',
     '00 30 57 87 b3 d5 e7 g10/3 l7 n5 p3 s2 u0', 'bender'),
    ('Monte Carlo', 'French house', 124, 34, '-4J 3J 0n -2S', 'french',
     'slap', '0/2 212 5 67 8 a c12 e7', 'tape', 'disco', 'pluck',
     '03/4 67 a10 c12/3 g14/3 l12 o10 q7 s5 u7', 'clav'),
    ('Night Freight', 'Wave trap', 148, 32, '0m -4M 3M -2M', 'wave808',
     'glide', '0/7 7 b/3 e12', 'air', 'wash', 'bender',
     '012/7 810 c7/4 g3/5 m5 o7/5 v10', 'chop'),
    ('Monsoon', 'Liquid drum & bass', 172, 35, '0n -4J 3J -2S', 'liquid',
     'round', '0/5 6 a/5 f7', 'velvet', 'wash', 'glass',
     '07/4 610 912/3 e14 g15/6 o14 r10 t7', 'vox'),
    ('Cold Start', 'Hard techno', 148, 31, '0m 0m 0m 1M', 'hard',
     'rumble', '2 6 a e', 'choir', 'shout', 'brass',
     '00 30 60 97 a1 d0 g0 k0 n7 q6 t1 u-1', 'acid'),
    ('Silver Coast', 'Organic house', 117, 33, '0n 3J -4J -2S', 'coast',
     'moog', '0/2 3 6 912 b e7', 'air', 'skip', 'nylon',
     '010 27 43 75 a7/3 e12 g10 i7 k5 n3 q2 u5', 'wood'),
    ('Vanta', 'UK drill', 142, 30, '0m 0m 1M 0m', 'uk',
     'glide', '0/4 5 712 b d12 f7', 'string', 'lift', 'choir',
     '07/4 61 80/4 d3 g3/6 o0/4 u-2', 'ivory'),
    ('Pit Lane', 'Garage funk', 132, 36, '0n -5n 0n 5D', 'speed',
     'slap', '0/2 3 57 612 9 b12 e', 'clav', 'garage', 'horn',
     '03 57 610 912/3 e7 g5/3 m3 o0 r7 t10 v12', 'chop'),
    ('Heavy Weather', 'Midtempo bass', 98, 32, '0m 0m -4M -5m', 'stomp',
     'growl', '0/3 4 67 8/3 c f12', 'saw', 'shout', 'string',
     '00/4 77 a10/3 d7 g3/4 m0 o-2/4 u-5', 'horn'),
    ('Velour', 'Downtempo R&B', 92, 31, '-4J -5n 0n 3J', 'rnb',
     'deep', '0/5 6 9/4 d f7', 'tine', 'skip', 'nylon',
     '07/3 510 812/4 e10 g7/3 k5 m3 p0 s2 u3', 'silk'),
    ('Rush Hour', 'Italo disco', 122, 29, '0m -2M -4J -5d', 'italo',
     'roll', '0 212 4 612 8 a12 c7 e12', 'saw', 'disco', 'pluck',
     '07/3 40 63 97 c10/3 g12/4 m10 o8 r7 u-1', 'bender'),
    ('Split Second', 'Rally breaks', 152, 34, '0m 3M -2M -4M', 'rally',
     'fuzz', '0/3 3 6 a12 c f', 'tape', 'pulse', 'chop',
     '00 23 67 97 c3 e5 g10/3 l7 n5 q3 t7 u8', 'acid'),
    ('Last Exit', 'Melodic techno', 126, 35, '0m -4J -2M -5m', 'pulse',
     'moog', '1 2 3 5 6 77 9 a b d e f12', 'string', 'wash', 'pluck',
     '00 37 52 73 a7 c12 e10 g2 j7 l5 n10 q12 s7 u3', 'bender'),
]

# Kick (alternate bars separated by a slash), backbeat, hats, open hat,
# auxiliary percussion, snare colour, bass drum fundamental, swing.
GROOVES = {
    'drift': ('048c/048bc', '4c', '0268ae', '26ae', '37df', 'snap', 52, .03),
    'slow': ('048c', '4c', '03578bdf', '26ae', '39e', 'clap', 47, .12),
    'cartel': ('06b/037ae', '8', '02468acef', '6e', '3d', 'snap', 55, .045),
    'wave': ('048c/0468c', '4c', '02468ace', '6e', '3b', 'gate', 57, .025),
    'baile': ('0368be/0369bcf', '3b', '0369be', '6d', '256ade', 'rim', 62, .08),
    'club': ('048c', '4c', '035789df', '26ae', '579f', 'clap', 51, .07),
    'drill': ('067d/039be', '8/8e', '0369cde', '4b', '2a', 'rim', 48, .045),
    'funk': ('068ac/0368ac', '4c', '023456789abcef', 'ae', '379d', 'live', 60, .12),
    'metal': ('048c/0348ac', '4c', '024678abce', '2a', '167af', 'gate', 50, 0),
    'garage': ('069/03ad', '4c', '235679abdf', '2e', '38b', 'rim', 55, .24),
    'score': ('0ab/067d', '8', '024678ace', '6', '3e', 'gate', 46, .02),
    'linn': ('068c/038ac', '4c', '02468abce', '6e', '3bf', 'gate', 56, .09),
    'south': ('036b/069af', '8', '0245678acd', '2e', '7b', 'snap', 51, .1),
    'afro': ('048c/048cf', '4c', '012356789abdef', '6e', '0369be', 'rim', 52, .14),
    'jungle': ('0a/036a', '4c', '0245689acef', '28', '37bd', 'live', 65, .025),
    'slowdrift': ('048c/0468ce', '4c', '02368abe', '26ae', '5bf', 'snap', 46, .08),
    'jazz': ('07a/036ad', '8', '02468abe', '6', '3df', 'rim', 53, .16),
    'breaks': ('036a/069b', '4c', '023568abdef', '2e', '79b', 'live', 61, .075),
    'french': ('048c', '4c', '0235789bdf', '26ae', '37bf', 'live', 55, .115),
    'wave808': ('06b/059be', '8', '02468ace', '6a', '3d', 'gate', 51, .025),
    'liquid': ('0a/078a', '4c', '023468abce', '68', '37df', 'live', 63, .065),
    'hard': ('048c/048ce', '4c', '0123456789abcdef', '26ae', '369c', 'snap', 47, 0),
    'coast': ('048c', '4c', '01356789abdef', '26ae', '358ad', 'clap', 49, .16),
    'uk': ('06b/037ad', '8/c', '0369cf', '2a', '5be', 'snap', 49, .04),
    'speed': ('036a/069d', '4c', '0235679abdf', '6e', '38b', 'clap', 56, .19),
    'stomp': ('048c/0348bc', '4c', '0268acde', '2a', '357df', 'gate', 49, .035),
    'rnb': ('069/03aef', '4c', '023568acdf', '6e', '7b', 'rim', 48, .165),
    'italo': ('048c', '4c', '024678abce', '26ae', '3bf', 'gate', 55, .02),
    'rally': ('036a/069ae', '4c', '024568abde', '2e', '37bdf', 'live', 60, .055),
    'pulse': ('048c', '4c', '035789bdf', '26ae', '36cf', 'clap', 50, .035),
}

# fmt: on


def clock(seconds):
    return np.arange(round(seconds * SR), dtype=np.float32) / SR


def rms(x):
    return np.sqrt(np.mean(np.square(x)) + 1e-12)


def norm(x):
    return x / max(np.max(np.abs(x)), 0.0001)


def spectrum(x, hp=0, lp=20000, peaks=()):
    """Smooth shelves and optional resonances. Zero padding keeps transients local."""
    n = 1 << (len(x) + 2048).bit_length()
    f = np.fft.rfftfreq(n, 1 / SR).astype("f")
    gain = 1 / np.sqrt(1 + (f / lp) ** 6)
    if hp:
        gain /= np.sqrt(1 + (hp / (f + 0.01)) ** 6)
    for center, width, level in peaks:
        gain *= 1 + level * exp(-0.5 * ((f - center) / width) ** 2)
    return np.fft.irfft(np.fft.rfft(x, n) * gain, n)[: len(x)]


def noise(rng, t, hp=0, lp=20000, peaks=()):
    x = spectrum(rng.standard_normal(len(t), dtype="f"), hp, lp, peaks)
    return x / rms(x)


def hz(midi):
    return 440 * 2 ** ((midi - 69) / 12)


def gate(t, length, attack=0.003, release=0.045):
    return (1 - exp(-t / attack)) * exp(-np.maximum(t - length, 0) * (4 / release))


def synth(rng, kind, pitch, length, colour):
    """Layered oscillators, inharmonic partials, formants and string models."""
    broad = kind in ("string", "air", "choir", "saw", "horn", "silk", "bender")
    release = 0.31 if broad else 0.14
    t = clock(length + release)
    f = hz(pitch)
    drift = rng.uniform(-0.45, 0.45)
    p = TAU * f * t
    vibrato = sin(TAU * (4.7 + drift) * t) * (1 - exp(-t * 8))
    # Phase modulation depth scales with frequency to preserve vibrato width.
    p += f * 0.00068 * vibrato
    attack = 0.003
    if kind in ("iron", "glock"):
        # Struck, slightly discordant metal with a driven square-wave body.
        q = p + 0.48 * (1 - exp(-t * 105))
        r = 1.493 if kind == "iron" else 1.411
        body = np.tanh(3.2 * sin(q)) + 0.61 * np.tanh(2.6 * sin(q * r))
        ring = 0.67 * sin(q * 2.013) + 0.36 * sin(q * 3.526)
        x = body * exp(-t * 9) + ring * exp(-t * 19) + 0.51 * sin(q) * exp(-t * 5)
        x = spectrum(np.tanh(x * 1.55), 185, 4600 if kind == "iron" else 3050)
        x *= exp(-t * (4.8 if kind == "iron" else 2.7))
        attack = 0.00055
    elif kind in ("wood", "glass", "tine", "ivory", "velvet"):
        # Phase-modulated struck instruments. The tine detunes under impact.
        ratio, index, decay, depth = {
            "wood": (3.02, 2.4, 7.6, 0.35),
            "glass": (2.007, 2.1, 2.55, 0.4),
            "tine": (1.001, 2.25, 2.1, 0.6),
            "ivory": (1.002, 1.03, 2.6, 0.45),
            "velvet": (2.0, 0.9, 1.45, 0.4),
        }[kind]
        x = sin(p + index * exp(-t * 14) * sin(ratio * p))
        x += depth * sin(2.001 * p + 0.5 * sin(3 * p)) * exp(-t * 4)
        x += 0.23 * sin(p * 0.997 + drift)
        x += (0.3 if kind == "glass" else 0.13) * sin(4.038 * p) * exp(-t * 10)
        if kind == "ivory":
            for j in range(3, 10):
                x += 1.1 / j * sin(p * j * (1 + j * j * 0.000083)) * exp(-t * j * 1.8)
        x = x * exp(-t * decay) + 0.13 * noise(rng, t, 1250, 5600) * exp(-t * 120)
        x = np.tanh(1.35 * x)
    elif kind in ("harp", "nylon", "clav", "pluck"):
        # Pick position and stiffness govern harmonic nodes and decay.
        position, damping, twang = {
            "harp": (0.18, 3.2, 0.00004),
            "nylon": (0.27, 4.0, 0.000015),
            "clav": (0.115, 9.5, 0.00001),
            "pluck": (0.08, 5.0, 0.000002),
        }[kind]
        p += 0.56 * (1 - exp(-t * 70))
        x = np.zeros_like(t)
        for j in range(1, min(22, int(14500 / f))):
            a = math.sin(math.pi * j * position) / (j**0.95)
            x += (
                a
                * sin(p * j * (1 + j * j * twang) + 0.15 * j)
                * exp(-t * (damping + j**1.4 * 0.74))
            )
        x += 0.075 * noise(rng, t, 1550, 7700) * exp(-t * 145)
        if kind == "nylon":
            x = spectrum(x, 100, 6700, [(235, 70, 0.7), (780, 290, 0.5)])
        x = np.tanh(x * (3.5 if kind == "clav" else 1.6))
        attack = 0.0009
    elif kind in ("vox", "choir", "chop"):
        # Excite moving vocal formants with two pitch-scooped glottal sources.
        p -= f * 0.0033 * (1 - exp(-t * 46))
        q = p + 0.4 * vibrato
        x = (q / TAU % 1) + ((q * 1.007 / TAU + 0.32) % 1) - 1
        x += 0.054 * rng.standard_normal(len(t), dtype="f")
        a = spectrum(x, 180, 4000, [(695, 130, 4), (1210, 170, 3), (2530, 190, 2)])
        b = spectrum(x, 180, 4000, [(416, 110, 4), (980, 144, 3), (2800, 160, 1.8)])
        morph = exp(-t * (9 if kind == "vox" else 4))
        if kind == "choir":
            morph *= 0.35
        x = a * morph + b * (1 - morph)
        attack = 0.075 if kind == "choir" else 0.011
        if kind == "chop":
            x *= exp(-t * 4.6) * (1 + 0.12 * sin(44 * t))
    else:
        # Detuned saw ensemble. Blend filtered spectra for moving cutoff
        # without sweeping a high-Q digital filter across Nyquist.
        bend, attack, cutoff, detune = {
            "string": (0.0015, 0.032, 4300, 0.009),
            "air": (0.001, 0.08, 1800, 0.015),
            "saw": (0.0016, 0.023, 3100, 0.012),
            "silk": (0.003, 0.021, 2450, 0.006),
            "bender": (0.008, 0.013, 3700, 0.011),
            "brass": (0.004, 0.003, 3350, 0.016),
            "horn": (0.006, 0.02, 2300, 0.009),
            "tape": (0.0015, 0.009, 2350, 0.014),
            "acid": (0.003, 0.002, 4250, 0.004),
        }[kind]
        p -= bend * f * (1 - exp(-t * 17))
        if kind == "tape":
            p += 0.0015 * f * sin(24 * t) + 0.18 * sin(57 * t)
        p /= TAU
        x = np.zeros_like(t)
        for offset in (-1, -0.36, 0, 0.51, 1.02):
            x += (p * (1 + detune * offset) + rng.random()) % 1 - 0.5
        x += 0.42 * sin(TAU * p)
        if kind in ("brass", "horn"):
            x = np.tanh(x * 1.55 + 0.67 * sin(p * TAU * 0.5))
        if kind == "string":
            x += 0.11 * noise(rng, t, 800, 5500)
        if kind == "acid":
            x = np.tanh(3 * x)
        br = spectrum(
            x, 120, cutoff * colour, [(1760, 365, 1.9 if kind == "acid" else 0.18)]
        )
        lo = spectrum(
            x, 90, max(f * 1.35, 645), [(725, 167, 1.5 if kind == "acid" else 0.1)]
        )
        motion = exp(-t * (13 if kind == "acid" else 5))
        if kind in ("string", "air", "saw", "silk"):
            motion = 0.45 + 0.24 * sin(t * 7 + drift)
        x = lo + (br - lo) * motion
        if kind in ("brass", "acid", "tape"):
            x *= exp(-t * 3)
    return norm(x * gate(t, length, attack, release))


def bass(kind, pitch, length, dest):
    t = clock(length + 0.038)
    f = hz(pitch)
    slide = np.maximum(0, t - max(0.015, length - 0.088))
    phase = f * t + 0.105 * (1 - exp(-t * 145))
    if dest is not None:
        phase += (hz(dest) - f) * (slide - 0.03 * (1 - exp(-slide / 0.03)))
    p = TAU * phase
    fundamental = sin(p)
    if kind in ("thud", "fuzz", "glide", "deep"):
        drive = {"thud": 2.65, "fuzz": 4.3, "glide": 1.68, "deep": 1.13}[kind]
        grit = sin(p + 0.27 * sin(p * 2)) + 0.29 * sin(p * 2 + 0.37)
        x = 0.59 * fundamental + 0.54 * np.tanh(grit * drive)
        x += 0.15 * sin(p * 3) * exp(-t * 13)
        x *= exp(-t * (2.9 if kind == "thud" else 0.83))
    elif kind in ("reese", "growl", "rumble"):
        movement = 1.7 if kind == "reese" else 3.6
        ph = 2 * phase
        mid = ((ph + t * movement) % 1) + ((ph - t * movement * 0.8 + 0.28) % 1) - 1
        mid += 0.38 * sin(2 * p + 2.2 * sin(p) * exp(-t * 7))
        mid = np.tanh(mid * 2.3)
        grit = spectrum(mid, 87, 1900, [(640, 180, 1.3)])
        x = 0.86 * fundamental + 0.56 * spectrum(mid, 80, 330)
        x += (0.36 if kind == "growl" else 0.23) * grit * (0.45 + 0.55 * exp(-t * 12))
        if kind == "rumble":
            x = np.tanh(x * 2)
    elif kind == "slap":
        x = fundamental.copy()
        for j in range(2, 20):
            x += sin(p * j * (1 + j * 0.0004) + 0.45 * j) * exp(-t * j * 2.5) * 1.6 / j
        x = np.tanh(1.75 * x) * exp(-t * 3)
    else:
        amount = {"moog": 1.25, "roll": 1.85, "round": 0.62}[kind]
        x = fundamental + 0.28 * sin(p * 2)
        for j in range(3, 12):
            x += amount / j * sin(p * j) * exp(-t * 2 * j)
        x = np.tanh(x * 1.43) * exp(-t * 1.25)
    return norm(spectrum(x, 24, 2800) * gate(t, length, 0.004, 0.038))


def kit(rng, groove):
    *_, style, k, _ = GROOVES[groove]
    sounds = {}
    t = clock(0.53)
    # Fast beater, pitched knock and long low membrane.
    p = TAU * (k * t + 1.31 * (1 - exp(-t * 50)) + 0.74 * (1 - exp(-t * 290)))
    body = sin(p) * exp(-t * (10.3 if k < 55 else 13.5))
    body += 0.18 * sin(2 * p) * exp(-t * 23) + 0.14 * sin(3 * p) * exp(-t * 49)
    body += 0.16 * noise(rng, t, 1000, 6200) * exp(-t * 245)
    drive = 2.3 if groove in ("hard", "drift", "metal", "baile", "stomp") else 1.38
    sounds["kick"] = norm(
        spectrum(np.tanh(drive * body), 28, 9600) * gate(t, 0.41, 0.00032)
    )
    t = clock(0.49)
    tuning = rng.uniform(164, 218)
    p = TAU * (tuning * t + 0.59 * (1 - exp(-t * 90)))
    rattle = noise(rng, t, 950, 12500, [(2160, 880, 0.9)])
    membrane = (sin(p) + 0.53 * sin(1.72 * p)) * exp(-t * 26)
    clap = np.zeros_like(t)
    for start in (0, 0.009, 0.014, 0.026):
        clap += np.where(
            t >= start, exp(-(t - start) * (190 if start < 0.02 else 21)), 0
        )
    air = noise(rng, t, 740, 7400, [(1380, 440, 2.4)])
    if style == "rim":
        x = (sin(p * 2.5) + 0.52 * sin(p * 4.1)) * exp(-t * 53) + 0.48 * air * exp(
            -t * 32
        )
    elif style == "clap":
        x = 0.85 * air * clap + 0.26 * membrane + 0.23 * rattle * exp(-t * 28)
    elif style == "live":
        x = membrane + 0.72 * rattle * exp(-t * 17) + 0.28 * air * exp(-t * 29)
    elif style == "gate":
        x = membrane + 0.58 * air * clap + 0.62 * rattle * exp(-t * 12)
        x += 0.27 * noise(rng, t, 350, 4800) * gate(t, 0.152, 0.025, 0.073)
    else:
        x = 0.85 * membrane + 0.73 * air * clap + 0.5 * rattle * exp(-t * 23)
    sounds["snare"] = norm(np.tanh(1.33 * x) * gate(t, 0.39, 0.00045))
    for name, decay in [("hat", 57), ("open", 13), ("ride", 5.1)]:
        t = clock(6 / decay)
        metallic = sum(
            np.sign(sin(t * TAU * f)) for f in (409, 569, 727, 863, 1031, 1201)
        )
        metallic = spectrum(metallic, 6300, 14300)
        sizzle = noise(rng, t, rng.uniform(4900, 7800), 15400, [(9420, 920, 0.39)])
        x = 0.75 * sizzle + 0.31 * metallic / rms(metallic)
        x *= 0.68 * exp(-t * decay) + 0.32 * exp(-t * 163)
        sounds[name] = norm(np.tanh(x) * gate(t, t[-1], 0.00049))
    t = clock(0.24)
    p = TAU * (rng.uniform(357, 625) * t + 0.27 * (1 - exp(-t * 125)))
    sounds["tick"] = norm(
        (sin(p) + 0.48 * sin(p * 1.61) + 0.44 * noise(rng, t, 1250, 5300))
        * exp(-t * 50)
        * gate(t, 0.16, 0.00062)
    )
    for i, freq in enumerate((195, 142, 101)):
        t = clock(0.34)
        p = TAU * (freq * t + 0.81 * (1 - exp(-t * 55)))
        x = (
            sin(p)
            + 0.31 * sin(p * 1.55)
            + 0.24 * noise(rng, t, 800, 5100) * exp(-t * 74)
        )
        sounds["tom" + str(i)] = norm(
            np.tanh(x * 1.33) * exp(-t * 15) * gate(t, 0.27, 0.00055)
        )
    return sounds


CHORDS = {
    "m": [0, 7, 12, 15],
    "M": [0, 7, 12, 16],
    "n": [0, 7, 10, 15, 26],
    "J": [0, 7, 11, 16, 24],
    "S": [0, 7, 12, 14],
    "D": [0, 7, 10, 16, 26],
    "d": [0, 7, 10, 16],
}
COMP = {
    "wash": "0/15.75",
    "skip": "0/4 6/1.5 a/4",
    "lift": "0/6 a/5",
    "pulse": "0/2 3/2 6/2 8/2 b/2 e/1.5",
    "shout": "0/2 6/1.5 b/1.5",
    "garage": "0/3 5/1 7/2 b/1 e/1",
    "funk": "1/1 3/.6 6/1 9/.7 b/1.5 f/.65",
    "disco": "0/3 3/1 6/2 8/2.5 b/1 e/2",
}


def parse(score):
    for note in score.split():
        name, _, length = note.partition("/")
        yield int(name[0], 32), int(name[1:] or 0), float(length or 0)


def steps(pattern, bar):
    alt = pattern.split("/")
    return [int(i, 16) for i in alt[bar % len(alt)]]


def put(track, start, x, gain, pan=0):
    i = max(0, round(SR * start))
    n = min(len(x), len(track) - i)
    if n > 0:
        track[i : i + n, 0] += x[:n] * (gain * math.sqrt(1 - pan))
        track[i : i + n, 1] += x[:n] * (gain * math.sqrt(1 + pan))


def convolve(x, ir):
    n = 1 << (len(x) + len(ir) - 2).bit_length()
    return np.fft.irfft(np.fft.rfft(x, n) * np.fft.rfft(ir, n), n)[: len(x)]


def space(rng, x, decay, predelay):
    """Stereo early reflections and diffuse, damped tails."""
    result = np.zeros_like(x)
    mono = x.mean(axis=1)
    t = clock(decay)
    for side in range(2):
        ir = noise(rng, t, 280, 5600) * exp(-t * 9 / decay) + noise(
            rng, t, 320, 2200
        ) * exp(-t * 6 / decay)
        ir *= 1 - exp(-t * 43)
        ir /= np.sqrt(np.sum(ir * ir))
        for ms in (0.007, 0.016, 0.025, 0.048, 0.067):
            ir[round((ms + rng.uniform(-0.003, 0.003)) * SR)] += rng.uniform(0.14, 0.37)
        result[:, side] = convolve(mono, np.pad(ir, (round(predelay * SR), 0)))
    return result


def bounce(index):
    (
        _title,
        _genre,
        bpm,
        tonic,
        changes,
        groove,
        low,
        line,
        pad,
        comp,
        lead,
        hook,
        answer,
    ) = SONGS[index]
    rng = np.random.default_rng(5919 + index * 803)
    step = 15 / bpm
    bars = 6 if bpm <= 120 else (8 if bpm <= 156 else 10)
    size = round((bars * step * 16 + 0.145) * SR)
    kick, beat, tops, sub, bed, melody, ornaments, fx = [
        np.zeros((size, 2), dtype="f") for _ in range(8)
    ]
    duck = np.ones(size, dtype="f")
    samples = kit(rng, groove)
    kicks, snares, hats, opens, aux, snare, _, swing = GROOVES[groove]
    changes = [(int(ch[:-1]), CHORDS[ch[-1]]) for ch in changes.split()]
    riff = list(parse(hook))
    bassline = list(parse(line))
    club = len(steps(kicks, 0)) == 4 and "048c" in kicks
    trap = len(steps(snares, 0)) == 1
    colour = rng.uniform(0.83, 1.19)
    split = 4 if bars >= 8 else 2
    for bar in range(bars):
        start = bar * 16 * step
        root, chord = changes[bar % len(changes)]
        bass_key = tonic + root
        if bass_key < 27:
            bass_key += 12
        shift = bar == split - 1
        last = bar == bars - 1
        fill = bar % 2 and not last
        change = split <= bar < split + 2
        cut = 14 if shift else (15.5 if last else 16)

        def at(pos, start=start):
            return start + (pos + (swing if pos % 2 == 1 else 0)) * step

        def hit(name, pos, gain=1.0, pan=0.0, ms=0.0):
            put(
                beat if name in ("snare", "tom0", "tom1", "tom2") else tops,
                at(pos) + ms * 0.001,
                samples[name],
                gain,
                pan,
            )

        for pos in steps(kicks, bar):
            if pos >= cut or (shift and pos >= 12 and index % 3 == 0):
                continue
            put(kick, at(pos), samples["kick"], 1.0 if pos % 4 == 0 else 0.86)
            i = round(SR * at(pos))
            t = clock(0.32)
            n = min(size - i, len(t))
            curve = 1 - 0.85 * exp(
                -((np.maximum(t[:n] - 0.025, 0) / (0.081 if club else 0.067)) ** 1.45)
            )
            duck[i : i + n] = np.minimum(duck[i : i + n], curve)
        for pos in steps(snares, bar):
            hit("snare", pos, 1.0, ms=rng.uniform(-1, 5))
            if snare != "rim":
                hit("snare", pos, 0.235, (-1) ** bar * 0.68, ms=12.7)
            if groove in (
                "liquid",
                "jungle",
                "breaks",
                "funk",
                "jazz",
                "rally",
                "speed",
            ):
                hit("snare", pos - 1, 0.17, -0.27, ms=-3)
                hit("snare", pos + 1.5, 0.12, 0.34, ms=3)
        for pos in steps(hats, bar):
            if pos >= cut:
                continue
            gain = (0.82 if pos % 2 == 0 else 0.51) * rng.uniform(0.8, 1.14)
            hit("hat", pos, gain, rng.uniform(-0.36, 0.06), ms=rng.uniform(-3, 4))
        for pos in steps(opens, bar):
            if pos < cut:
                hit("open", pos, 0.72 if club else 0.56, 0.3, ms=2)
        for j, pos in enumerate(steps(aux, bar)):
            if pos < cut and (bar % 2 or j % 2 == 0):
                organic = groove in ("afro", "baile", "coast", "funk")
                name = "tom" + str((j + bar) % 3) if organic and j % 2 else "tick"
                hit(
                    name,
                    pos,
                    0.44 if organic else 0.25,
                    (-1) ** j * 0.51,
                    ms=rng.uniform(1, 8),
                )
        if trap or groove in ("baile", "garage"):
            for j in range(6 if fill else 3):
                pos = (13 if fill else 6) + j / 3
                hit("hat", pos, 0.66 - j * 0.062, 0.52 - j * 0.18)
        if shift or (fill and bar == 5):
            for j, pos in enumerate([12, 13, 14, 14.5, 15] if trap else [13, 14, 15]):
                hit(
                    "snare" if trap else "tom" + str(j % 3),
                    pos,
                    0.32 + j * 0.098,
                    0.52 - j * 0.23,
                )
        if bar in (0, split) or (bar == bars - 2 and not change):
            hit("ride", 0, 0.76, -0.22)
            t = clock(1.37)
            for pan in (-0.72, 0.72):
                wash = noise(rng, t, 2400, 13400) * exp(-t * 3.8) * gate(t, 1.27, 0.006)
                put(fx, start, wash, 0.036, pan)
        if shift or (bar == bars - 3 and bars > 6):
            # Reverse splash and pitched intake into the next downbeat.
            t = clock(6 * step)
            rise = (t / t[-1]) ** 2.25
            x = noise(rng, t, 640, 10600) + 0.28 * sin(TAU * (183 * t + 137 * t * t))
            x *= rise * gate(t, t[-1] - 0.047, 0.005, 0.046)
            put(fx, at(10), x, 0.064, 0.42)
            put(fx, at(10) + 0.014, x, 0.041, -0.69)
            reverse = synth(rng, pad, tonic + 31, step * 3, colour)[::-1]
            put(fx, at(16) - len(reverse) / SR, reverse, 0.118, -0.27)
        for j, (pos, interval, duration) in enumerate(bassline):
            if pos >= cut:
                break
            next_pos = bassline[j + 1][0] if j + 1 < len(bassline) else 16
            width = min(cut - pos, next_pos - pos, duration or 16)
            if low in ("roll", "slap", "thud"):
                width *= 0.8
            if change and bar % 2 and j == len(bassline) - 2 and interval == 0:
                interval = 12
            dest = None
            if low == "glide" and (interval > 0 or (fill and j == 0)):
                dest = bass_key + (0 if interval else 12)
            if low == "reese" and j == len(bassline) - 1:
                dest = bass_key + 12
            x = bass(low, bass_key + interval, width * step - 0.008, dest)
            put(sub, at(pos), x, 1.0 if interval == 0 else 0.82)
        # Spread upper voices around a centred lower pair. Voicings are
        # inverted into the middle register so the bass has its own octave.
        for pos, _, duration in parse(COMP[comp]):
            if pos >= cut:
                continue
            for j, interval in enumerate(chord):
                key = tonic + root + 24 + interval
                if key > 72:
                    key -= 12
                if comp == "wash" and bar % 2 and j == 0:
                    key += 12
                if j == len(chord) - 1 and comp == "shout" and bar % 2:
                    continue
                x = synth(rng, pad, key, min(duration, cut - pos) * step, colour)
                spread = [-0.35, 0.49, -0.76, 0.78, 0.08][j]
                put(bed, at(pos) + 0.004 * j, x, rng.uniform(0.83, 1.08), spread)
        # Reprise with chord tones on sustained notes and short answers
        # between phrases. Position and microtiming remain tied to the hook.
        for j, (p, offset, duration) in enumerate(riff):
            if p // 16 != bar % 2:
                continue
            pos = p % 16
            if pos >= cut:
                continue
            gap = (riff[j + 1][0] if j + 1 < len(riff) else 32) - p
            width = min(gap - 0.05, cut - pos, duration or 1.48)
            if (bar % 4 >= 2 and (duration >= 3 or pos == 0)) or (last and pos >= 12):
                candidates = [
                    root + i + k for i in chord for k in (-24, -12, 0, 12, 24)
                ]
                offset = min(candidates, key=lambda x: abs(x - offset))
            register = (
                24
                if lead
                in ("iron", "glock", "horn", "brass", "chop", "acid", "string", "choir")
                else 36
            )
            key = tonic + register + offset
            if key < 50:
                key += 12
            main = answer if change and index % 3 == 1 else lead
            x = synth(rng, main, key, width * step, colour)
            pan = 0.11 * math.sin(1.3 * j)
            put(melody, at(pos), x, (0.98 if pos % 2 == 0 else 0.82), pan)
            if (
                (change and pos % 2 == 0)
                or (bar >= 2 and gap >= 4)
                or (last and pos == 0)
            ):
                key2 = key + (12 if key < 63 else -12)
                x = synth(
                    rng,
                    lead if main == answer else answer,
                    key2,
                    width * step * 0.86,
                    colour,
                )
                put(ornaments, at(pos) + 0.009, x, 0.49, -0.34)
            if gap >= 3 and (bar % 2 or change) and pos + gap - 1.08 < cut:
                x = synth(
                    rng,
                    answer,
                    tonic + root + 36 + chord[j % 3] % 12,
                    step * 0.87,
                    colour,
                )
                put(ornaments, at(pos + gap - 1), x, 0.37, 0.45)
        if comp == "wash" and (bar % 4 in (1, 2) or bar >= split):
            for j in range(8):
                if 2 * j >= cut or j % 3 == 1:
                    continue
                interval = chord[(j + bar) % len(chord)]
                key = tonic + root + 36 + interval
                if key > 80:
                    key -= 12
                x = synth(rng, answer, key, 1.45 * step, colour)
                put(ornaments, at(j * 2), x, 0.28, 0.59 * math.sin(j * 2))

    # Sidechain the bass hardest. Preserve the lead transient and let the
    # chord bed swell behind the kick. Each return gets its own stereo field.
    duck = duck[:, None]
    sub *= duck
    bed *= (0.24 + 0.76 * duck) if club else (0.6 + 0.4 * duck)
    melody *= 0.76 + 0.24 * duck
    ornaments *= 0.43 + 0.57 * duck

    def balance(x, target, ceiling):
        x *= min(target / rms(x), ceiling / np.max(np.abs(x)))

    balance(kick, 0.205 if club else 0.164, 0.94)
    balance(beat, 0.094 if trap else 0.115, 0.77)
    balance(tops, 0.048 if club else 0.042, 0.39)
    balance(sub, 0.185 if low in ("deep", "fuzz", "glide", "reese") else 0.158, 0.71)
    balance(bed, 0.096 if comp == "wash" else 0.083, 0.48)
    balance(
        melody, 0.115 if lead not in ("iron", "glock", "chop", "acid") else 0.097, 0.52
    )
    balance(ornaments, 0.053, 0.29)
    room = space(rng, beat + 0.28 * tops, 0.52 if snare != "gate" else 0.93, 0.012)
    hall = space(
        rng, melody + 0.71 * bed + 0.65 * ornaments, 1.87 if trap else 1.39, 0.026
    )
    delay = np.zeros_like(melody)
    dry = melody.mean(axis=1) + 0.46 * ornaments.mean(axis=1)
    echo = spectrum(dry, 375, 4650)
    for n in range(1, 5):
        d = round((3 if index % 3 else 2) * n * step * SR)
        delay[d:, n % 2] += echo[:-d] * (0.36 * 0.52 ** (n - 1))
    music = bed + melody + ornaments + delay + hall * (0.29 if club else 0.39)
    mix = kick + beat + tops + sub + music + fx + 0.23 * room
    # Subsonic cleanup and gentle high-frequency lift before dynamics.
    for ch in range(2):
        mix[:, ch] = spectrum(
            mix[:, ch], 25, 18500, [(272, 155, -0.095), (8100, 4250, 0.115)]
        )
    mix[-round(0.29 * SR) :] *= (
        np.cos(np.linspace(0, math.pi / 2, round(0.29 * SR)))[:, None] ** 2
    )
    mix[:58] *= np.linspace(0, 1, 58)[:, None]
    return mix


def master(mix, gain, ceiling):
    """Stereo-linked short lookahead limiter with a smoothed release."""
    y = 1.37 * np.tanh(mix * gain / 1.37)
    block = 44
    peaks = np.max(np.abs(y), axis=1)
    peaks = np.pad(peaks, (0, (-len(peaks)) % block)).reshape(-1, block).max(axis=1)
    # Work in 1 ms blocks. Keep the minimum gain through the transient.
    reduction = np.maximum(0, 1 - ceiling / np.maximum(0.001, peaks))
    hold = np.lib.stride_tricks.sliding_window_view(np.pad(reduction, (8, 6)), 15).max(
        axis=1
    )
    release = np.maximum.accumulate(hold * np.exp(np.arange(len(hold)) * 0.021))
    hold = release * np.exp(np.arange(len(hold)) * -0.021)
    envelope = np.convolve(hold, np.ones(9) / 9, mode="same")
    y *= (1 - np.repeat(envelope, block))[: len(y), None]
    return y


def probe(mp3):
    meta = json.loads(
        subprocess.check_output(
            [
                "ffprobe",
                "-v",
                "error",
                "-select_streams",
                "a",
                "-show_streams",
                "-of",
                "json",
                mp3,
            ]
        )
    )["streams"]
    assert len(meta) == 1
    stream = meta[0]
    assert (stream["codec_name"], stream["channels"], int(stream["sample_rate"])) == (
        "mp3",
        2,
        SR,
    )
    assert 12 <= float(stream["duration"]) <= 16
    scan = subprocess.run(
        [
            "ffmpeg",
            "-hide_banner",
            "-nostats",
            "-xerror",
            "-i",
            mp3,
            "-af",
            "ebur128=peak=true:framelog=verbose",
            "-f",
            "f32le",
            "-",
        ],
        check=True,
        capture_output=True,
    )
    report = scan.stderr.decode().split("Summary:")[-1]
    lufs = float(re.search(r"I:\s+(-?[.\d]+) LUFS", report)[1])
    peak = float(re.search(r"Peak:\s+(-?[.\d]+) dBFS", report)[1])
    raw = np.frombuffer(scan.stdout, dtype="<f4").reshape(-1, 2)
    assert np.isfinite(raw).all() and len(raw) >= 12 * SR and len(raw) <= 16 * SR
    assert rms(raw[: round(0.05 * SR)]) > 0.035
    assert rms(raw[:, 0] - raw[:, 1]) > 0.015
    assert all(rms(raw[SR * (end - 1) : SR * end]) > 0.05 for end in (6, 9, 12))
    return lufs, peak


def render(index):
    meta = catalog[index]
    temp = WORK / meta["file"]
    x = bounce(index)
    gain, ceiling = 0.69, 0.803
    for _ in range(6):
        y = master(x, gain, ceiling)
        subprocess.run(
            [
                "ffmpeg",
                "-v",
                "error",
                "-y",
                "-f",
                "f32le",
                "-ar",
                str(SR),
                "-ac",
                "2",
                "-i",
                "-",
                "-metadata",
                "title=" + meta["title"],
                "-metadata",
                "genre=" + meta["genre"],
                "-metadata",
                "TBPM=" + str(meta["bpm"]),
                "-id3v2_version",
                "3",
                "-codec:a",
                "libmp3lame",
                "-b:a",
                "192k",
                temp,
            ],
            input=y.astype("<f4").tobytes(),
            check=True,
        )
        lufs, peak = probe(temp)
        if peak <= -1 and abs(lufs + 11.2) < 0.3:
            break
        if peak > -1:
            ceiling *= 10 ** ((-1.4 - peak) / 20)
        gain *= 10 ** ((-11.2 - lufs) / 20)
    assert peak <= -1 and -11.65 <= lufs <= -10.75, (temp, lufs, peak)
    temp.replace(OUT / meta["file"])
    print(
        f"{index + 1:2d}  {meta['title']:20} {len(x) / SR:5.2f}s {lufs:5.1f} LUFS {peak:5.1f} dBTP",
        flush=True,
    )


catalog = [
    {
        "title": title,
        "genre": style,
        "bpm": bpm,
        "file": title.lower().replace(" ", "-") + ".mp3",
    }
    for title, style, bpm, *_ in SONGS
]
if __name__ == "__main__":
    OUT.mkdir(exist_ok=True, parents=True)
    WORK.mkdir(exist_ok=True, parents=True)
    indices = [int(arg) - 1 for arg in sys.argv[1:]] or list(range(len(SONGS)))
    assert all(0 <= i < len(SONGS) for i in indices)
    assert len({m["file"] for m in catalog}) == len(SONGS) == 30
    with concurrent.futures.ProcessPoolExecutor(max_workers=4) as pool:
        list(pool.map(render, indices))
    if all((OUT / m["file"]).exists() for m in catalog):
        temp = WORK / "catalog.json"
        temp.write_text(json.dumps(catalog, indent=2, ensure_ascii=False) + "\n")
        assert (
            sum((OUT / m["file"]).stat().st_size for m in catalog) + temp.stat().st_size
            < 12000000
        )
        temp.replace(OUT / temp.name)
