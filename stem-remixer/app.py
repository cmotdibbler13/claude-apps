"""Stem Remixer: the window.

Open a song, wait for it to be split into stems, then remix it: one lane per
stem with volume, pan, mute and solo, a shared playhead, and an export of
whatever mix is playing.
"""

import math
import os
import queue
import re
import threading
import time
import tkinter as tk
import tkinter.filedialog as filedialog
import tkinter.messagebox as messagebox
import tkinter.simpledialog as simpledialog

import customtkinter as ctk
import numpy as np

import borrow
import separator
import updater
from mixer import (MAX_EQ, MAX_PITCH, MAX_TEMPO, MAX_VOLUME, MIN_TEMPO, NUMBER_KEYS, Mixer, Player,
                   Stem, waveform_peaks, write_audio)

APP_DIR = os.path.dirname(os.path.abspath(__file__))
STEMS_DIR = os.path.join(APP_DIR, "Stems")

TICK_MS = 40
WAVE_HEIGHT = 64

# --- Six Minutes On… palette (Night theme), as in the other apps here ---
SURFACE_000 = "#03070c"
SURFACE_100 = "#091a2e"
SURFACE_200 = "#0d2440"
SURFACE_300 = "#14304f"
INK = "#eaebed"
INK_MUTED = "#a3adb8"
INK_FAINT = "#7d8690"
BRASS = "#d5a867"
BRASS_HOVER = "#c49046"
ON_BRASS = "#1a1206"
TIDE = "#86bfdb"
RULE = "#24395a"
WARN = "#e0876a"

STEM_COLOURS = {
    "vocals": "#d5a867", "drums": "#86bfdb", "bass": "#d98f8f",
    "guitar": "#9fc48b", "piano": "#b9a4d8", "other": "#a3adb8",
}
WAVE_OFF = "#2b4263"   # waveform of a stem that isn't being heard


def clock(seconds: float) -> str:
    seconds = max(0, int(seconds))
    return f"{seconds // 60}:{seconds % 60:02d}"


def time_left(seconds: float) -> str:
    if seconds < 50:
        return "under a minute left"
    minutes = round(seconds / 60)
    return f"about {minutes} minute{'s' if minutes != 1 else ''} left"


SECTION_TEMPO_RANGE = (90, 110)     # per cent, for a saved section's own tempo
CROSSFADES = [("None", 0.0), ("30 ms", 0.03), ("2.5 s", 2.5)]   # into the next section


def section_text(section: dict, rate: int) -> str:
    """A saved section's name (or its times), then its own tempo and its
    crossfade when they are set: "Intro · 97 % · xf 30 ms"."""
    parts = [section.get("name") or
             f"{clock(section['start'] / rate)} to {clock(section['end'] / rate)}"]
    tempo = float(section.get("tempo", 1.0))
    if abs(tempo - 1.0) > 1e-9:
        parts.append(f"{round(tempo * 100, 1):g} %")
    xfade = float(section.get("xfade", 0.0))
    if xfade > 0:
        parts.append(f"xf {round(xfade * 1000):g} ms" if xfade < 1 else f"xf {round(xfade, 2):g} s")
    return " · ".join(parts)


def parse_chain(text: str, count: int) -> list:
    """Section indices from the Chain box. Up to nine sections, each digit is
    a section ("1223" is 1 2 2 3, as before); with more, whole numbers."""
    if count <= NUMBER_KEYS:
        return [int(digit) - 1 for digit in re.findall(r"[1-9]", text)]
    return [int(number) - 1 for number in re.findall(r"\d+", text) if int(number) > 0]


def meter_fraction(level: float) -> float:
    """How full a meter is for a peak level: empty at -48 dB, full at 0 dB."""
    if level <= 0.004:
        return 0.0
    return max(0.0, min(1.0, 1.0 + 20.0 * math.log10(level) / 48.0))


