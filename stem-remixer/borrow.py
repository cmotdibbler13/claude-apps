"""Stem Remixer: borrowing a part from another song.

A borrowed part (the drums of song A, say) becomes one more lane of the song
that is open. The mixer needs every lane to be the same length and sample
rate and lined up from the first frame, so the part is made ready here, once,
rather than while it plays:

  1. its tempo is matched to this song's without changing its pitch,
  2. it is resampled to this song's sample rate if they differ,
  3. it is moved earlier or later by the offset, so its beats land on this
     song's beats, and
  4. it is cut or padded with silence to this song's length.

The result is saved as a WAV in this song's folder, beside its own stems, and
what it was made from is kept in project.json under "borrowed", so it can be
remade with a new tempo or offset, or removed.
"""

import os
import re

import numpy as np

import separator

BORROWED_KEY = "borrowed"
MIN_BPM, MAX_BPM = 60.0, 180.0
# A borrowed part's speed is kept within this (a half-tempo or double-tempo
# reading is folded back in), so the stretch stays clean.
MIN_SPEED, MAX_SPEED = 0.67, 1.5
_ANALYSE_S = 120.0     # seconds of audio looked at for a tempo or a line-up
_HOP = 512             # samples per onset frame
_WINDOW = 1024


# ------------------------------------------------------------------ tempo

def _mono(audio: np.ndarray) -> np.ndarray:
    audio = np.asarray(audio, dtype=np.float32)
    return audio.mean(axis=1) if audio.ndim == 2 else audio


def onset_envelope(audio: np.ndarray, rate: int, seconds: float = _ANALYSE_S) -> tuple:
    """How much new sound starts in each short frame (spectral flux): high on
    drum hits and note starts, low in between. Returns (envelope, frames per
    second). Looks at the first `seconds` only."""
    mono = _mono(audio)[:int(seconds * rate)]
    fps = rate / _HOP
    if len(mono) < _WINDOW * 2:
        return np.zeros(0, dtype=np.float32), fps
    count = 1 + (len(mono) - _WINDOW) // _HOP
    index = np.arange(_WINDOW)[None, :] + _HOP * np.arange(count)[:, None]
    frames = mono[index] * np.hanning(_WINDOW).astype(np.float32)
    spectrum = np.log1p(100.0 * np.abs(np.fft.rfft(frames, axis=1)))
    flux = np.maximum(0.0, np.diff(spectrum, axis=0)).sum(axis=1)
    # Take away the slow swell so only the hits are left.
    width = max(1, int(fps))
    local = np.convolve(flux, np.ones(width) / width, mode="same")
    envelope = np.maximum(0.0, flux - local)
    # Soften each hit over a few frames, so a beat that falls between frames
    # still lines up with itself.
    envelope = np.convolve(envelope, np.array([0.25, 0.5, 1.0, 0.5, 0.25]), mode="same")
    return envelope.astype(np.float32), fps


def estimate_bpm(audio: np.ndarray, rate: int):
    """The tempo in beats per minute, or None if there is no steady beat to
    find (silence, or a free-time piece). Looks for the beat spacing that
    repeats best, with a gentle preference for 80 to 160 BPM, where most
    music is written, so a half-time or double-time reading is less likely."""
    envelope, fps = onset_envelope(audio, rate)
    if len(envelope) < fps * 4 or not envelope.any():
        return None
    centred = envelope - envelope.mean()
    size = 1 << int(np.ceil(np.log2(2 * len(centred))))
    spectrum = np.fft.rfft(centred, size)
    corr = np.fft.irfft(spectrum * np.conj(spectrum), size)[:len(centred)]
    if corr[0] <= 0:
        return None
    corr = corr / corr[0]
    lo = int(np.floor(60.0 * fps / MAX_BPM))
    hi = min(len(corr) - 2, int(np.ceil(60.0 * fps / MIN_BPM)))
    if hi <= lo + 2:
        return None
    lags = np.arange(lo, hi + 1)
    bpms = 60.0 * fps / lags
    # A true beat repeats again after 2, 3 and 4 beats as well; a spacing
    # that only fits once (a triplet, a fill) doesn't. Counting those too
    # settles most two-against-three mix-ups.
    score = corr[lags].copy()
    for multiple, weight in ((2, 0.5), (3, 0.3), (4, 0.25)):
        score += weight * corr[np.minimum(lags * multiple, len(corr) - 1)]
    prior = np.exp(-0.5 * (np.log2(bpms / 115.0) / 0.9) ** 2)
    score *= prior
    best = int(np.argmax(score))
    if corr[lags[best]] < 0.02:
        return None
    lag = float(lags[best])
    if 0 < best < len(lags) - 1:   # between frames: fit a curve through the peak
        a, b, c = corr[lags[best] - 1], corr[lags[best]], corr[lags[best] + 1]
        bend = a - 2 * b + c
        if bend < 0:
            lag += 0.5 * (a - c) / bend
    return round(60.0 * fps / lag, 1)


