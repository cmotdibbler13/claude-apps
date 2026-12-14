"""Borrowing a part from another song: finding tempos, matching and lining
up the part, and keeping it in the song's folder."""

import json
import os
import sys

import numpy as np
import pytest
import soundfile as sf

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)

import borrow
import separator

RATE = 44100


def clicks(bpm, seconds=30.0, rate=RATE, start=0.0, accent=True):
    """A drum-like click track: a short noise burst on every beat, louder on
    the first of each bar."""
    rng = np.random.default_rng(int(bpm * 10))
    out = np.zeros(int(seconds * rate), dtype=np.float32)
    burst = (rng.standard_normal(int(0.03 * rate)) *
             np.exp(-np.linspace(0, 8, int(0.03 * rate)))).astype(np.float32)
    beat, n = 60.0 / bpm, 0
    t = start
    while t < seconds - 0.05:
        at = int(t * rate)
        gain = 0.9 if (accent and n % 4 == 0) else 0.5
        out[at:at + len(burst)] += gain * burst[:len(out) - at]
        t += beat
        n += 1
    return np.stack([out, out], axis=1)


@pytest.mark.parametrize("bpm", [70.0, 84.0, 100.0, 110.0, 123.0, 135.0])
def test_estimate_bpm_finds_the_beat(bpm):
    found = borrow.estimate_bpm(clicks(bpm), RATE)
    assert found is not None
    assert abs(found - bpm) / bpm < 0.02


@pytest.mark.parametrize("bpm", [150.0, 175.0])
def test_fast_tempos_may_read_at_half_speed(bpm):
    # Above about 140 BPM a half-speed reading is as likely as the real one
    # (people disagree there too). Matching folds half and double time, so
    # either is fine; the window lets the user type the tempo.
    found = borrow.estimate_bpm(clicks(bpm), RATE)
    assert min(abs(found - bpm), abs(found * 2 - bpm)) / bpm < 0.02


def test_estimate_bpm_is_none_for_silence_and_short_audio():
    assert borrow.estimate_bpm(np.zeros((RATE * 10, 2), np.float32), RATE) is None
    assert borrow.estimate_bpm(np.zeros((100, 2), np.float32), RATE) is None


def test_speed_for_matches_and_folds_half_and_double_time():
    assert borrow.speed_for(100, 120) == pytest.approx(100 / 120)
    assert borrow.speed_for(100, 200) == pytest.approx(1.0)
    assert borrow.speed_for(120, 60) == pytest.approx(1.0)
    assert borrow.speed_for(90, 170) == pytest.approx(180 / 170)
    assert borrow.speed_for(100, 0) == 1.0
    assert borrow.speed_for(None, 100) == 1.0


def test_clamp_speed():
    assert borrow.clamp_speed(0.1) == borrow.MIN_SPEED
    assert borrow.clamp_speed(3.0) == borrow.MAX_SPEED
    assert borrow.clamp_speed(1.1) == pytest.approx(1.1)


def test_place_moves_and_fits_to_length():
    audio = np.arange(1, 11, dtype=np.float32)[:, None].repeat(2, axis=1)
    later = borrow.place(audio, 3, 8)
    assert later.shape == (8, 2)
    assert list(later[:, 0]) == [0, 0, 0, 1, 2, 3, 4, 5]
    earlier = borrow.place(audio, -4, 8)
    assert list(earlier[:, 0]) == [5, 6, 7, 8, 9, 10, 0, 0]
    assert borrow.place(audio, 20, 8).any() == False
    assert borrow.place(audio, -20, 8).any() == False


def test_stretch_changes_length_not_pitch():
    seconds = 4.0
    t = np.arange(int(RATE * seconds)) / RATE
    tone = (0.4 * np.sin(2 * np.pi * 440 * t)).astype(np.float32)
    audio = np.stack([tone, tone], axis=1)
    slower = borrow.stretch(audio, RATE, 0.8)
    assert len(slower) == pytest.approx(len(audio) / 0.8, rel=0.01)
    middle = slower[RATE:RATE + 16384, 0]
    freqs = np.fft.rfftfreq(len(middle), 1 / RATE)
    peak = freqs[np.argmax(np.abs(np.fft.rfft(middle * np.hanning(len(middle)))))]
    assert abs(peak - 440) < 5
    assert borrow.stretch(audio, RATE, 1.0) is not None
    assert len(borrow.stretch(audio, RATE, 1.0)) == len(audio)