class StemLane:
    """One row of the mixer: the controls and waveform of a single stem."""

    def __init__(self, app, parent, stem: Stem, scale: float):
        self.app = app
        self.stem = stem
        self.borrowed = app.borrowed_info(stem.name)   # None for the song's own stems
        self.colour = STEM_COLOURS.get(borrow.base_stem(stem.name), INK_MUTED)
        self.peaks = waveform_peaks(stem.data)
        self.scale = scale
        self._shape = None
        self._section = None
        self._edges = []
        self._playhead = None
        self._drawn_on = None

        self.frame = ctk.CTkFrame(parent, fg_color=SURFACE_200, corner_radius=0)
        self.frame.grid_columnconfigure(3, weight=1)
        self.frame.grid_rowconfigure((0, 1), weight=1)
        self.eq_busy = False
        self.eq_panel = None

        tk.Frame(self.frame, bg=self.colour, width=4).grid(
            row=0, column=0, rowspan=2, sticky="ns")

        head = ctk.CTkFrame(self.frame, fg_color="transparent")
        head.grid(row=0, column=1, sticky="sw", padx=(12, 8), pady=(8, 0))
        title = borrow.base_stem(stem.name).capitalize() + (" +" if self.borrowed else "")
        ctk.CTkLabel(head, text=title, text_color=INK, width=70,
                     anchor="w", font=ctk.CTkFont(size=15, weight="bold")).pack(side="left")
        self.mute_btn = self._toggle(head, "M", self._on_mute)
        self.mute_btn.pack(side="left", padx=(4, 4))
        self.solo_btn = self._toggle(head, "S", self._on_solo)
        self.solo_btn.pack(side="left", padx=(0, 4))
        self.eq_btn = self._toggle(head, "EQ", self._on_eq_button)
        self.eq_btn.configure(width=36)
        self.eq_btn.pack(side="left")

        knobs = ctk.CTkFrame(self.frame, fg_color="transparent")
        knobs.grid(row=1, column=1, sticky="nw", padx=(12, 8), pady=(2, 8))
        ctk.CTkLabel(knobs, text="Vol", text_color=INK_FAINT, width=26,
                     anchor="w").grid(row=0, column=0)
        self.volume = ctk.CTkSlider(
            knobs, from_=0, to=MAX_VOLUME, width=120, command=self._on_volume,
            progress_color=self.colour, button_color=INK, button_hover_color=BRASS,
            fg_color=SURFACE_000)
        self.volume.grid(row=0, column=1, padx=(0, 4))
        self.volume_text = ctk.CTkLabel(knobs, text="", text_color=INK_MUTED,
                                        width=44, anchor="e")
        self.volume_text.grid(row=0, column=2)
        ctk.CTkLabel(knobs, text="Pan", text_color=INK_FAINT, width=26,
                     anchor="w").grid(row=1, column=0)
        self.pan = ctk.CTkSlider(
            knobs, from_=-1, to=1, width=120, command=self._on_pan,
            progress_color=SURFACE_000, button_color=INK, button_hover_color=BRASS,
            fg_color=SURFACE_000)
        self.pan.grid(row=1, column=1, padx=(0, 4))
        self.pan_text = ctk.CTkLabel(knobs, text="", text_color=INK_MUTED,
                                     width=44, anchor="e")
        self.pan_text.grid(row=1, column=2)
        if self.borrowed:
            # Where this part came from, and buttons to remake or drop it.
            extra = ctk.CTkFrame(knobs, fg_color="transparent")
            extra.grid(row=2, column=0, columnspan=3, sticky="w", pady=(4, 0))
            ctk.CTkLabel(extra, text=borrow.describe(self.borrowed), text_color=INK_FAINT,
                         font=ctk.CTkFont(size=11), anchor="w", wraplength=190,
                         justify="left").pack(side="top", anchor="w")
            buttons = ctk.CTkFrame(extra, fg_color="transparent")
            buttons.pack(side="top", anchor="w", pady=(2, 0))
            for text, command in (("Adjust…", lambda: app.adjust_borrowed(stem.name)),
                                  ("Remove", lambda: app.remove_borrowed(stem.name))):
                ctk.CTkButton(buttons, text=text, command=command, width=64, height=22,
                              corner_radius=0, fg_color=SURFACE_000, hover_color=SURFACE_300,
                              text_color=INK, font=ctk.CTkFont(size=12)).pack(
                                  side="left", padx=(0, 6))
        # Double-click a slider to put it back.
        self.volume.bind("<Double-Button-1>", lambda _e: self._set(volume=1.0))
        self.pan.bind("<Double-Button-1>", lambda _e: self._set(pan=0.0))

        self.canvas = tk.Canvas(self.frame, height=WAVE_HEIGHT, bg=SURFACE_100,
                                highlightthickness=0, cursor="hand2")
        self.canvas.grid(row=0, column=3, rowspan=2, sticky="nsew", padx=(4, 10), pady=8)
        # Level meter: a thin bar that rises with how loud this part is in the mix.
        self.meter = tk.Canvas(self.frame, width=5, height=WAVE_HEIGHT, bg=SURFACE_000,
                               highlightthickness=0)
        self.meter.grid(row=0, column=2, rowspan=2, sticky="ns", pady=8)
        self._meter_bar = self.meter.create_rectangle(0, 0, 0, 0, outline="", fill=self.colour)
        self._meter_shown = -1.0
        self.canvas.bind("<Configure>", lambda _e: self.draw())
        self.canvas.bind("<Button-1>", self._on_seek)
        self.canvas.bind("<B1-Motion>", self._on_seek)
        # Shift+drag, or a drag with the right button, marks the section to loop.
        for press, drag in (("<Shift-Button-1>", "<Shift-B1-Motion>"),
                            ("<Button-3>", "<B3-Motion>")):
            self.canvas.bind(press, self._on_mark_start)
            self.canvas.bind(drag, self._on_mark_drag)

        self.refresh()

    def _toggle(self, parent, text, command):
        return ctk.CTkButton(parent, text=text, width=30, height=26, corner_radius=0,
                             command=command, font=ctk.CTkFont(size=13, weight="bold"))

    # ---------------------------------------------------------- controls

    def _on_mute(self):
        self.stem.mute = not self.stem.mute
        self.app.refresh_lanes()

    def _on_solo(self):
        self.stem.solo = not self.stem.solo
        self.app.refresh_lanes()

    def _on_volume(self, value):
        self.stem.volume = float(value)
        self._labels()

    def _on_pan(self, value):
        value = float(value)
        self.stem.pan = 0.0 if abs(value) < 0.06 else value  # snap to centre
        self._labels()

    def _set(self, volume=None, pan=None):
        if volume is not None:
            self.stem.volume = volume
        if pan is not None:
            self.stem.pan = pan
        self.refresh()

    def show_level(self, level: float):
        """Draw the meter for a peak level (1.0 = full scale), on a dB scale."""
        shown = meter_fraction(level)
        if abs(shown - self._meter_shown) < 0.01:
            return
        self._meter_shown = shown
        height = self.meter.winfo_height()
        self.meter.coords(self._meter_bar, 0, height * (1 - shown), 5, height)
        self.meter.itemconfigure(self._meter_bar, fill=WARN if level > 1.0 else self.colour)

    # ----------------------------------------------------------------- EQ

    def _on_eq_button(self):
        if self.eq_panel is not None:
            self.eq_panel.destroy()
            self.eq_panel = None
            return
        panel = self.eq_panel = ctk.CTkFrame(self.frame, fg_color=SURFACE_200, corner_radius=0,
                                             border_width=1, border_color=RULE)
        self._eq_sliders, self._eq_texts = [], []
        for band, label in enumerate(("Low", "Mid", "High")):
            ctk.CTkLabel(panel, text=label, text_color=INK_FAINT).pack(side="left", padx=(12, 6))
            slider = ctk.CTkSlider(
                panel, from_=-MAX_EQ, to=MAX_EQ, number_of_steps=int(2 * MAX_EQ), width=100,
                command=lambda value, b=band: self._on_eq(b, value), progress_color=self.colour,
                button_color=INK, button_hover_color=BRASS, fg_color=SURFACE_000)
            slider.set(self.stem.eq[band])
            slider.pack(side="left")
            slider.bind("<ButtonRelease-1>", lambda _e: self.app.apply_eq(self))
            slider.bind("<Double-Button-1>", lambda _e, b=band: self._set_eq(b, 0.0))
            text = ctk.CTkLabel(panel, text="", text_color=INK_MUTED, width=46)
            text.pack(side="left")
            self._eq_sliders.append(slider)
            self._eq_texts.append(text)
        ctk.CTkButton(panel, text="Flat", width=50, height=26, corner_radius=0,
                      fg_color=SURFACE_000, hover_color=SURFACE_300, text_color=INK,
                      command=self._eq_flat).pack(side="left", padx=(6, 12))
        panel.place(in_=self.canvas, x=0, y=0, relheight=1.0)
        panel.lift()
        self._eq_labels()

    def _on_eq(self, band: int, value: float):
        self.stem.eq[band] = float(round(value))
        self._eq_labels()

    def _set_eq(self, band: int, value: float):
        self.stem.eq[band] = value
        self._eq_sliders[band].set(value)
        self._eq_labels()
        self.app.apply_eq(self)

    def _eq_flat(self):
        self.stem.eq = [0.0, 0.0, 0.0]
        for slider in self._eq_sliders:
            slider.set(0.0)
        self._eq_labels()
        self.app.apply_eq(self)

    def _eq_labels(self):
        if self.eq_panel is not None:
            for text, value in zip(self._eq_texts, self.stem.eq):
                text.configure(text=f"{value:+.0f} dB" if value else "0 dB")
        used = any(self.stem.eq)
        self.eq_btn.configure(fg_color=TIDE if used else SURFACE_000,
                              text_color=ON_BRASS if used else INK_MUTED,
                              hover_color=TIDE if used else SURFACE_300)

    def _fraction(self, event) -> float:
        return max(0.0, min(1.0, event.x / max(1, self.canvas.winfo_width())))

    def _on_seek(self, event):
        self.app.seek_fraction(self._fraction(event))

    def _on_mark_start(self, event):
        self.app.mark_from = self._fraction(event)
        return "break"

    def _on_mark_drag(self, event):
        self.app.mark_section(self.app.mark_from, self._fraction(event))
        return "break"

    def _labels(self):
        self.volume_text.configure(text=f"{round(self.stem.volume * 100)}%")
        pan = self.stem.pan
        side = "C" if pan == 0 else (f"L{round(-pan * 100)}" if pan < 0 else f"R{round(pan * 100)}")
        self.pan_text.configure(text=side)

    def refresh(self):
        """Make the controls match the stem (after a toggle, reset or load)."""
        self.volume.set(self.stem.volume)
        self.pan.set(self.stem.pan)
        self._labels()
        on, off = (BRASS, ON_BRASS, BRASS_HOVER), (SURFACE_000, INK_MUTED, SURFACE_300)
        for button, active, fill in ((self.mute_btn, self.stem.mute, (WARN, ON_BRASS, WARN)),
                                     (self.solo_btn, self.stem.solo, on)):
            fg, text, hover = fill if active else off
            button.configure(fg_color=fg, text_color=text, hover_color=hover)
        if self.eq_panel is not None:
            for slider, value in zip(self._eq_sliders, self.stem.eq):
                slider.set(value)
        self._eq_labels()
        self.colour_wave()

    # ---------------------------------------------------------- waveform

    def draw(self):
        width, height = self.canvas.winfo_width(), self.canvas.winfo_height()
        if width < 8 or height < 8 or (width, height) == self._drawn_on:
            return
        self._drawn_on = (width, height)
        self.canvas.delete("all")
        mid = height / 2
        columns = min(width, len(self.peaks))
        step = len(self.peaks) / columns
        tops = [float(self.peaks[int(i * step):max(int(i * step) + 1, int((i + 1) * step))].max())
                for i in range(columns)]
        reach = (mid - 2) / self.scale if self.scale > 0 else 0
        xs = [i * width / columns for i in range(columns)]
        points = []
        for x, top in zip(xs, tops):
            points += [x, mid - max(0.5, top * reach)]
        for x, top in zip(reversed(xs), reversed(tops)):
            points += [x, mid + max(0.5, top * reach)]
        self._section = self.canvas.create_rectangle(0, 0, 0, 0, outline="", state="hidden")
        self._shape = self.canvas.create_polygon(points, outline="", fill=self.colour)
        self._edges = [self.canvas.create_line(0, 0, 0, 0, width=1, state="hidden")
                       for _ in range(2)]
        self._playhead = self.canvas.create_line(0, 0, 0, height, fill=INK, width=1)
        self.colour_wave()
        self.place_section()
        self.place_saved()
        self.app.place_playheads()

    def place_saved(self):
        """A thin bar along the top for each saved section."""
        mixer = self.app.mixer
        if self._shape is None or mixer is None:
            return
        self.canvas.delete("saved")
        width = self.canvas.winfo_width()
        for section in mixer.sections:
            left = section["start"] / max(1, mixer.length - 1) * width
            right = section["end"] / max(1, mixer.length - 1) * width
            self.canvas.create_rectangle(left, 0, max(left + 2, right - 1), 3, outline="",
                                         fill=INK_FAINT, tags="saved")

    def place_section(self):
        """Show the marked section: lit when looping, a faint outline when not."""
        mixer = self.app.mixer
        if self._shape is None or mixer is None:
            return
        region, lit = mixer.region(), True
        if region is None and mixer.loop_start is not None:
            region, lit = (mixer.loop_start, mixer.loop_end), False
        if region is None:
            for item in [self._section] + self._edges:
                self.canvas.itemconfigure(item, state="hidden")
            return
        width, height = self.canvas.winfo_width(), self.canvas.winfo_height()
        left = region[0] / max(1, mixer.length - 1) * width
        right = region[1] / max(1, mixer.length - 1) * width
        self.canvas.coords(self._section, left, 0, right, height)
        self.canvas.itemconfigure(self._section, state="normal",
                                  fill=SURFACE_300 if lit else SURFACE_200)
        for item, x in zip(self._edges, (left, right)):
            self.canvas.coords(item, x, 0, x, height)
            self.canvas.itemconfigure(item, state="normal", fill=BRASS if lit else INK_FAINT)

    def colour_wave(self):
        if self._shape is not None:
            heard = self.app.mixer is not None and self.app.mixer.is_audible(self.stem)
            self.canvas.itemconfigure(self._shape, fill=self.colour if heard else WAVE_OFF)

    def place_playhead(self, fraction: float):
        if self._playhead is not None:
            x = fraction * self.canvas.winfo_width()
            self.canvas.coords(self._playhead, x, 0, x, self.canvas.winfo_height())