def speed_for(this_bpm: float, other_bpm: float) -> float:
    """How much faster (above 1) or slower the borrowed part must play so its
    beat matches this song's. A part at about half or double the tempo is
    matched beat-for-every-other-beat instead, which sounds right and keeps
    the stretch small."""
    if not this_bpm or not other_bpm or this_bpm <= 0 or other_bpm <= 0:
        return 1.0
    speed = float(this_bpm) / float(other_bpm)
    candidates = [speed / 4, speed / 2, speed, speed * 2, speed * 4]
    return min(candidates, key=lambda s: abs(np.log(s)))


def clamp_speed(speed: float) -> float:
    return float(np.clip(speed, MIN_SPEED, MAX_SPEED))


# --------------------------------------------------------------- line-up

def best_offset(part: np.ndarray, song: np.ndarray, rate: int, beat_s: float) -> float:
    """Seconds to move `part` later (positive) or earlier (negative) so its
    hits land on the song's hits. Both are already at the same tempo and
    rate. Only shifts within half a beat either way are tried: that is
    enough to put the beats together, and which beat of the bar goes where
    is left to the ear (the 1-beat buttons)."""
    a, fps = onset_envelope(part, rate)
    b, _ = onset_envelope(song, rate)
    n = min(len(a), len(b))
    if n < fps * 2 or not a[:n].any() or not b[:n].any():
        return 0.0
    a, b = a[:n] - a[:n].mean(), b[:n] - b[:n].mean()
    reach = max(1, int(round(0.5 * beat_s * fps))) if beat_s > 0 else int(fps)
    reach = min(reach, n - 1)
    best, best_score = 0, -np.inf
    for shift in range(-reach, reach + 1):
        if shift >= 0:
            score = float(np.dot(a[:n - shift], b[shift:]))
        else:
            score = float(np.dot(a[-shift:], b[:n + shift]))
        if score > best_score:
            best, best_score = shift, score
    return best / fps


# ---------------------------------------------------------- making a part

def stretch(audio: np.ndarray, rate: int, speed: float) -> np.ndarray:
    """`audio` played `speed` times as fast, at the same pitch."""
    audio = np.asarray(audio, dtype=np.float32)
    if abs(speed - 1.0) < 1e-6 or len(audio) == 0:
        return audio
    from mixer import Mixer, Stem
    mixer = Mixer([Stem("part", audio)], rate)
    mixer.tempo = float(speed)
    return mixer.render_plain()


def place(audio: np.ndarray, offset_frames: int, length: int) -> np.ndarray:
    """`audio` moved `offset_frames` later (earlier if negative), then cut or
    padded with silence to exactly `length` frames."""
    audio = np.asarray(audio, dtype=np.float32)
    channels = audio.shape[1] if audio.ndim == 2 else 1
    out = np.zeros((length, channels), dtype=np.float32)
    if offset_frames >= 0:
        take = max(0, min(len(audio), length - offset_frames))
        out[offset_frames:offset_frames + take] = audio[:take].reshape(take, channels)
    else:
        start = -offset_frames
        take = max(0, min(len(audio) - start, length))
        out[:take] = audio[start:start + take].reshape(take, channels)
    return out


def prepare(source: np.ndarray, source_rate: int, rate: int, speed: float) -> np.ndarray:
    """The part at `speed` and at `rate`, not yet moved or cut to length. The
    slow step (a few seconds for a whole song), so the window keeps it while
    only the offset is being changed."""
    from fit import resample
    audio = stretch(source, int(source_rate), clamp_speed(speed))
    return resample(audio, int(source_rate), int(rate))


def build_part(source: np.ndarray, source_rate: int, rate: int, length: int,
               speed: float, offset_s: float) -> np.ndarray:
    """The borrowed part ready to be a lane: at `speed`, at `rate`, moved by
    `offset_s` seconds and `length` frames long."""
    audio = prepare(source, source_rate, rate, speed)
    return place(audio, int(round(offset_s * rate)), int(length))