def test_best_offset_lines_up_the_beats():
    song = clicks(100, 20, start=0.30)
    part = clicks(100, 20, start=0.18)   # its hits come 0.12 s early
    offset = borrow.best_offset(part, song, RATE, 60 / 100)
    assert offset == pytest.approx(0.12, abs=0.015)
    assert borrow.best_offset(song, part, RATE, 60 / 100) == pytest.approx(-0.12, abs=0.015)


def test_best_offset_of_silence_is_zero():
    quiet = np.zeros((RATE * 5, 2), np.float32)
    assert borrow.best_offset(quiet, clicks(100, 5), RATE, 0.6) == 0.0


def test_build_part_matches_tempo_rate_and_length():
    source_rate = 48000
    source = clicks(120, 24, rate=source_rate)
    length = RATE * 20
    part = borrow.build_part(source, source_rate, RATE, length,
                             borrow.speed_for(100, 120), 0.0)
    assert part.shape == (length, 2)
    found = borrow.estimate_bpm(part, RATE)
    assert found == pytest.approx(100, rel=0.02)


def test_lane_name_is_safe_and_unique():
    name = borrow.lane_name("drums", 'Song: "A" [x]', set())
    assert name == "drums (Song A x)"
    assert borrow.lane_name("drums", "Song", {"drums (Song)"}) == "drums (Song) 2"
    assert borrow.lane_name("drums", "Song", {"drums (Song)", "drums (Song) 2"}) == "drums (Song) 3"
    assert borrow.base_stem("drums (Song) 2") == "drums"
    assert borrow.base_stem("bass") == "bass"


def make_song(root, title, stems, seconds=6.0, bpm=100):
    folder = os.path.join(root, f"{title} [htdemucs]")
    os.makedirs(folder)
    for stem in stems:
        sf.write(os.path.join(folder, f"{stem}.wav"), clicks(bpm, seconds), RATE, subtype="FLOAT")
    project = {"source": title, "model": "htdemucs", "samplerate": RATE, "stems": list(stems)}
    separator.write_project(folder, project)
    return folder, project


def test_add_update_and_remove_a_borrowed_lane(tmp_path):
    folder, project = make_song(str(tmp_path), "This Song", ["drums", "bass", "other"])
    other, _ = make_song(str(tmp_path), "That Song", ["drums", "bass"])
    project["mix"] = {"stems": {"bass": {"volume": 0.5}}}
    info = {"from": other, "stem": "drums", "this_bpm": 100.0, "other_bpm": 100.0,
            "speed": 1.0, "offset": 0.0}
    audio = np.zeros((RATE * 6, 2), np.float32)
    name = borrow.add_or_update(folder, project, None, info, audio, RATE)
    assert name == "drums (That Song)"
    saved = separator.read_project(folder)
    assert saved["stems"][-1] == name
    assert saved["borrowed"][name]["stem"] == "drums"
    assert os.path.isfile(os.path.join(folder, f"{name}.wav"))
    # Remade with a new offset: same lane, new details.
    info["offset"] = 0.25
    assert borrow.add_or_update(folder, project, name, info, audio, RATE) == name
    saved = separator.read_project(folder)
    assert saved["stems"].count(name) == 1
    assert saved["borrowed"][name]["offset"] == 0.25
    # A second borrow of the same part gets its own name.
    second = borrow.add_or_update(folder, project, None, dict(info), audio, RATE)
    assert second == "drums (That Song) 2"
    # The songs list shows the other song's own stems, not this one.
    listed = borrow.split_songs(str(tmp_path), exclude=folder)
    assert [(t, s) for t, _f, s in listed] == [("That Song", ["drums", "bass"])]
    # This song, listed from elsewhere, doesn't offer its borrowed lanes.
    listed = borrow.split_songs(str(tmp_path), exclude=other)
    assert listed[0][2] == ["drums", "bass", "other"]
    project.setdefault("mix", {}).setdefault("stems", {})[name] = {"volume": 0.7}
    borrow.remove(folder, project, name)
    saved = separator.read_project(folder)
    assert name not in saved["stems"] and name not in saved["borrowed"]
    assert name not in saved["mix"]["stems"]
    assert not os.path.exists(os.path.join(folder, f"{name}.wav"))
    assert os.path.isfile(os.path.join(other, "drums.wav"))


def test_song_mix_adds_the_stems(tmp_path):
    folder, _ = make_song(str(tmp_path), "Song", ["drums", "bass"], seconds=2)
    total, rate = borrow.song_mix(folder, ["drums", "bass"])
    one, _ = borrow.read_stem(folder, "drums")
    assert rate == RATE
    assert np.allclose(total, 2 * one, atol=1e-6)