class StemRemixerApp(ctk.CTk):
    def __init__(self, store_python: bool = False, export_dir=None):
        super().__init__()
        self._store_python = store_python
        # Where Export mix's Save dialog starts (given by Six Minutes Studio); None keeps the usual folder.
        self._export_dir = export_dir if export_dir and os.path.isdir(export_dir) else None
        ctk.set_appearance_mode("dark")
        self.title(f"Stem Remixer {updater.local_version()}")
        self.geometry("1180x760")
        self.minsize(1120, 640)
        self.configure(fg_color=SURFACE_000)
        icon_path = os.path.join(APP_DIR, "assets", "icon.ico")
        if os.path.exists(icon_path):
            try:
                self.iconbitmap(icon_path)
            except tk.TclError:
                pass  # not Windows; cosmetic only

        self.mixer = None
        self.folder = None          # the open project's folder
        self.project = None         # its project.json (None for loose stems)
        self.song_name = ""
        self.player = Player()
        self.lanes = []
        self._events = queue.Queue()
        self._cancel = threading.Event()
        self._splitting = False
        self._split_started = 0.0
        self._clip_until = 0.0
        self.mark_from = 0.0        # where a section drag began, as a fraction of the song
        self._shown_step = None     # the chain entry the lanes are showing
        self._update = None         # (version, branch) of a newer version, once found
        self._updating = False
        self._after_split = None    # what to do with a finished split instead of opening it
        self.borrow_dialog = None

        self._build()
        self.bind("<space>", self._on_space)
        self.bind("<l>", lambda _e: self._typing() or self._on_loop())
        for number in range(1, NUMBER_KEYS + 1):
            self.bind(str(number), lambda _e, i=number - 1: self._typing() or self._on_section(i))
        # Clicking anywhere else takes the keyboard back from the chain box.
        self.bind_all("<Button-1>", self._on_any_click, add="+")
        self.after(1500, lambda: self._check_for_update(quiet=True))
        self.bind("<bracketleft>", lambda _e: self._typing() or self._mark_at_playhead(start=True))
        self.bind("<bracketright>", lambda _e: self._typing() or self._mark_at_playhead(start=False))
        self.protocol("WM_DELETE_WINDOW", self._on_close)
        self.after(TICK_MS, self._tick)

    # ------------------------------------------------------------- layout

    def _button(self, parent, text, command, primary=False, width=110):
        if primary:
            colours = dict(fg_color=BRASS, hover_color=BRASS_HOVER, text_color=ON_BRASS)
        else:
            colours = dict(fg_color=SURFACE_200, hover_color=SURFACE_300, text_color=INK,
                           border_width=1, border_color=RULE)
        return ctk.CTkButton(parent, text=text, command=command, width=width, height=34,
                             corner_radius=0, text_color_disabled=INK_FAINT, **colours)

    def _build(self):
        self.grid_columnconfigure(0, weight=1)
        self.grid_rowconfigure(3, weight=1)

        top = ctk.CTkFrame(self, fg_color=SURFACE_100, corner_radius=0)
        top.grid(row=0, column=0, sticky="ew")
        top.grid_columnconfigure(6, weight=1)
        self.open_btn = self._button(top, "Open song…", self._on_open, primary=True, width=120)
        self.open_btn.grid(row=0, column=0, padx=(16, 8), pady=12)
        self.model_label = tk.StringVar(value=separator.DEFAULT_MODEL_LABEL)
        self.model_menu = ctk.CTkOptionMenu(
            top, variable=self.model_label, values=list(separator.MODELS), width=290,
            height=34, corner_radius=0, fg_color=SURFACE_200, button_color=SURFACE_300,
            button_hover_color=RULE, text_color=INK, dropdown_fg_color=SURFACE_200,
            dropdown_hover_color=SURFACE_300, dropdown_text_color=INK)
        self.model_menu.grid(row=0, column=1, padx=(0, 8))
        self.folder_btn = self._button(top, "Open stems folder…", self._on_open_folder, width=150)
        self.folder_btn.grid(row=0, column=2, padx=(0, 8))
        self.show_btn = self._button(top, "Show stems", self._on_show_folder, width=100)
        self.show_btn.grid(row=0, column=3, padx=(0, 8))
        self.reset_btn = self._button(top, "Reset mix", self._on_reset, width=90)
        self.reset_btn.grid(row=0, column=4)
        self.borrow_btn = self._button(top, "Add part…", self._on_borrow, width=90)
        self.borrow_btn.grid(row=0, column=5, padx=(8, 0))
        self.song_label = ctk.CTkLabel(top, text="", text_color=INK_MUTED, anchor="e")
        self.song_label.grid(row=0, column=6, sticky="e", padx=(16, 12))
        self.update_btn = self._button(top, "Update", self._on_update, width=80)
        self.update_btn.grid(row=0, column=7, padx=(0, 16))

        status = ctk.CTkFrame(self, fg_color="transparent")
        status.grid(row=1, column=0, sticky="ew", padx=16, pady=(10, 6))
        status.grid_columnconfigure(0, weight=1)
        self.status = ctk.CTkLabel(status, text="", text_color=INK_MUTED, anchor="w",
                                   justify="left")
        self.status.grid(row=0, column=0, sticky="w")
        self.progress = ctk.CTkProgressBar(status, height=6, corner_radius=0,
                                           fg_color=SURFACE_200, progress_color=BRASS)
        self.cancel_btn = self._button(status, "Cancel", self._on_cancel, width=80)

        # Saved sections: shown once a song is open. The section buttons
        # scroll sideways when there are more than fit.
        self.sections_row = ctk.CTkFrame(self, fg_color="transparent")
        ctk.CTkLabel(self.sections_row, text="Sections", text_color=INK_FAINT).pack(
            side="left", padx=(0, 8))
        self.chain_btn = ctk.CTkButton(
            self.sections_row, text="Play chain", command=self._on_chain, width=90, height=26,
            corner_radius=0, fg_color=SURFACE_200, hover_color=SURFACE_300, text_color=INK,
            border_width=1, border_color=RULE)
        self.chain_btn.pack(side="right", padx=(6, 0))
        self.chain_entry = ctk.CTkEntry(
            self.sections_row, width=150, height=26, corner_radius=0, border_width=1,
            border_color=RULE, fg_color=SURFACE_100, text_color=INK,
            placeholder_text="e.g. 1 2 2 3", placeholder_text_color=INK_FAINT)
        self.chain_entry.pack(side="right")
        self.chain_entry.bind("<Return>", lambda _e: self._on_chain(start=True))
        ctk.CTkLabel(self.sections_row, text="Chain", text_color=INK_FAINT).pack(
            side="right", padx=(24, 8))
        self.save_section_btn = ctk.CTkButton(
            self.sections_row, text="+  Save section", command=self._on_save_section,
            width=110, height=26, corner_radius=0, fg_color=SURFACE_200,
            hover_color=SURFACE_300, text_color=INK, border_width=1, border_color=RULE)
        self.save_section_btn.pack(side="right")
        self.chips_frame = ctk.CTkScrollableFrame(
            self.sections_row, orientation="horizontal", height=28, corner_radius=0,
            border_width=0, fg_color=SURFACE_000, scrollbar_fg_color=SURFACE_000,
            scrollbar_button_color=SURFACE_300, scrollbar_button_hover_color=RULE)
        self.chips_frame.pack(side="left", fill="x", expand=True, padx=(0, 8))
        self.chips = []

        self.body = ctk.CTkFrame(self, fg_color=SURFACE_000, corner_radius=0)
        self.body.grid(row=3, column=0, sticky="nsew", padx=16)
        self.body.grid_columnconfigure(0, weight=1)
        self.empty = ctk.CTkLabel(
            self.body, text_color=INK_FAINT, justify="center",
            text="Press  Open song…  and pick a music file.\n\n"
                 "It is split into vocals, drums, bass and the rest, each on its own lane.\n"
                 "Then mute, solo, rebalance and pan the parts, and export your mix.")
        self.body.grid_rowconfigure(0, weight=1)
        self.empty.grid(row=0, column=0)

        bar = ctk.CTkFrame(self, fg_color=SURFACE_100, corner_radius=0)
        bar.grid(row=4, column=0, sticky="ew")
        bar.grid_columnconfigure(12, weight=1)
        self.play_btn = self._button(bar, "▶  Play", self._on_play, primary=True, width=100)
        self.play_btn.grid(row=0, column=0, padx=(16, 8), pady=12)
        self.stop_btn = self._button(bar, "■  Stop", self._on_stop, width=80)
        self.stop_btn.grid(row=0, column=1)
        self.time_label = ctk.CTkLabel(bar, text="0:00 / 0:00", text_color=INK, width=100,
                                       font=ctk.CTkFont(size=15))
        self.time_label.grid(row=0, column=2, padx=(10, 6))
        self.loop_btn = self._button(bar, "Loop", self._on_loop, width=64)
        self.loop_btn.grid(row=0, column=3)

        ctk.CTkLabel(bar, text="Tempo", text_color=INK_FAINT).grid(row=0, column=4, padx=(12, 6))
        self.tempo = self._slider(bar, MIN_TEMPO, MAX_TEMPO, self._on_tempo)
        self.tempo.grid(row=0, column=5)
        self.tempo_text = ctk.CTkLabel(bar, text="100%", text_color=INK_MUTED, width=44)
        self.tempo_text.grid(row=0, column=6)
        ctk.CTkLabel(bar, text="Pitch", text_color=INK_FAINT).grid(row=0, column=7, padx=(12, 6))
        self.pitch = self._slider(bar, -MAX_PITCH, MAX_PITCH, self._on_pitch,
                                  steps=2 * MAX_PITCH, start=0)
        self.pitch.grid(row=0, column=8)
        self.pitch_text = ctk.CTkLabel(bar, text="0", text_color=INK_MUTED, width=30)
        self.pitch_text.grid(row=0, column=9)
        ctk.CTkLabel(bar, text="Master", text_color=INK_FAINT).grid(row=0, column=10, padx=(12, 6))
        master_box = ctk.CTkFrame(bar, fg_color="transparent")
        master_box.grid(row=0, column=11)
        self.master_slider = self._slider(master_box, 0, MAX_VOLUME, self._on_master)
        self.master_slider.pack()
        self.master_meter = tk.Canvas(master_box, height=3, width=10, bg=SURFACE_000,
                                      highlightthickness=0)
        self.master_meter.pack(fill="x", padx=6, pady=(2, 0))
        self._master_bar = self.master_meter.create_rectangle(0, 0, 0, 0, outline="", fill=BRASS)
        self.master_text = ctk.CTkLabel(bar, text="100%", text_color=INK_MUTED, width=110,
                                        anchor="w")
        self.master_text.grid(row=0, column=12, sticky="w", padx=(4, 0))
        self.tempo.bind("<Double-Button-1>", lambda _e: self._set_tempo(1.0))
        self.pitch.bind("<Double-Button-1>", lambda _e: self._set_pitch(0))
        self.master_slider.bind("<Double-Button-1>", lambda _e: self._set_master(1.0))

        self.export_btn = self._button(bar, "Export mix…", self._on_export, primary=True, width=110)
        self.export_btn.grid(row=0, column=13, padx=(0, 16))

        if self._store_python:
            self._set_status(
                "This is running on Python from the Microsoft Store, which puts the Python logo "
                "on the taskbar. To get the app's own icon, close this and run Install.cmd again.",
                WARN)
        else:
            self._set_status("Ready. The first split downloads the model (about 80 MB), once.")
        self._enable()

    def _slider(self, parent, low, high, command, steps=None, start=1.0):
        slider = ctk.CTkSlider(parent, from_=low, to=high, width=110, command=command,
                               number_of_steps=steps, progress_color=BRASS, button_color=INK,
                               button_hover_color=BRASS, fg_color=SURFACE_000)
        slider.set(start)
        return slider

    def _set_status(self, text, colour=INK_MUTED):
        self.status.configure(text=text, text_color=colour)

    def _enable(self):
        """Grey out what can't be used right now."""
        loaded = "normal" if self.mixer is not None and not self._splitting else "disabled"
        idle = "disabled" if self._splitting else "normal"
        for widget in (self.play_btn, self.stop_btn, self.reset_btn, self.export_btn,
                       self.show_btn, self.tempo, self.pitch, self.master_slider, self.loop_btn):
            widget.configure(state=loaded)
        for widget in (self.open_btn, self.folder_btn, self.model_menu):
            widget.configure(state=idle)
        # Borrowing needs the song's project.json to record the part in.
        self.borrow_btn.configure(state=loaded if self.project is not None else "disabled")

    # ----------------------------------------------------- opening a song

    def _on_open(self):
        types = " ".join("*" + ext for ext in separator.AUDIO_TYPES)
        path = filedialog.askopenfilename(
            title="Pick a song", filetypes=[("Music", types), ("All files", "*.*")])
        if not path:
            return
        model = separator.MODELS[self.model_label.get()]
        folder = separator.project_dir(path, model, STEMS_DIR)
        project = separator.read_project(folder)
        if project is not None:
            self._load(folder, project)
            return
        self._start_split(path, folder, model)

    def _on_open_folder(self):
        os.makedirs(STEMS_DIR, exist_ok=True)
        folder = filedialog.askdirectory(title="Pick a folder of stems", initialdir=STEMS_DIR)
        if not folder:
            return
        project = separator.read_project(folder)
        if project is None and not separator.loose_stems(folder):
            messagebox.showinfo("Stem Remixer", "There are no WAV stems in that folder.")
            return
        self._load(folder, project)

    def open_file(self, path, plan_path=None):
        """Open one file as it is, as a single stem (no split). With a fit plan,
        its sections and chain replace the saved ones and the chain is on.
        Used by --open and --plan."""
        if self._splitting:
            return
        name = os.path.basename(path)
        if not os.path.isfile(path):
            self._set_status(f"Couldn't find {name}.", WARN)
            messagebox.showerror("Stem Remixer", f"Couldn't find that file.\n\n({path})")
            return
        self._save_mix()
        self.player.stop()
        self._play_label()
        self._set_status(f"Opening {name}…")
        self.update_idletasks()
        try:
            folder, project = separator.open_single(path, STEMS_DIR, plan_path)
        except Exception as err:   # bad audio, a bad plan, a disk error: say so, don't crash
            self._set_status(f"Couldn't open {name}.", WARN)
            messagebox.showerror("Stem Remixer", f"Couldn't open {name}.\n\n{err}")
            return
        kept, self.project = self.project, None   # saved above; don't save it over the new mix
        self._load(folder, project)
        if self.mixer is None or self.folder != folder:
            self.project = kept   # it didn't open: carry on with the song that was open
            return
        if plan_path and self.mixer.start_chain():
            self._show_loop()
            self.place_playheads()
            order = " ".join(str(i + 1) for i in self.mixer.chain)
            self._set_status(f"Opened {name} with its fit: the chain {order} is on. Press Play to "
                             "hear it. Right-click a section to change its tempo or crossfade, "
                             "then Export mix saves the chain once through.")

    def _start_split(self, path, folder, model, then=None):
        """Split `path` into `folder`. When it is done it is opened, or, given
        `then`, then(folder, project) is called instead (the song that was
        open stays open)."""
        self._save_mix()
        self.player.stop()
        self._after_split = then
        self._splitting = True
        self._split_started = time.monotonic()
        self._cancel.clear()
        self.progress.set(0)
        self.progress.configure(mode="indeterminate")
        self.progress.grid(row=1, column=0, sticky="ew", pady=(6, 0))
        self.progress.start()
        self.cancel_btn.grid(row=0, column=1, rowspan=2, padx=(12, 0))
        self._enable()

        def work():
            try:
                project = separator.split(
                    path, folder, model,
                    lambda text, fraction: self._events.put(("status", text, fraction)),
                    self._cancel)
                self._events.put(("done", folder, project))
            except separator.Cancelled:
                self._events.put(("cancelled",))
            except separator.SplitError as err:
                self._events.put(("failed", str(err)))
            except Exception as err:  # anything Demucs or torch throws
                self._events.put(("failed", f"The split failed.\n\n({type(err).__name__}: {err})"))

        threading.Thread(target=work, daemon=True).start()

    def _on_cancel(self):
        self._cancel.set()
        self._set_status("Cancelling…")

    def _split_finished(self):
        self._splitting = False
        self.progress.stop()
        self.progress.grid_forget()
        self.cancel_btn.grid_forget()
        self._enable()

    def _handle(self, event):
        kind = event[0]
        if kind == "status":
            _, text, fraction = event
            if self._cancel.is_set():
                return
            if fraction is None:
                self._set_status(text)
                return
            if self.progress.cget("mode") != "determinate":
                self.progress.stop()
                self.progress.configure(mode="determinate")
                self._split_started = time.monotonic()
            self.progress.set(fraction)
            elapsed = time.monotonic() - self._split_started
            left = f", {time_left(elapsed * (1 - fraction) / fraction)}" if fraction > 0.05 else ""
            self._set_status(f"Splitting the song: {round(fraction * 100)}%{left}")
        elif kind == "eq":
            lane, error = event[1], event[2]
            lane.eq_busy = False
            if error:
                self._set_status(f"Couldn't apply the EQ: {error}", WARN)
            elif lane.stem.eq != lane.stem.eq_applied:
                self.apply_eq(lane)   # it was moved again meanwhile
            elif lane in self.lanes:
                self._set_status(f"EQ applied to {lane.stem.name}.")
        elif kind == "update-found":
            found, quiet = event[1], event[2]
            self._update = found
            if found:
                self.update_btn.configure(text=f"Update to {found[0]}", width=120, fg_color=BRASS,
                                          hover_color=BRASS_HOVER, text_color=ON_BRASS)
                if not quiet:
                    self._on_update()
            elif not quiet:
                self._set_status(f"You have the newest version ({updater.local_version()}).")
        elif kind == "update-failed":
            self._updating = False
            self.update_btn.configure(state="normal", text="Update")
            if not event[2]:
                self._set_status("The update didn't happen.", WARN)
                messagebox.showerror("Stem Remixer", event[1])
        elif kind == "updated":
            messagebox.showinfo("Stem Remixer", f"Updated to version {event[1]}. "
                                "The app will now restart.")
            try:
                updater.restart()
            except OSError as err:
                messagebox.showerror("Stem Remixer", f"Updated, but the app couldn't restart "
                                     f"itself. Start it again from its shortcut.\n\n({err})")
            self._on_close()
        elif kind == "done":
            self._split_finished()
            then, self._after_split = self._after_split, None
            if then is not None:
                then(event[1], event[2])
            else:
                self._load(event[1], event[2])
        elif kind == "cancelled":
            self._after_split = None
            self._split_finished()
            self._set_status("Split cancelled.")
        elif kind in ("borrow-ready", "borrow-failed", "borrow-bpm"):
            dialog = self.borrow_dialog
            if dialog is not None and dialog.alive() and event[1] is dialog:
                dialog.handle(kind, *event[2:])
        elif kind == "failed":
            self._after_split = None
            self._split_finished()
            self._set_status("The split didn't finish.", WARN)
            messagebox.showerror("Stem Remixer", event[1])

    def _load(self, folder, project):
        """Open a finished split (project) or a loose folder of WAVs (None)."""
        self._save_mix()
        self.player.stop()
        names = project["stems"] if project else separator.loose_stems(folder)
        try:
            audio, rate = separator.load_stems(folder, names)
        except Exception as err:
            messagebox.showerror("Stem Remixer", f"Couldn't open those stems.\n\n({err})")
            return
        dialog = self.borrow_dialog
        if dialog is not None and dialog.alive() and dialog.folder != folder:
            dialog.destroy()   # it was adding a part to the song that is closing
        self.mixer = Mixer([Stem(name, audio[name]) for name in names], rate)
        if project:
            self.mixer.apply_settings(project.get("mix", {}))
        self.folder, self.project = folder, project
        self.song_name = os.path.basename(folder).rsplit(" [", 1)[0]
        self.player.load(self.mixer)

        for row, lane in enumerate(self.lanes):
            lane.frame.destroy()
            self.body.grid_rowconfigure(row, weight=0)
        self.empty.grid_forget()
        loudest = max((float(waveform_peaks(s.data).max(initial=0.0)) for s in self.mixer.stems),
                      default=1.0) or 1.0
        self.lanes = [StemLane(self, self.body, stem, loudest) for stem in self.mixer.stems]
        for row, lane in enumerate(self.lanes):
            self.body.grid_rowconfigure(row, weight=1)
            lane.frame.grid(row=row, column=0, sticky="nsew", pady=(0, 8))

        self.song_label.configure(text=self.song_name)
        self.tempo.set(self.mixer.tempo)
        self.pitch.set(self.mixer.pitch)
        self.master_slider.set(self.mixer.master)
        self._labels()
        self._enable()
        self._set_status("Space plays and pauses. Click a waveform to jump. "
                         "M mutes a part, S plays it alone, EQ shapes its tone. "
                         "Shift+drag marks a section to loop.")
        self.sections_row.grid(row=2, column=0, sticky="ew", padx=16, pady=(0, 8))
        self._refresh_sections()
        self._show_chain_text()
        if self.mixer.loop_start is not None or self.mixer.chaining:
            self._show_loop()
        else:
            self._show_loop_button_off()
        for lane in self.lanes:
            self.apply_eq(lane)

    # ----------------------------------------------------------- transport

    def _typing(self) -> bool:
        """True while the keyboard is in the chain box, so its keys aren't shortcuts."""
        try:
            return isinstance(self.focus_get(), tk.Entry)
        except KeyError:
            return False

    def _on_any_click(self, event):
        if self._typing() and not isinstance(event.widget, tk.Entry):
            self.focus_set()

    def _on_space(self, _event):
        if self._typing():
            return None
        if self.mixer is not None and not self._splitting:
            self._on_play()
        return "break"

    def _on_play(self):
        if self.mixer is None:
            return
        if self.player.playing:
            self.player.stop()
        else:
            try:
                self.player.play()
                if self.player.mono:
                    self._set_status(
                        f"Playing in mono through {self.player.device_name or 'this output'}"
                        ", so panning won't be heard. Exports are still stereo.")
            except Exception as err:
                self._set_status("Couldn't start the sound output.", WARN)
                messagebox.showerror("Stem Remixer", str(err))
        self._play_label()

    def _on_stop(self):
        self.player.stop()
        if self.mixer is not None:
            self.mixer.seek(0)
        self._play_label()
        self.place_playheads()

    def _play_label(self):
        self.play_btn.configure(text="❚❚  Pause" if self.player.playing else "▶  Play")

    def seek_fraction(self, fraction: float):
        if self.mixer is not None:
            self.mixer.seek(max(0.0, min(1.0, fraction)) * self.mixer.length)
            self.place_playheads()

    def place_playheads(self):
        if self.mixer is None:
            return
        fraction = self.mixer.position / max(1, self.mixer.length - 1)
        for lane in self.lanes:
            lane.place_playhead(fraction)
        self.time_label.configure(
            text=f"{clock(self.mixer.position / self.mixer.samplerate)} / "
                 f"{clock(self.mixer.duration)}")

    # ---------------------------------------------------------------- loop

    def mark_section(self, one: float, other: float):
        """Mark the section between two fractions of the song and loop it."""
        if self.mixer is None or self._splitting:
            return
        if self.mixer.set_loop(one * self.mixer.length, other * self.mixer.length):
            self.mixer.loop_on = True
            self.mixer.chain_on = False
            self._show_loop()

    def _mark_at_playhead(self, start: bool):
        """[ and ] move the start or end of the section to the playhead."""
        mixer = self.mixer
        if mixer is None or self._splitting:
            return
        here = mixer.position
        if mixer.loop_start is None:
            ok = mixer.set_loop(here, mixer.length) if start else mixer.set_loop(0, here)
        elif start:
            ok = here < mixer.loop_end and mixer.set_loop(here, mixer.loop_end)
        else:
            ok = here > mixer.loop_start and mixer.set_loop(mixer.loop_start, here)
        if ok:
            mixer.loop_on = True
            self._show_loop()

    # ------------------------------------------------------ saved sections

    def _section_label(self, index: int) -> str:
        text = section_text(self.mixer.sections[index], self.mixer.samplerate)
        return f"  {index + 1}   {text}  "

    def _refresh_sections(self):
        """Rebuild the row of saved-section buttons."""
        for chip in self.chips:
            chip.destroy()
        self.chips = []
        if self.mixer is None:
            return
        for index in range(len(self.mixer.sections)):
            chip = ctk.CTkButton(
                self.chips_frame, text=self._section_label(index), height=26, width=40,
                corner_radius=0, border_width=1, border_color=RULE,
                command=lambda i=index: self._on_section(i))
            chip.bind("<Button-3>", lambda event, i=index: self._section_menu(event, i))
            chip.bind("<Double-Button-1>", lambda _e, i=index: self._rename_section(i))
            chip.pack(side="left", padx=(0, 6))
            self.chips.append(chip)
        self._colour_chips()
        for lane in self.lanes:
            lane.place_saved()

    def _colour_chips(self):
        active = None
        if self.mixer is not None:
            if self.mixer.chaining:
                active = self.mixer.chain[self.mixer.chain_step % len(self.mixer.chain)]
            else:
                active = self.mixer.active_section()
        for index, chip in enumerate(self.chips):
            on = index == active
            chip.configure(fg_color=BRASS if on else SURFACE_200,
                           text_color=ON_BRASS if on else INK,
                           hover_color=BRASS_HOVER if on else SURFACE_300)

    def _on_save_section(self):
        mixer = self.mixer
        if mixer is None or self._splitting:
            return
        if mixer.loop_start is None:
            self._set_status("Mark a section first: hold Shift and drag across a waveform "
                             "(or drag with the right mouse button). Then save it.")
            return
        index = mixer.save_section()
        self._refresh_sections()
        self._save_mix()
        back = (f"Press {index + 1} or click it to come back to it"
                if index < NUMBER_KEYS else "Click it to come back to it")
        self._set_status(f"Saved as section {index + 1}. {back}; double-click it to name it, "
                         "right-click for its tempo, crossfade or to delete it.")

    def _on_chain(self, start=None):
        """Play chain button (toggles), or Enter in the chain box (starts)."""
        mixer = self.mixer
        if mixer is None or self._splitting:
            return
        self.focus_set()
        if start is None and mixer.chaining:
            mixer.chain_on = False
            self._show_loop()
            self._set_status("Chain off.")
            return
        steps = parse_chain(self.chain_entry.get(), len(mixer.sections))
        chain = mixer.set_chain(steps)
        self._show_chain_text()
        if not chain:
            self._set_status(
                "Type the order to play saved sections in, by number, for example 1 2 2 3. "
                "Then press Play chain." if mixer.sections else
                "A chain plays saved sections one after another. Save some sections first.")
            self._show_loop()
            return
        mixer.start_chain()
        self._save_mix()
        self._show_loop()
        self.place_playheads()

    def _show_chain_text(self):
        self.chain_entry.delete(0, "end")
        if self.mixer is not None and self.mixer.chain:
            self.chain_entry.insert(0, " ".join(str(i + 1) for i in self.mixer.chain))

    def _on_section(self, index: int):
        if self.mixer is None or self._splitting:
            return
        self.mixer.chain_on = False
        if self.mixer.select_section(index):
            self._show_loop()
            self.place_playheads()

    def _section_menu(self, event, index: int):
        if self.mixer is None or index >= len(self.mixer.sections):
            return
        section = self.mixer.sections[index]
        menu = tk.Menu(self, tearoff=0)
        menu.add_command(label="Rename…", command=lambda: self._rename_section(index))
        menu.add_command(label="Tempo…", command=lambda: self._section_tempo(index))
        fades = tk.Menu(menu, tearoff=0)
        self._fade_choice = tk.DoubleVar(value=section.get("xfade", 0.0))
        for label, seconds in CROSSFADES:
            fades.add_radiobutton(label=label, value=seconds, variable=self._fade_choice,
                                  command=lambda s=seconds: self._section_xfade(index, s))
        menu.add_cascade(label="Crossfade…", menu=fades)
        menu.add_separator()
        menu.add_command(label="Delete", command=lambda: self._delete_section(index))
        try:
            menu.tk_popup(event.x_root, event.y_root)
        finally:
            menu.grab_release()

    def _rename_section(self, index: int):
        if self.mixer is None or index >= len(self.mixer.sections):
            return
        section = self.mixer.sections[index]
        name = simpledialog.askstring("Stem Remixer", f"Name for section {index + 1}:",
                                      initialvalue=section["name"], parent=self)
        if name is not None:
            section["name"] = name.strip()[:24]
            self._refresh_sections()
            self._save_mix()

    def _section_tempo(self, index: int):
        """Ask for a section's own tempo, as a percentage."""
        if self.mixer is None or index >= len(self.mixer.sections):
            return
        low, high = SECTION_TEMPO_RANGE
        now = round(self.mixer.sections[index].get("tempo", 1.0) * 100, 1)
        value = simpledialog.askfloat(
            "Stem Remixer", f"Tempo for section {index + 1}, in per cent ({low} to {high}).\n"
            "100 plays it as it is. It is on top of the Tempo slider.",
            initialvalue=f"{now:g}", minvalue=low, maxvalue=high, parent=self)
        if value is None:
            return
        self.mixer.set_section(index, tempo=value / 100)
        self._section_changed(index)

    def _section_xfade(self, index: int, seconds: float):
        if self.mixer is None or index >= len(self.mixer.sections):
            return
        self.mixer.set_section(index, xfade=seconds)
        self._section_changed(index)

    def _section_changed(self, index: int):
        self._refresh_sections()
        self._save_mix()
        section = self.mixer.sections[index]
        fade = next((label for label, s in CROSSFADES if abs(s - section["xfade"]) < 1e-9),
                    f"{section['xfade']:g} s")
        fade = "no crossfade" if section["xfade"] <= 0 else f"a {fade} crossfade"
        self._set_status(
            f"Section {index + 1} plays at {round(section['tempo'] * 100, 1):g} %, with {fade} "
            "into the next section in a chain.")

    def _delete_section(self, index: int):
        if self.mixer is None:
            return
        self.mixer.delete_section(index)
        self._show_chain_text()
        self._show_loop()
        self._refresh_sections()
        self._save_mix()

    def _show_loop_button_off(self):
        self.loop_btn.configure(fg_color=SURFACE_200, text_color=INK, hover_color=SURFACE_300)

    def _on_loop(self):
        mixer = self.mixer
        if mixer is None or self._splitting:
            return
        if mixer.loop_start is None:
            self._set_status("To loop a section, hold Shift and drag across a waveform "
                             "(or drag with the right mouse button). Or press [ and ] "
                             "while it plays to mark the start and end.")
            return
        if mixer.chaining:
            mixer.chain_on = False   # the Loop button takes over from the chain
            mixer.loop_on = True
        else:
            mixer.loop_on = not mixer.loop_on
        self._show_loop()

    def _show_loop(self):
        mixer = self.mixer
        chaining = mixer is not None and mixer.chaining
        on = mixer is not None and mixer.loop_on and not chaining
        self._shown_step = mixer.chain_step if chaining else None
        self.chain_btn.configure(
            text="Stop chain" if chaining else "Play chain",
            fg_color=BRASS if chaining else SURFACE_200,
            text_color=ON_BRASS if chaining else INK,
            hover_color=BRASS_HOVER if chaining else SURFACE_300)
        self.loop_btn.configure(
            fg_color=BRASS if on else SURFACE_200, text_color=ON_BRASS if on else INK,
            hover_color=BRASS_HOVER if on else SURFACE_300)
        for lane in self.lanes:
            lane.place_section()
        self._colour_chips()
        if chaining:
            order = "  ".join(str(i + 1) for i in mixer.chain)
            self._set_status(f"Playing the chain {order}, round and round. "
                             "Export mix can save it once through.")
        elif mixer is not None and mixer.loop_start is not None:
            start, end = mixer.loop_start / mixer.samplerate, mixer.loop_end / mixer.samplerate
            self._set_status(
                f"{'Looping' if on else 'Loop is off. Marked:'} {clock(start)} to {clock(end)} "
                f"({end - start:.1f} seconds). L turns the loop on and off; "
                "[ and ] move its start and end to the playhead.")

    # ------------------------------------------------------------------ EQ

    def apply_eq(self, lane):
        """Work a lane's EQ into its audio, off the UI thread (it takes a
        second or two for a whole song)."""
        stem = lane.stem
        if lane.eq_busy or stem.eq == stem.eq_applied:
            return
        lane.eq_busy = True
        if any(stem.eq):
            self._set_status(f"Applying EQ to {stem.name}…")

        def work():
            try:
                while stem.eq != stem.eq_applied:
                    stem.apply_eq()
                self._events.put(("eq", lane, None))
            except Exception as err:  # most likely out of memory
                self._events.put(("eq", lane, str(err)))

        threading.Thread(target=work, daemon=True).start()

    # -------------------------------------------------------------- update

    def _check_for_update(self, quiet: bool):
        """Ask GitHub whether there is a newer version, off the UI thread."""
        def work():
            try:
                self._events.put(("update-found", updater.check(), quiet))
            except Exception as err:
                self._events.put(("update-failed", str(err), quiet))
        threading.Thread(target=work, daemon=True).start()

    def _on_update(self):
        if self._updating or self._splitting:
            return
        if self._update is None:
            self._set_status("Looking for a newer version…")
            self._check_for_update(quiet=False)
            return
        version, branch = self._update
        if not messagebox.askyesno(
                "Stem Remixer", f"Update from version {updater.local_version()} to {version}?\n\n"
                "The app downloads the new version and restarts. Your stems and mixes are kept."):
            return
        self._updating = True
        self._save_mix()
        self.player.stop()
        self._play_label()
        self.update_btn.configure(state="disabled", text="Updating…")
        self._set_status("Downloading the update…")

        def work():
            try:
                if updater.apply(branch):
                    self._events.put(("status", "Fetching new parts the update needs…", None))
                    updater.install_requirements()
                self._events.put(("updated", version))
            except Exception as err:
                self._events.put(("update-failed", str(err), False))
        threading.Thread(target=work, daemon=True).start()

    def _on_tempo(self, value):
        value = float(value)
        self._set_tempo(1.0 if abs(value - 1.0) < 0.025 else round(value, 2), move=False)

    def _set_tempo(self, value, move=True):
        if self.mixer is not None:
            self.mixer.tempo = value
            if move:
                self.tempo.set(value)
            self._labels()

    def _on_pitch(self, value):
        self._set_pitch(int(round(float(value))), move=False)

    def _set_pitch(self, value, move=True):
        if self.mixer is not None:
            self.mixer.pitch = value
            if move:
                self.pitch.set(value)
            self._labels()

    def _on_master(self, value):
        self._set_master(float(value), move=False)

    def _set_master(self, value, move=True):
        if self.mixer is not None:
            self.mixer.master = value
            if move:
                self.master_slider.set(value)
            self._labels()

    def _labels(self):
        if self.mixer is None:
            return
        self.tempo_text.configure(text=f"{round(self.mixer.tempo * 100)}%")
        self.pitch_text.configure(text=f"{self.mixer.pitch:+d}" if self.mixer.pitch else "0")
        clipping = time.monotonic() < self._clip_until
        self.master_text.configure(
            text=f"{round(self.mixer.master * 100)}%" + ("  too loud" if clipping else ""),
            text_color=WARN if clipping else INK_MUTED)

    def refresh_lanes(self):
        for lane in self.lanes:
            lane.refresh()

    def _on_reset(self):
        if self.mixer is None:
            return
        self.mixer.reset()
        self.tempo.set(1.0)
        self.pitch.set(0)
        self.master_slider.set(1.0)
        self._labels()
        self.refresh_lanes()
        self._show_loop()
        self._set_status("Mix reset.")

    # ------------------------------------------------ parts from other songs

    def borrowed_info(self, name):
        """What a borrowed lane was made from, or None for the song's own stems."""
        if not self.project:
            return None
        return self.project.get(borrow.BORROWED_KEY, {}).get(name)

    def _on_borrow(self):
        if self.mixer is None or self.project is None or self._splitting:
            return
        self.open_borrow_dialog()

    def open_borrow_dialog(self, edit=None, prefer=None):
        if self.borrow_dialog is not None and self.borrow_dialog.alive():
            self.borrow_dialog.destroy()
        self.borrow_dialog = BorrowDialog(self, edit=edit, prefer=prefer)

    def adjust_borrowed(self, name):
        info = self.borrowed_info(name)
        if info is None:
            return
        if separator.read_project(info.get("from", "")) is None:
            messagebox.showinfo(
                "Stem Remixer", f"The song this part came from ({borrow.song_title(info.get('from', ''))}) "
                "isn't in the Stems folder any more, so it can't be remade. You can still mix it, "
                "or remove it.")
            return
        self.open_borrow_dialog(edit=name)

    def remove_borrowed(self, name):
        info = self.borrowed_info(name)
        if info is None or self.project is None:
            return
        part = borrow.base_stem(name)
        if not messagebox.askyesno(
                "Stem Remixer", f"Remove the {part} borrowed {borrow.describe(info).split(' · ')[0]}?\n\n"
                "Its lane goes, and its WAV in this song's folder is deleted. "
                "The other song isn't touched, so you can add it again."):
            return
        self._save_mix()
        position = self.mixer.position if self.mixer else 0.0
        try:
            borrow.remove(self.folder, self.project, name)
        except OSError as err:
            messagebox.showerror("Stem Remixer", f"Couldn't remove it.\n\n({err})")
            return
        self._reload(position)
        self._set_status(f"Removed the borrowed {part}.")

    def save_borrowed(self, name, info, audio):
        """Keep a finished borrowed part as a lane of this song (a new lane if
        `name` is None), then reopen the song with it. Returns the lane name."""
        self._save_mix()
        position = self.mixer.position if self.mixer else 0.0
        name = borrow.add_or_update(self.folder, self.project, name, info, audio,
                                    self.mixer.samplerate)
        self._reload(position)
        return name

    def _reload(self, position):
        """Open the same song again (after its lanes changed), at the same place."""
        project, self.project = self.project, None   # already saved; don't save over it
        self._load(self.folder, project)
        if self.project is None:
            self.project = project   # it couldn't be read: keep what we had
        if self.mixer is not None:
            self.mixer.seek(position)
            self.place_playheads()

    # -------------------------------------------------------------- files

    def _on_show_folder(self):
        if self.folder and os.path.isdir(self.folder):
            try:
                os.startfile(self.folder)  # Windows
            except AttributeError:
                self._set_status(self.folder)

    def _on_export(self):
        if self.mixer is None:
            return
        section = chain = None
        if self.mixer.chaining:
            order = ", ".join(str(i + 1) for i in self.mixer.chain)
            answer = messagebox.askyesnocancel(
                "Stem Remixer", f"Export the chain (sections {order}, once through)?\n\n"
                "No saves the whole song instead.")
            if answer is None:
                return
            chain = answer
        elif self.mixer.loop_start is not None:
            answer = messagebox.askyesnocancel(
                "Stem Remixer", "Export just the marked section?\n\n"
                "Yes saves the section once through. No saves the whole song.")
            if answer is None:
                return
            if answer:
                section = (self.mixer.loop_start, self.mixer.loop_end)
        path = filedialog.asksaveasfilename(
            title="Export mix", defaultextension=".wav",
            **({"initialdir": self._export_dir} if self._export_dir else {}),
            initialfile=f"{self.song_name} ({'chain' if chain else 'loop' if section else 'remix'})",
            filetypes=[("WAV, full quality", "*.wav"), ("MP3, 320 kbps", "*.mp3")])
        if not path:
            return
        self._set_status("Exporting…")
        self.update_idletasks()
        try:
            if chain:
                audio, factor = self.mixer.render_chain()
            else:
                audio, factor = self.mixer.render_all(section)
            write_audio(path, audio, self.mixer.samplerate)
        except Exception as err:
            self._set_status("The export failed.", WARN)
            messagebox.showerror("Stem Remixer", f"Couldn't save the mix.\n\n({err})")
            return
        note = ("" if factor == 1.0 else
                f" It was turned down to {round(factor * 100)}% so it doesn't distort.")
        self._set_status(f"Saved {os.path.basename(path)}.{note}")
        self._save_mix()

    def _save_mix(self):
        """Remember the mix with the project, so reopening the song restores it."""
        if self.mixer is None or self.project is None or not self.folder:
            return
        self.project["mix"] = self.mixer.settings()
        try:
            separator.write_project(self.folder, self.project)
        except OSError:
            pass  # not worth interrupting anyone over

    def _on_close(self):
        self._cancel.set()
        self.player.stop()
        self._save_mix()
        self.destroy()

    # --------------------------------------------------------------- tick

    def _tick(self):
        try:
            while True:
                self._handle(self._events.get_nowait())
        except queue.Empty:
            pass
        if self.mixer is not None:
            if self.mixer.clipped:
                self.mixer.clipped = False
                self._clip_until = time.monotonic() + 1.5
            if self.mixer.ended and self.player.playing:
                self.player.stop()
                self._play_label()
            if self.player.playing or self._clip_until:
                self._labels()
                if time.monotonic() >= self._clip_until:
                    self._clip_until = 0.0
            if self.player.playing:
                self.place_playheads()
                if self.mixer.chaining and self.mixer.chain_step != self._shown_step:
                    self._shown_step = self.mixer.chain_step
                    for lane in self.lanes:
                        lane.place_section()
                    self._colour_chips()
            self._meters()
        self.after(TICK_MS, self._tick)

    def _meters(self):
        """Show each part's level and the mix's, then let them fall back."""
        mixer = self.mixer
        for index, lane in enumerate(self.lanes):
            lane.show_level(float(mixer.levels[index]))
            mixer.levels[index] *= 0.8
        level = mixer.master_level
        mixer.master_level = level * 0.8
        width = self.master_meter.winfo_width()
        self.master_meter.coords(self._master_bar, 0, 0, width * meter_fraction(level), 3)
        self.master_meter.itemconfigure(self._master_bar, fill=WARN if level > 1.0 else BRASS)