def own_stems(project) -> list:
    """The song's own stems, leaving out lanes borrowed from other songs."""
    if not project:
        return []
    borrowed = project.get(BORROWED_KEY, {})
    return [s for s in project["stems"] if s not in borrowed]


def describe(info: dict) -> str:
    """One line about a borrowed lane: "from Song A · 83 % speed · +0.12 s"."""
    parts = [f"from {song_title(info.get('from', ''))}"]
    speed = float(info.get("speed", 1.0))
    if abs(speed - 1.0) > 1e-4:
        parts.append(f"{round(speed * 100, 1):g} % speed")
    offset = float(info.get("offset", 0.0))
    parts.append(f"{offset:+.2f} s" if abs(offset) >= 0.005 else "no offset")
    return " · ".join(parts)


# ------------------------------------------------------- the song's folder

def lane_name(stem: str, song: str, taken) -> str:
    """A file-safe, unused lane name: "drums (Song A)", then
    "drums (Song A) 2" and so on."""
    song = re.sub(r'[<>:"/\\|?*\x00-\x1f()\[\]]', "", song).strip(" .") or "other song"
    base = f"{stem} ({song[:40].strip()})"
    name, number = base, 2
    while name in taken:
        name, number = f"{base} {number}", number + 1
    return name


def base_stem(name: str) -> str:
    """The kind of part a lane is: "drums" for "drums (Song A)"."""
    return name.split(" (", 1)[0]


def song_title(folder: str) -> str:
    return os.path.basename(os.path.normpath(folder)).rsplit(" [", 1)[0]


def split_songs(root: str, exclude=None) -> list:
    """(title, folder, stems) of each song split earlier, newest first, not
    counting `exclude` and leaving out lanes that were themselves borrowed."""
    found = []
    try:
        names = os.listdir(root)
    except OSError:
        return []
    skip = os.path.normcase(os.path.abspath(exclude)) if exclude else None
    for name in names:
        folder = os.path.join(root, name)
        if skip and os.path.normcase(os.path.abspath(folder)) == skip:
            continue
        project = separator.read_project(folder)
        if project is None:
            continue
        own = own_stems(project)
        try:
            when = os.path.getmtime(os.path.join(folder, separator.PROJECT_FILE))
        except OSError:
            when = 0
        found.append((when, song_title(folder), folder, own))
    found.sort(key=lambda item: -item[0])
    return [item[1:] for item in found]


def read_stem(folder: str, stem: str) -> tuple:
    """(audio, rate) of one stem WAV."""
    import soundfile as sf
    return sf.read(os.path.join(folder, f"{stem}.wav"), dtype="float32", always_2d=True)


def song_mix(folder: str, stems) -> tuple:
    """(all the given stems added together, rate): the song as a whole, for
    finding its tempo and lining a part up with it."""
    total, rate = None, None
    for stem in stems:
        audio, this_rate = read_stem(folder, stem)
        if total is None:
            total, rate = audio.copy(), this_rate
        else:
            n = min(len(total), len(audio))
            total = total[:n] + audio[:n]
    return total, rate


def add_or_update(folder: str, project: dict, name, info: dict, audio: np.ndarray,
                  rate: int) -> str:
    """Save the borrowed lane `name` (a new one if None) with its audio, and
    record `info` ({"from", "stem", "this_bpm", "other_bpm", "speed",
    "offset"}) in the project. Returns the lane's name."""
    import soundfile as sf
    borrowed = project.setdefault(BORROWED_KEY, {})
    if name is None:
        name = lane_name(info["stem"], song_title(info["from"]), set(project["stems"]))
    target = os.path.join(folder, f"{name}.wav")
    sf.write(target + ".tmp", audio, int(rate), format="WAV", subtype="FLOAT")
    os.replace(target + ".tmp", target)
    borrowed[name] = dict(info)
    if name not in project["stems"]:
        project["stems"].append(name)
    separator.write_project(folder, project)
    return name


def remove(folder: str, project: dict, name: str) -> None:
    """Take a borrowed lane out of the song and delete its WAV. The other
    song is not touched."""
    project.get(BORROWED_KEY, {}).pop(name, None)
    if name in project["stems"]:
        project["stems"].remove(name)
    mix = project.get("mix")
    if isinstance(mix, dict) and isinstance(mix.get("stems"), dict):
        mix["stems"].pop(name, None)
    separator.write_project(folder, project)
    try:
        os.remove(os.path.join(folder, f"{name}.wav"))
    except OSError:
        pass