def parse_number(text):
    """A number typed in a box (a comma works as the decimal point), or None."""
    try:
        return float(str(text).strip().replace(",", "."))
    except ValueError:
        return None


class BorrowDialog(ctk.CTkToplevel):
    """Borrow a part (drums, say) from another split song as a new lane of
    the song that is open, with its tempo matched and its beats lined up.
    It stays open after Add, so the offset can be nudged and the part
    updated by ear."""

    def __init__(self, app, edit=None, prefer=None):
        super().__init__(app)
        self.app = app
        self.edit = edit                 # the lane being adjusted (None: a new one)
        self.folder = app.folder         # the song the part goes into
        self.busy = False
        self.prepared = None             # (key, audio at speed and rate) kept between updates
        self._auto_bpm = {}              # "this"/"other": the estimate shown in that box
        info = app.borrowed_info(edit) if edit else None
        self.title("Adjust borrowed part" if edit else "Add a part from another song")
        self.configure(fg_color=SURFACE_100)
        self.resizable(False, False)
        self.transient(app)
        self.protocol("WM_DELETE_WINDOW", self.destroy)

        self.songs = borrow.split_songs(STEMS_DIR, exclude=self.folder)
        if info:
            source = os.path.normcase(os.path.abspath(info["from"]))
            self.songs = [s for s in self.songs
                          if os.path.normcase(os.path.abspath(s[1])) == source] or self.songs
        labels = [os.path.basename(folder) for _title, folder, _stems in self.songs]

        body = ctk.CTkFrame(self, fg_color="transparent")
        body.pack(fill="both", expand=True, padx=20, pady=16)
        menu = dict(height=30, corner_radius=0, fg_color=SURFACE_200, button_color=SURFACE_300,
                    button_hover_color=RULE, text_color=INK, dropdown_fg_color=SURFACE_200,
                    dropdown_hover_color=SURFACE_300, dropdown_text_color=INK)
        entry = dict(height=30, corner_radius=0, border_width=1, border_color=RULE,
                     fg_color=SURFACE_000, text_color=INK)

        def label(row, text):
            ctk.CTkLabel(body, text=text, text_color=INK_FAINT, anchor="w").grid(
                row=row, column=0, sticky="w", padx=(0, 12), pady=6)

        label(0, "From song")
        self.song_var = tk.StringVar(value=labels[0] if labels else "")
        self.song_menu = ctk.CTkOptionMenu(body, variable=self.song_var, width=340,
                                           values=labels or [" "], command=self._on_song, **menu)
        self.song_menu.grid(row=0, column=1, columnspan=4, sticky="w")
        self.split_btn = app._button(body, "Split another song…", self._on_split_new, width=150)
        self.split_btn.grid(row=0, column=5, padx=(8, 0))

        label(1, "Part")
        self.part_var = tk.StringVar()
        self.part_menu = ctk.CTkOptionMenu(body, variable=self.part_var, width=160,
                                           values=[" "], command=lambda _v: self._forget(), **menu)
        self.part_menu.grid(row=1, column=1, columnspan=2, sticky="w")

        label(2, "Tempo (BPM)")
        tempo = ctk.CTkFrame(body, fg_color="transparent")
        tempo.grid(row=2, column=1, columnspan=5, sticky="w")
        ctk.CTkLabel(tempo, text="this song", text_color=INK_MUTED).pack(side="left", padx=(0, 6))
        self.this_bpm = ctk.CTkEntry(tempo, width=70, **entry)
        self.this_bpm.pack(side="left")
        ctk.CTkLabel(tempo, text="that song", text_color=INK_MUTED).pack(side="left", padx=(16, 6))
        self.other_bpm = ctk.CTkEntry(tempo, width=70, **entry)
        self.other_bpm.pack(side="left")
        self.speed_text = ctk.CTkLabel(tempo, text="", text_color=INK_MUTED)
        self.speed_text.pack(side="left", padx=(16, 0))
        for box in (self.this_bpm, self.other_bpm):
            box.bind("<KeyRelease>", lambda _e: self._show_speed())

        label(3, "Line up")
        line = ctk.CTkFrame(body, fg_color="transparent")
        line.grid(row=3, column=1, columnspan=5, sticky="w")
        self.auto_var = tk.BooleanVar(value=info is None)
        ctk.CTkCheckBox(line, text="Line the beats up for me", variable=self.auto_var,
                        text_color=INK, fg_color=BRASS, hover_color=BRASS_HOVER,
                        border_color=RULE, corner_radius=0).pack(side="left", padx=(0, 16))
        ctk.CTkLabel(line, text="offset (s)", text_color=INK_MUTED).pack(side="left", padx=(0, 6))
        self.offset = ctk.CTkEntry(line, width=70, **entry)
        self.offset.pack(side="left")
        self.offset.bind("<KeyRelease>", lambda _e: self.auto_var.set(False))
        for text, beats, seconds in (("−1 beat", -1, 0.0), ("−10 ms", 0, -0.01),
                                     ("+10 ms", 0, 0.01), ("+1 beat", 1, 0.0)):
            ctk.CTkButton(line, text=text, width=58, height=28, corner_radius=0,
                          fg_color=SURFACE_200, hover_color=SURFACE_300, text_color=INK,
                          border_width=1, border_color=RULE,
                          command=lambda b=beats, s=seconds: self._nudge(b, s)).pack(
                              side="left", padx=(6, 0))

        self.status = ctk.CTkLabel(body, text="", text_color=INK_MUTED, anchor="w",
                                   justify="left", wraplength=640)
        self.status.grid(row=4, column=0, columnspan=6, sticky="w", pady=(12, 4))

        buttons = ctk.CTkFrame(body, fg_color="transparent")
        buttons.grid(row=5, column=0, columnspan=6, sticky="e", pady=(8, 0))
        app._button(buttons, "Close", self.destroy, width=90).pack(side="right")
        self.go_btn = app._button(buttons, "Update" if edit else "Add", self._on_go,
                                  primary=True, width=110)
        self.go_btn.pack(side="right", padx=(0, 8))

        if info:
            self._fill(info)
        else:
            self.offset.insert(0, "0.00")
            if prefer:
                want = os.path.basename(os.path.normpath(prefer))
                if want in labels:
                    self.song_var.set(want)
            self._estimate_this()
            self._on_song(self.song_var.get())
        if not self.songs:
            self.go_btn.configure(state="disabled")
            self._say("No other song has been split yet. Press  Split another song…  to pick one; "
                      "it is split first (a few minutes), then you come back here.")
        self.after(50, self.lift)

    # ------------------------------------------------------------ helpers

    def alive(self) -> bool:
        try:
            return bool(self.winfo_exists())
        except tk.TclError:
            return False

    def _say(self, text, colour=INK_MUTED):
        self.status.configure(text=text, text_color=colour)

    def _song(self):
        """(title, folder, stems) of the song picked in the menu, or None."""
        name = self.song_var.get()
        for song in self.songs:
            if os.path.basename(song[1]) == name:
                return song
        return None

    def _set_box(self, box, value):
        box.delete(0, "end")
        if value is not None:
            box.insert(0, f"{value:g}" if isinstance(value, (int, float)) else str(value))

    def _fill(self, info):
        """Show an existing borrowed part's settings, to adjust it."""
        self.song_menu.configure(state="disabled")
        self.split_btn.configure(state="disabled")
        stem = info.get("stem", "")
        self.part_menu.configure(values=[stem], state="disabled")
        self.part_var.set(stem)
        self._set_box(self.this_bpm, info.get("this_bpm"))
        self._set_box(self.other_bpm, info.get("other_bpm"))
        self._set_box(self.offset, f"{float(info.get('offset', 0.0)):.3f}")
        self._show_speed()
        self._say("Change the tempo or nudge the offset, then press Update and listen.")

    def _forget(self):
        self.prepared = None

    def _bpms(self):
        return parse_number(self.this_bpm.get()), parse_number(self.other_bpm.get())

    def _speed(self) -> float:
        this, other = self._bpms()
        if not this or not other or this <= 0 or other <= 0:
            return 1.0
        return borrow.clamp_speed(borrow.speed_for(this, other))

    def _show_speed(self):
        this, other = self._bpms()
        if not this or not other or this <= 0 or other <= 0:
            self.speed_text.configure(text="type both tempos to match them")
            return
        speed = self._speed()
        if abs(speed - 1.0) < 1e-4:
            self.speed_text.configure(text="same tempo: played as it is")
        else:
            self.speed_text.configure(text=f"part played at {round(speed * 100, 1):g} % speed")

    def _nudge(self, beats, seconds):
        offset = parse_number(self.offset.get()) or 0.0
        if beats:
            this = self._bpms()[0]
            seconds = beats * 60.0 / this if this and this > 0 else beats * 0.5
        self._set_box(self.offset, f"{offset + seconds:.3f}")
        self.auto_var.set(False)

    # ------------------------------------------------------- tempo guesses

    def _estimate(self, which, get_audio):
        dialog, events = self, self.app._events

        def work():
            try:
                audio, rate = get_audio()
                value = borrow.estimate_bpm(audio, rate) if audio is not None else None
            except Exception:
                value = None
            events.put(("borrow-bpm", dialog, which, value))

        threading.Thread(target=work, daemon=True).start()

    def _estimate_this(self):
        mixer, own = self.app.mixer, set(borrow.own_stems(self.app.project))
        stems = [s.source for s in mixer.stems if s.name in own]
        rate = mixer.samplerate
        self.this_bpm.configure(placeholder_text="finding…")
        self._estimate("this", lambda: (np.sum(stems, axis=0) if stems else None, rate))

    def _on_song(self, _value):
        self._forget()
        song = self._song()
        if song is None:
            return
        _title, folder, stems = song
        self.part_menu.configure(values=stems or [" "])
        self.part_var.set("drums" if "drums" in stems else (stems[0] if stems else ""))
        self._set_box(self.other_bpm, None)
        self.other_bpm.configure(placeholder_text="finding…")
        self._show_speed()
        self._estimate("other", lambda: borrow.song_mix(folder, stems))

    def handle(self, kind, *args):
        """An event from a background job, on the window's thread."""
        if kind == "borrow-bpm":
            which, value = args
            box = self.this_bpm if which == "this" else self.other_bpm
            box.configure(placeholder_text="BPM")
            if not box.get().strip() and value:
                self._set_box(box, value)
            if not value:
                self._say("Couldn't hear a steady beat in "
                          f"{'this' if which == 'this' else 'that'} song. Type its tempo "
                          "(AudioHero lists it on the track page), or leave the box empty to "
                          "use the part at its own speed.")
            self._show_speed()
        elif kind == "borrow-ready":
            info, audio, prepared = args
            self.busy = False
            self.go_btn.configure(state="normal")
            self.prepared = prepared
            try:
                name = self.app.save_borrowed(self.edit, info, audio)
            except Exception as err:
                self._say(f"Couldn't save the part. ({err})", WARN)
                return
            self.edit = name
            self._fill(info)
            self.auto_var.set(False)
            self.go_btn.configure(text="Update")
            self.title("Adjust borrowed part")
            lined = " (lined up for you)" if info.get("lined_up") else ""
            self._say(f"Added as a new lane, offset {info['offset']:+.3f} s{lined}. Press Play in "
                      "the main window to hear it. If the beats flam, nudge by 10 ms; if the "
                      "bars feel shifted, try ±1 beat; then press Update.")
        elif kind == "borrow-failed":
            self.busy = False
            self.go_btn.configure(state="normal")
            self._say(args[0], WARN)

    # ---------------------------------------------------------------- go

    def _on_go(self):
        if self.busy or self.app.mixer is None or self.app.folder != self.folder:
            return
        song = self._song()
        stem = self.part_var.get().strip()
        if song is None or not stem:
            self._say("Pick a song and a part first.", WARN)
            return
        offset = parse_number(self.offset.get())
        if offset is None:
            self._say("The offset should be a number of seconds, like 0.12 or -0.5.", WARN)
            return
        this_bpm, other_bpm = self._bpms()
        speed = self._speed()
        auto = bool(self.auto_var.get())
        mixer, own = self.app.mixer, set(borrow.own_stems(self.app.project))
        rate, length = mixer.samplerate, mixer.length
        song_audio = None
        if auto:
            stems = [s.source for s in mixer.stems if s.name in own]
            song_audio = np.sum(stems, axis=0) if stems else None
        beat = 60.0 / this_bpm if this_bpm and this_bpm > 0 else 0.5
        source_folder = song[1]
        key = (source_folder, stem, round(speed, 6), rate)
        kept = self.prepared if self.prepared and self.prepared[0] == key else None
        dialog, events = self, self.app._events
        self.busy = True
        self.go_btn.configure(state="disabled")
        self._say("Matching the tempo and lining up the part…" if kept is None or auto
                  else "Moving the part…")

        def work():
            try:
                if kept is not None:
                    prepared = kept[1]
                else:
                    audio, source_rate = borrow.read_stem(source_folder, stem)
                    prepared = borrow.prepare(audio, source_rate, rate, speed)
                chosen = offset
                if auto and song_audio is not None:
                    chosen = round(borrow.best_offset(
                        borrow.place(prepared, 0, length), song_audio, rate, beat), 3)
                part = borrow.place(prepared, int(round(chosen * rate)), length)
                info = {"from": source_folder, "stem": stem,
                        "this_bpm": this_bpm, "other_bpm": other_bpm,
                        "speed": speed, "offset": chosen, "lined_up": bool(auto)}
                events.put(("borrow-ready", dialog, info, part, (key, prepared)))
            except Exception as err:
                events.put(("borrow-failed", dialog,
                            f"Couldn't make the part. ({type(err).__name__}: {err})"))

        threading.Thread(target=work, daemon=True).start()

    def _on_split_new(self):
        types = " ".join("*" + ext for ext in separator.AUDIO_TYPES)
        path = filedialog.askopenfilename(
            parent=self, title="Pick the song to borrow from",
            filetypes=[("Music", types), ("All files", "*.*")])
        if not path:
            return
        app = self.app
        model = separator.MODELS[app.model_label.get()]
        folder = separator.project_dir(path, model, STEMS_DIR)
        if os.path.normcase(os.path.abspath(folder)) == os.path.normcase(os.path.abspath(self.folder)):
            self._say("That's the song that is open. Pick a different one.", WARN)
            return
        if separator.read_project(folder) is not None:
            app.open_borrow_dialog(prefer=folder)   # split already: just pick it
            return
        self.destroy()
        app._set_status(f"Splitting {os.path.basename(path)} to borrow from it. "
                        "The window to add the part comes back when it's done.")
        app._start_split(path, folder, model,
                         then=lambda done, _project: app.open_borrow_dialog(prefer=done))
