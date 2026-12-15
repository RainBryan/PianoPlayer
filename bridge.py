"""
PianoPlayer / bridge.py
─────────────────────────────────────────────────────────────────────────
The JS ↔ Python API surface.

Architecture:
    `state`  — a module-level singleton holding songs, settings, engines.
    `Api`    — a thin class with ONLY methods (no fancy attributes).
                pywebview binds methods of this class as `window.pywebview.api.*`

Crucially, all `_emit` calls (which push UI events from playback threads
back to JS) go through a background dispatcher queue so they NEVER block
the audio engine.  pywebview's `evaluate_js` is synchronous and waits
for the WebView to execute — calling it from inside the playback loop
made every note wait 5-50ms on Windows, which is what made MIDI files
sound "slow and wrong."
"""

from __future__ import annotations
import sys
import threading
import queue
from pathlib import Path

from core import (
    parse_sheet, sheet_stats, estimate_duration, format_time, sheet_timeline,
    midi_load, midi_native_schedule, midi_suggest_transpose,
    SheetEngine, MidiEngine,
    load_songs, save_songs, load_settings, save_settings,
    store_midi_file, delete_midi_file, midi_path,
    DATA_DIR, MIDI_DIR,
    SHEET_DEFAULTS, APP_DEFAULTS,
    KEY_AVAILABLE,
    ROBLOX_PIANO_KEYS, MIDI_LOW,
)

APP_VERSION = '2.1.0'


# ─────────────────────────────────────────────────────────────────────────────
#  STATE  (module-level singleton)
# ─────────────────────────────────────────────────────────────────────────────
class _State:
    def __init__(self):
        self.window      = None
        self.songs       = load_songs()
        self.settings    = load_settings()
        self.selected    = -1
        self.sheet_eng   = SheetEngine()
        self.midi_eng    = MidiEngine()
        self._lock       = threading.Lock()
        self._cancel_play = False
        # ── Autoplay queue ─────────────────────────────────────────────
        self.queue        = []       # list of song indices (ints)
        self.autoplay     = False    # if True, advance on finished
        self.autoplay_gap = 2        # seconds between songs in autoplay
        # ── Self-updater ───────────────────────────────────────────────
        self.update_info  = None     # last successful check (trusted, py-side)
        self.update_file  = None     # Path of a verified downloaded exe
        self.update_busy  = False
        self.compact      = False    # window currently in compact mode
        # ── Dispatcher: keeps evaluate_js calls off the audio thread ──
        # The playback engines push events here; a worker thread sends
        # them to JS at its own pace. Coalesces backlog automatically:
        # high-frequency events (sheet_event, midi_event) get dropped
        # if the queue is full, but playback_state and countdown never
        # get dropped.
        self._js_queue = queue.Queue(maxsize=256)
        self._js_thread = threading.Thread(
            target=self._js_dispatcher_loop, daemon=True)
        self._js_thread.start()
        # wire engine callbacks
        self.sheet_eng.cb = self._sheet_callbacks()
        self.midi_eng.cb  = self._midi_callbacks()

    def _sheet_callbacks(self):
        return {
            'started':  lambda: self._emit('playback_state', state='started',
                                            kind='sheet', index=self.selected),
            'finished': lambda: self._on_song_finished('sheet'),
            'stopped':  lambda: self._emit('playback_state', state='stopped',
                                            kind='sheet'),
            'paused':   lambda: self._emit('playback_state', state='paused',
                                            kind='sheet'),
            'resumed':  lambda: self._emit('playback_state', state='resumed',
                                            kind='sheet'),
            'event':    self._on_sheet_event,
        }

    def _midi_callbacks(self):
        return {
            'started':  lambda: self._emit('playback_state', state='started',
                                            kind='midi', index=self.selected),
            'finished': lambda: self._on_song_finished('midi'),
            'stopped':  lambda: self._emit('playback_state', state='stopped',
                                            kind='midi'),
            'paused':   lambda: self._emit('playback_state', state='paused',
                                            kind='midi'),
            'resumed':  lambda: self._emit('playback_state', state='resumed',
                                            kind='midi'),
            'event':    self._on_midi_event,
        }

    def _on_song_finished(self, kind):
        """Engine finished. Fire the UI event, then maybe advance the queue."""
        self._emit('playback_state', state='finished', kind=kind)
        if self.autoplay and self.queue:
            # find the song that just played; advance to the next one
            try:
                cur_pos = self.queue.index(self.selected)
                next_pos = cur_pos + 1
            except ValueError:
                next_pos = 0
            if next_pos < len(self.queue):
                next_idx = self.queue[next_pos]
                # Schedule the next song on a background thread so we don't
                # block the dispatcher
                threading.Thread(
                    target=self._autoplay_next, args=(next_idx,),
                    daemon=True).start()
            else:
                # End of queue
                self.autoplay = False
                self._emit('queue_finished')

    def _autoplay_next(self, next_idx):
        import time
        # Brief gap between songs
        time.sleep(max(0, self.autoplay_gap))
        if not self.autoplay:           # user stopped autoplay during gap
            return
        # Build whichever engine this song needs and start it.
        # We call _play_index directly to skip the countdown, so the gap
        # is exactly what the user asked for.
        self._emit('autoplay_advancing', index=next_idx)
        self._play_index(next_idx, skip_countdown=True)

    def _play_index(self, index, skip_countdown=False):
        """Internal: start playback of song at `index`. Used by both the
        public play() method and the autoplay advance logic.

        If another engine is currently playing or paused, stop it first
        so we never have two playback threads alive at once. This also
        kills any in-flight countdown."""
        if not (0 <= index < len(self.songs)):
            return False
        # Cancel any pending countdown
        self._cancel_play = True
        # Stop both engines synchronously (no-op if not playing)
        if self.sheet_eng.is_playing:
            self.sheet_eng.stop(wait=True, timeout=1.0)
        if self.midi_eng.is_playing:
            self.midi_eng.stop(wait=True, timeout=1.0)
        # Now we're guaranteed nothing is running.
        song = self.songs[index]
        kind = song.get('kind', 'sheet')
        self.selected = index
        if kind == 'midi':
            sched = self.build_midi_schedule(song)
            if not sched:
                return False
            self._cancel_play = False
            def go():
                if not skip_countdown:
                    self.do_countdown()
                if not self._cancel_play:
                    self.midi_eng.play(sched)
            threading.Thread(target=go, daemon=True).start()
        else:
            events = parse_sheet(song.get('sheet', ''),
                                  song.get('notation', False))
            cfg = {k: song.get(k, SHEET_DEFAULTS[k])
                   for k in ('sustain', 'gap', 'swing', 'human')}
            bpm = int(song.get('bpm', 200))
            self._cancel_play = False
            def go():
                if not skip_countdown:
                    self.do_countdown()
                if not self._cancel_play:
                    self.sheet_eng.play(events, bpm=bpm, cfg=cfg)
            threading.Thread(target=go, daemon=True).start()
        return True

    def _on_sheet_event(self, i, ev, note_idx, notes_total, bar_num, bpm):
        self._emit('sheet_event',
                   i=i, kind=ev.get('type'), keys=ev.get('keys', []),
                   note_idx=note_idx, notes_total=notes_total,
                   bar=bar_num, bpm=bpm)

    def _on_midi_event(self, i, ev, cluster_idx, total, start_t):
        self._emit('midi_event',
                   i=i, keys=ev.get('keys', []),
                   time=ev.get('time', 0),
                   duration=ev.get('duration', 0),
                   cluster_idx=cluster_idx, total=total)

    def _emit(self, event, **kwargs):
        """Non-blocking emit. Pushes the event to the dispatcher queue;
        a background thread sends it to JS at its own pace.
        Critical for audio timing — calling evaluate_js from the playback
        thread blocks for 5-50ms per call on Windows. This way, audio
        timing is never affected by WebView responsiveness."""
        if self.window is None:
            return
        # Drop-friendly events: high-frequency, latest-wins. If the queue
        # is full, just drop them — UI catches up on the next one.
        DROP_OK = {'sheet_event', 'midi_event'}
        item = (event, kwargs)
        try:
            if event in DROP_OK:
                # If queue is full, drop. Audio comes first.
                try:
                    self._js_queue.put_nowait(item)
                except queue.Full:
                    return
            else:
                # Important events (countdown, started/finished/paused):
                # block briefly but never hold up audio for more than 50ms.
                self._js_queue.put(item, timeout=0.05)
        except queue.Full:
            pass

    def _js_dispatcher_loop(self):
        """Background worker: pops events and forwards them to JS via
        evaluate_js. The audio engine never waits for this."""
        import json
        while True:
            try:
                item = self._js_queue.get()
            except Exception:
                continue
            if item is None:        # sentinel for shutdown
                break
            if self.window is None:
                continue
            event, kwargs = item
            try:
                payload = json.dumps(kwargs)
            except Exception:
                payload = '{}'
            try:
                self.window.evaluate_js(
                    f'window.dispatchEvent(new CustomEvent('
                    f'"piano:{event}", {{detail: {payload}}}));')
            except Exception as e:
                # don't spam — just print once in a while
                print(f'[bridge] dispatcher: {e}')

    def song_summary(self, idx, song):
        return {
            'index': idx,
            'name':  song.get('name', '(untitled)'),
            'kind':  song.get('kind', 'sheet'),
            'bpm':   song.get('bpm', 200),
            'favorite': bool(song.get('favorite', False)),
        }

    def song_full(self, idx):
        song = dict(self.songs[idx])
        song['_index'] = idx
        if song.get('kind') == 'midi':
            sched = self.build_midi_schedule(self.songs[idx])
            song['_cluster_count'] = len(sched)
            song['_duration_seconds'] = (
                sched[-1]['time'] + sched[-1]['duration']
                if sched else 0)
            song['_roll'] = self.roll_payload(sched)
        else:
            events = parse_sheet(song.get('sheet', ''),
                                  song.get('notation', False))
            notes, chords, _, _, _ = sheet_stats(events)
            song['_notes_count'] = len(notes)
            song['_chord_count'] = chords
            song['_duration_seconds'] = estimate_duration(
                events, song.get('bpm', 200))
            # Display tokens for the Now Playing strip — one entry per
            # parsed event, so highlight index i from the engine maps
            # 1:1 (raw-text splitting breaks with repeats : ... :x3).
            song['_strip_tokens'] = _events_to_strip_tokens(events)
            cfg = {k: song.get(k, SHEET_DEFAULTS[k])
                   for k in ('sustain', 'gap', 'swing', 'human')}
            tl = sheet_timeline(events, int(song.get('bpm', 200)), cfg)
            # The timeline honours gap/swing, so it's the better length
            song['_duration_seconds'] = tl['duration']
            song['_roll'] = self.roll_payload(
                [{'time': n['t'], 'keys': n['keys'], 'duration': n['d']}
                 for n in tl['notes']],
                events_t=tl['events_t'])
        return song

    def build_midi_schedule(self, song):
        fname = song.get('midi_file')
        if not fname:
            return song.get('midi_schedule', [])
        path = midi_path(fname)
        if not path or not path.exists():
            return []
        try:
            data = midi_load(path, native=True)
            return midi_native_schedule(
                data,
                transpose=int(song.get('midi_transpose', 0)),
                max_poly=0)
        except Exception as e:
            print(f'[bridge] schedule build failed: {e}')
            return []

    def roll_payload(self, schedule, events_t=None):
        """Visualizer payload (Play screen). Flat note list with MIDI pitch
        so the UI can place notes on a keyboard without its own key map.
        Keys outside the 61-key Roblox range (sheet typos etc.) are
        skipped — they still get pressed, they just aren't drawn.
            notes:    [{'k': char, 'm': midi, 't': sec, 'd': sec}]  (by t)
            lo / hi:  lowest / highest MIDI pitch used (0 if empty)
            max_d:    longest note (for visible-window culling)
            events_t: sheet only — predicted time per engine event index
        """
        idx = {k: i for i, k in enumerate(ROBLOX_PIANO_KEYS)}
        notes = []
        for ev in schedule or []:
            for k in ev['keys']:
                i = idx.get(k)
                if i is None:
                    continue
                notes.append({'k': k, 'm': MIDI_LOW + i,
                              't': round(ev['time'], 4),
                              'd': round(max(0.05, ev['duration']), 4)})
        notes.sort(key=lambda n: n['t'])
        end = max((n['t'] + n['d'] for n in notes), default=0.0)
        return {
            'notes': notes,
            'duration': round(end + 0.5, 4) if notes else 0,
            'lo': min((n['m'] for n in notes), default=0),
            'hi': max((n['m'] for n in notes), default=0),
            'max_d': max((n['d'] for n in notes), default=0),
            'events_t': events_t or [],
        }

    def do_countdown(self):
        import time
        secs = int(self.settings.get('countdown', 3))
        for n in range(secs, 0, -1):
            if self._cancel_play:
                # Always clear the overlay, even when cancelled
                self._emit('countdown', value=0)
                return
            self._emit('countdown', value=n)
            time.sleep(1)
        self._emit('countdown', value=0)


state = _State()


def _events_to_strip_tokens(events):
    """Convert parsed sheet events into display tokens for the Now Playing
    strip. One token per event → the engine's event index i maps directly
    to a strip position, even with repeats expanded."""
    out = []
    for e in events:
        t = e.get('type')
        if t == 'note':
            keys = e.get('keys', [])
            text = ('[' + ''.join(keys) + ']') if e.get('chord') \
                else ''.join(keys)
            art = e.get('art', 'normal')
            if art == 'staccato':
                text += '.'
            elif art == 'fermata':
                text += '~'
            elif art == 'hold' or (e.get('hold_beats', 1)
                                    > e.get('advance_beats', 1)):
                text += '='
            out.append({'t': text,
                        'cls': 'chord' if e.get('chord') else 'note'})
        elif t == 'rest':
            out.append({'t': '-', 'cls': 'rest'})
        elif t == 'tempo':
            out.append({'t': f"({e.get('bpm', '?')})", 'cls': 'tempo'})
        elif t == 'bar':
            out.append({'t': '|', 'cls': 'bar'})
        else:
            out.append({'t': '·', 'cls': 'rest'})
    return out


def _open_in_explorer(path):
    import os, subprocess
    p = Path(path)
    p.mkdir(parents=True, exist_ok=True)
    try:
        if sys.platform == 'win32':
            os.startfile(str(p))
        elif sys.platform == 'darwin':
            subprocess.run(['open', str(p)])
        else:
            subprocess.run(['xdg-open', str(p)])
        return True
    except Exception as e:
        print(f'[bridge] could not open folder: {e}')
        return False


# ─────────────────────────────────────────────────────────────────────────────
#  Version-check helpers
# ─────────────────────────────────────────────────────────────────────────────
# To switch update sources, edit these constants:
GITHUB_REPO   = 'RainBryan/PianoPlayer'
UPDATE_TIMEOUT_SEC  = 4

def _parse_version(v):
    """Parse 'v1.2.3' or '1.2.3' into a (1, 2, 3) tuple. Anything we can't
    parse becomes (0,0,0) so comparisons fail safely."""
    if not v:
        return (0, 0, 0)
    s = str(v).strip().lstrip('vV')
    parts = []
    for x in s.split('.'):
        try:
            # accept '0', '0a', '1-rc' etc — strip trailing non-digits
            num = ''
            for ch in x:
                if ch.isdigit(): num += ch
                else: break
            parts.append(int(num) if num else 0)
        except Exception:
            parts.append(0)
    while len(parts) < 3: parts.append(0)
    return tuple(parts[:3])

def _version_at_least(current, latest):
    """True if current >= latest (i.e. user IS up to date)."""
    return _parse_version(current) >= _parse_version(latest)

# Installer asset: PianoPlayerSetup.exe. It must sort AFTER PianoPlayer.exe
# ('PianoPlayer-Setup' would sort first): GitHub lists assets by name and
# v2.0.0 clients download the FIRST .exe.
PORTABLE_ASSET = 'pianoplayer.exe'       # single-file portable exe

def _install_mode(exe=None):
    """'installed' = put there by PianoPlayerSetup.exe (Inno Setup leaves
    unins000.exe next to the app), 'portable' = the single-file exe,
    'source' = running `python app.py`."""
    if sys.platform != 'win32' or not getattr(sys, 'frozen', False):
        return 'source'
    exe = Path(exe or sys.executable).resolve()
    return 'installed' if (exe.parent / 'unins000.exe').exists() \
        else 'portable'

def _pick_asset(assets, mode):
    """Choose the release asset for this install mode. Installed copies
    update through the installer; portable copies swap the single exe."""
    for a in assets or []:
        name = (a.get('name') or '').lower()
        if not name.endswith('.exe'):
            continue
        if mode == 'installed' and name.startswith('pianoplayer') \
                and 'setup' in name:
            return a
        if mode != 'installed' and name == PORTABLE_ASSET:
            return a
    return None

def _fetch_github_release():
    """Hit api.github.com for the latest release. Returns dict or None."""
    import json, urllib.request, urllib.error
    url = f'https://api.github.com/repos/{GITHUB_REPO}/releases/latest'
    try:
        req = urllib.request.Request(url, headers={
            'Accept': 'application/vnd.github+json',
            'User-Agent': 'PianoPlayer-UpdateCheck/1.0',
        })
        with urllib.request.urlopen(req, timeout=UPDATE_TIMEOUT_SEC) as resp:
            if resp.status != 200:
                return None
            data = json.loads(resp.read().decode('utf-8'))
        tag = data.get('tag_name') or data.get('name', '')
        if not tag:
            return None
        # The asset that matches HOW this copy was installed
        assets = data.get('assets', []) or []
        mine = _pick_asset(assets, _install_mode()) or {}
        setup = _pick_asset(assets, 'installed') or {}
        download_url = mine.get('browser_download_url')
        size   = int(mine.get('size') or 0)
        digest = mine.get('digest')               # 'sha256:<hex>'
        return {
            'version': tag.lstrip('vV'),
            'html_url': data.get('html_url'),
            'download_url': download_url,
            'asset_url': download_url,
            'size': size,
            'digest': digest,
            'installer_url': setup.get('browser_download_url'),
        }
    except urllib.error.HTTPError as e:
        # 404 = no releases yet; not an error worth alarming about
        if e.code != 404:
            print(f'[update] github HTTP {e.code}')
        return None
    except Exception as e:
        print(f'[update] github failed: {e}')
        return None

# ─────────────────────────────────────────────────────────────────────────────
#  Self-updater (Windows .exe only)
# ─────────────────────────────────────────────────────────────────────────────
# Flow: check_for_updates() remembers the trusted asset URL on the Python
# side (JS never supplies a URL) → download_update() streams it next to
# the running exe as <name>.update.part, verifies size / MZ header /
# sha256 digest, renames to <name>.update.exe → install_update() renames
# the RUNNING exe to <name>.old.exe (Windows allows renaming a running
# image, not deleting it), moves the new one into place, relaunches it
# with --wait-pid, and closes this window. app.py deletes *.old.exe on
# the next start.
#
# INSTALLED copies (PianoPlayerSetup.exe → %LOCALAPPDATA%\Programs\Piano
# Player, detected by unins000.exe) instead download PianoPlayerSetup.exe
# to %TEMP%\PianoPlayer-update, verify it the same way, and run it with
# /VERYSILENT /RELAUNCH=1 /WAITPID=<pid>; the installer waits for this
# process to exit, replaces the app folder and reopens the app.
UPDATE_HOSTS = {
    'github.com', 'www.github.com',
    'objects.githubusercontent.com',
    'release-assets.githubusercontent.com',
}
UPDATE_MIN_BYTES = 1_000_000

def _can_self_update():
    """In-place updates only work for the frozen Windows exe."""
    return sys.platform == 'win32' and bool(getattr(sys, 'frozen', False))

def _update_host_ok(url):
    from urllib.parse import urlparse
    try:
        p = urlparse(str(url))
    except Exception:
        return False
    return p.scheme == 'https' and (p.hostname or '').lower() in UPDATE_HOSTS

def _update_paths():
    exe = Path(sys.executable).resolve()
    if _install_mode() == 'installed':
        # The installer replaces the whole app folder, so it is downloaded
        # to temp and run from there.
        import tempfile
        d = Path(tempfile.gettempdir()) / 'PianoPlayer-update'
        d.mkdir(parents=True, exist_ok=True)
        return {
            'exe':  exe,
            'part': d / 'PianoPlayer-Setup.part',
            'new':  d / 'PianoPlayer-Setup.exe',
            'old':  None,
        }
    return {
        'exe':  exe,
        'part': exe.with_name(exe.stem + '.update.part'),
        'new':  exe.with_name(exe.stem + '.update' + exe.suffix),
        'old':  exe.with_name(exe.stem + '.old' + exe.suffix),
    }

def _download_update_worker(info):
    import hashlib, os, time, urllib.request
    paths = _update_paths()
    part = paths['part']
    emit = state._emit
    try:
        url = info['asset_url']
        req = urllib.request.Request(url, headers={
            'User-Agent': 'PianoPlayer-Updater/1.0',
            'Accept': 'application/octet-stream',
        })
        with urllib.request.urlopen(req, timeout=20) as resp:
            if not _update_host_ok(resp.geturl()):
                raise RuntimeError('download redirected to an untrusted host')
            total = int(resp.headers.get('Content-Length') or 0) \
                or int(info.get('size') or 0)
            h = hashlib.sha256()
            got, last = 0, 0.0
            emit('update_progress', state='downloading', received=0,
                 total=total)
            with open(part, 'wb') as f:
                while True:
                    chunk = resp.read(64 * 1024)
                    if not chunk:
                        break
                    f.write(chunk)
                    h.update(chunk)
                    got += len(chunk)
                    now = time.monotonic()
                    if now - last >= 0.12:
                        last = now
                        emit('update_progress', state='downloading',
                             received=got, total=total)
        # ── verify ──
        if got < UPDATE_MIN_BYTES:
            raise RuntimeError('downloaded file is too small')
        if info.get('size') and got != int(info['size']):
            raise RuntimeError('download size mismatch')
        with open(part, 'rb') as f:
            if f.read(2) != b'MZ':
                raise RuntimeError('downloaded file is not a Windows program')
        digest = str(info.get('digest') or '')
        if digest.lower().startswith('sha256:'):
            if h.hexdigest().lower() != digest.split(':', 1)[1].strip().lower():
                raise RuntimeError('checksum mismatch — download corrupted')
        os.replace(part, paths['new'])
        state.update_file = paths['new']
        emit('update_progress', state='ready', received=got, total=got,
             version=info.get('version'))
    except Exception as e:
        print(f'[update] download failed: {e}')
        try:
            part.unlink(missing_ok=True)
        except Exception:
            pass
        emit('update_progress', state='error', error=str(e))
    finally:
        state.update_busy = False

def _clean_child_env():
    """Env for a program we start: a PyInstaller app must not hand its own
    bootloader state to the next PianoPlayer.exe."""
    import os
    env = os.environ.copy()
    env['PYINSTALLER_RESET_ENVIRONMENT'] = '1'
    for k in list(env):
        if k.startswith('_PYI_') or k == '_MEIPASS2':
            env.pop(k, None)
    return env

def _launch_installer(setup):
    """Run the downloaded installer silently. It waits for this process to
    exit (/WAITPID), replaces the app folder, then reopens the app
    (/RELAUNCH=1) — see build/installer.iss."""
    import os, subprocess
    DETACHED_PROCESS, NEW_GROUP = 0x00000008, 0x00000200
    subprocess.Popen([str(setup), '/VERYSILENT', '/SUPPRESSMSGBOXES',
                      '/NORESTART', '/CLOSEAPPLICATIONS', '/RELAUNCH=1',
                      f'/WAITPID={os.getpid()}'],
                     cwd=str(Path(setup).parent), env=_clean_child_env(),
                     close_fds=True,
                     creationflags=DETACHED_PROCESS | NEW_GROUP)

def _swap_and_relaunch(new_exe):
    """Put `new_exe` where the running exe is and start it. Raises on
    failure, leaving the original exe in place."""
    import os, subprocess, uuid
    paths = _update_paths()
    exe, old = paths['exe'], paths['old']
    try:
        old.unlink(missing_ok=True)
    except OSError:
        # a previous .old is still locked — park this one under a new name
        old = exe.with_name(f'{exe.stem}.old-{uuid.uuid4().hex[:6]}'
                            f'{exe.suffix}')
    exe.rename(old)
    try:
        os.replace(new_exe, exe)
    except Exception:
        old.rename(exe)
        raise
    # A onefile PyInstaller app launching another onefile app must tell
    # the child to set up its OWN environment, or it would try to reuse
    # (and then lose) this process's temp extraction dir.
    env = _clean_child_env()
    DETACHED_PROCESS, NEW_GROUP = 0x00000008, 0x00000200
    subprocess.Popen([str(exe), '--wait-pid', str(os.getpid())],
                     cwd=str(exe.parent), env=env, close_fds=True,
                     creationflags=DETACHED_PROCESS | NEW_GROUP)


# ─────────────────────────────────────────────────────────────────────────────
#  API  (the class pywebview binds — ONLY methods)
# ─────────────────────────────────────────────────────────────────────────────
FULL_MIN    = (820, 540)
COMPACT_MIN = (260, 360)
COMPACT_SIZE = (300, 520)

def _clamp_size(w, h):
    mw, mh = COMPACT_MIN if state.compact else FULL_MIN
    return max(mw, int(w)), max(mh, int(h))


class Api:
    """JS-callable methods — kept lean for reliable pywebview binding."""

    def ping(self):
        """JS calls this first to confirm the bridge attached."""
        return 'pong'

    def app_info(self):
        return {
            'name':    'Piano Player',
            'version': APP_VERSION,
            'author':  'RainBryan',
            'roblox':  '@RainBryan192',
            'data_dir': str(DATA_DIR),
            'midi_dir': str(MIDI_DIR),
            'platform': sys.platform,
            'key_available': KEY_AVAILABLE,
            'piano_keys': list(ROBLOX_PIANO_KEYS),
            'piano_low':  MIDI_LOW,
            'can_self_update': _can_self_update(),
            'install_mode': _install_mode(),
        }

    # ── window controls ──
    def minimize(self):
        if state.window:
            try: state.window.minimize(); return True
            except Exception as e: print(f'[bridge] minimize: {e}')
        return False

    def close_window(self):
        if state.window:
            try: state.window.destroy(); return True
            except Exception as e: print(f'[bridge] close: {e}')
        return False

    def get_window_rect(self):
        """Return {x,y,w,h} for the current window. JS uses this as the
        baseline before a drag/resize gesture."""
        if not state.window:
            return None
        try:
            return {
                'x': int(state.window.x),
                'y': int(state.window.y),
                'w': int(state.window.width),
                'h': int(state.window.height),
            }
        except Exception as e:
            print(f'[bridge] get_window_rect: {e}')
            return None

    def move_window(self, x, y):
        """Move the window to absolute screen coords (x, y)."""
        if state.window:
            try:
                state.window.move(int(x), int(y))
                return True
            except Exception as e:
                print(f'[bridge] move_window: {e}')
        return False

    def resize_window(self, w, h):
        """Resize the window to (w, h) pixels."""
        if state.window:
            try:
                w, h = _clamp_size(w, h)
                state.window.resize(w, h)
                return True
            except Exception as e:
                print(f'[bridge] resize_window: {e}')
        return False

    def move_resize(self, x, y, w, h):
        """Combined: move + resize in one round-trip.
        Used for top/left edges where resizing also moves the window."""
        if state.window:
            try:
                w, h = _clamp_size(w, h)
                state.window.resize(w, h)
                state.window.move(int(x), int(y))
                return True
            except Exception as e:
                print(f'[bridge] move_resize: {e}')
        return False

    def set_always_on_top(self, on):
        """Pin the window above other windows (persisted)."""
        on = bool(on)
        state.settings['always_on_top'] = on
        save_settings(state.settings)
        if state.window:
            try:
                state.window.on_top = on
            except Exception as e:
                print(f'[bridge] on_top: {e}')
        return on

    def set_compact(self, on):
        """Switch between full mode and compact mode (small player pinned
        over the game). Each mode's [x, y, w, h] is remembered; compact
        always pins the window on top without touching the user's
        `always_on_top` preference, which expand restores."""
        on = bool(on)
        win = state.window
        s = state.settings
        if win is None:
            state.compact = on
            return {'compact': on, 'on_top': on or bool(s.get('always_on_top'))}
        try:
            cur = [int(win.x), int(win.y), int(win.width), int(win.height)]
        except Exception:
            cur = None
        if on == state.compact:
            pass
        elif on:
            if cur: s['full_rect'] = cur
            rect = s.get('compact_rect')
            if not (isinstance(rect, list) and len(rect) == 4):
                x, y, w, h = cur or [100, 100, 1180, 780]
                rect = [x + w - COMPACT_SIZE[0], y, *COMPACT_SIZE]
            state.compact = True
            self._apply_rect(rect)
        else:
            if cur: s['compact_rect'] = cur
            rect = s.get('full_rect')
            state.compact = False
            if isinstance(rect, list) and len(rect) == 4:
                self._apply_rect(rect)
        on_top = True if on else bool(s.get('always_on_top'))
        try:
            win.on_top = on_top
        except Exception as e:
            print(f'[bridge] on_top: {e}')
        save_settings(s)
        return {'compact': on, 'on_top': on_top}

    def _apply_rect(self, rect):
        x, y, w, h = (int(v) for v in rect)
        w, h = _clamp_size(w, h)
        try:
            state.window.resize(w, h)
            state.window.move(x, y)
        except Exception as e:
            print(f'[bridge] apply_rect: {e}')

    # ── songs ──
    def list_songs(self):
        return [state.song_summary(i, s)
                for i, s in enumerate(state.songs)]

    def get_song(self, index):
        if 0 <= index < len(state.songs):
            return state.song_full(index)
        return None

    def select_song(self, index):
        if 0 <= index < len(state.songs):
            state.selected = index
            return state.song_full(index)
        state.selected = -1
        return None

    def save_song(self, record):
        with state._lock:
            idx = record.get('_index', -1)
            existing = (state.songs[idx]
                         if 0 <= idx < len(state.songs) else None)
            if existing and existing.get('kind') == 'midi':
                existing['name'] = record.get('name', existing.get('name'))
                existing['bpm']  = int(record.get('bpm',
                                                   existing.get('bpm', 120)))
                if 'midi_transpose' in record:
                    existing['midi_transpose'] = int(record['midi_transpose'])
            elif existing:
                for k in ('name', 'bpm', 'sheet', 'notation',
                          'sustain', 'gap', 'swing', 'human'):
                    if k in record:
                        existing[k] = record[k]
            else:
                new = {k: record.get(k, SHEET_DEFAULTS.get(k))
                       for k in ('name', 'bpm', 'sheet', 'notation',
                                  'sustain', 'gap', 'swing', 'human')}
                new['name']  = record.get('name') or 'Untitled'
                new['kind']  = 'sheet'
                state.songs.append(new)
                state.selected = len(state.songs) - 1
            save_songs(state.songs)
            return self.list_songs()

    def new_song(self):
        return {
            'name': 'New Song',
            'kind': 'sheet',
            'bpm':  200,
            'sheet': '',
            'notation': False,
            'sustain': 1.0, 'gap': 1.0, 'swing': 0.0, 'human': 0.0,
            '_index': -1,
        }

    def delete_song(self, index):
        with state._lock:
            if not (0 <= index < len(state.songs)):
                return self.list_songs()
            song = state.songs[index]
            if song.get('kind') == 'midi':
                delete_midi_file(song.get('midi_file'))
            state.songs.pop(index)
            if state.selected == index:
                state.selected = -1
            elif state.selected > index:
                state.selected -= 1
            # Keep the autoplay queue consistent: drop the deleted song
            # and shift down every index that pointed past it.
            state.queue = [q - 1 if q > index else q
                           for q in state.queue if q != index]
            save_songs(state.songs)
            return self.list_songs()

    # ── favorites ─────────────────────────────────────────────────────
    def toggle_favorite(self, index):
        """Toggle the favorite flag on a song. Returns the new value."""
        with state._lock:
            if not (0 <= index < len(state.songs)):
                return False
            song = state.songs[index]
            song['favorite'] = not bool(song.get('favorite', False))
            save_songs(state.songs)
            return bool(song['favorite'])

    # ── queue / autoplay ──────────────────────────────────────────────
    def get_queue(self):
        return list(state.queue)

    def queue_add(self, index):
        """Append a song to the autoplay queue."""
        if 0 <= index < len(state.songs) and index not in state.queue:
            state.queue.append(index)
        return list(state.queue)

    def queue_remove(self, index):
        """Remove a specific song index from the queue."""
        if index in state.queue:
            state.queue.remove(index)
        return list(state.queue)

    def queue_clear(self):
        state.queue.clear()
        return []

    def queue_move(self, from_pos, to_pos):
        """Reorder: move queue[from_pos] to queue[to_pos]."""
        if not (0 <= from_pos < len(state.queue)):
            return list(state.queue)
        item = state.queue.pop(from_pos)
        to_pos = max(0, min(len(state.queue), to_pos))
        state.queue.insert(to_pos, item)
        return list(state.queue)

    def queue_play(self, gap_seconds=2):
        """Start playing the queue. Sets autoplay mode so when each song
        finishes, the next one starts after a small gap."""
        if not state.queue:
            return {'error': 'queue is empty'}
        state.autoplay = True
        state.autoplay_gap = max(0, int(gap_seconds))
        # Play the first song in the queue; the 'finished' callback will
        # advance to the next one (handled in _State)
        idx = state.queue[0]
        return self.play(idx)

    def queue_stop_autoplay(self):
        """Stop auto-advance. The current song keeps playing."""
        state.autoplay = False
        return True

    # ── hotkeys ───────────────────────────────────────────────────────
    def get_hotkeys(self):
        s = state.settings
        return {
            'play':  str(s.get('play_hotkey',  'F6')),
            'pause': str(s.get('pause_hotkey', 'F7')),
            'stop':  str(s.get('stop_hotkey',  'F8')),
        }

    def set_hotkey(self, action, keyname):
        """Assign a new hotkey. `action` is 'play'|'pause'|'stop';
        `keyname` is a canonical name like 'F6', 'SPACE', or a single
        character like 'p'. Rejects duplicates across the three actions.
        Takes effect immediately (the listener reads settings live)."""
        action = str(action or '').lower()
        if action not in ('play', 'pause', 'stop'):
            return {'error': 'unknown action'}
        keyname = str(keyname or '').strip()
        if not keyname or len(keyname) > 12:
            return {'error': 'invalid key'}
        # normalize: single chars lowercase, named keys uppercase
        keyname = keyname.lower() if len(keyname) == 1 else keyname.upper()
        current = self.get_hotkeys()
        for other, key in current.items():
            if other != action and key.lower() == keyname.lower():
                return {'error':
                        f'"{keyname}" is already the {other} hotkey'}
        state.settings[f'{action}_hotkey'] = keyname
        save_settings(state.settings)
        current[action] = keyname
        return {'ok': True, 'hotkeys': current}

    def queue_skip_next(self):
        """Skip to the next song in the queue WITHOUT killing autoplay.
        Wraps to the first song if the current one is last (or not in
        the queue at all)."""
        if not state.queue:
            return {'error': 'queue is empty'}
        try:
            cur_pos = state.queue.index(state.selected)
            next_pos = cur_pos + 1
        except ValueError:
            next_pos = 0
        if next_pos >= len(state.queue):
            next_pos = 0
        next_idx = state.queue[next_pos]
        was_autoplay = state.autoplay
        # _play_index stops the current engine cleanly; restore autoplay
        # afterwards since play()/stop() paths may clear it.
        ok = state._play_index(next_idx, skip_countdown=True)
        state.autoplay = was_autoplay
        if ok:
            return {'ok': True, 'index': next_idx}
        return {'error': 'failed to start next song'}

    # ── sheet preview ──
    def preview_sheet(self, sheet_text, notation=False, bpm=200):
        events = parse_sheet(sheet_text or '', bool(notation))
        notes, chords, rests, tempos, bars = sheet_stats(events)
        dur = estimate_duration(events, int(bpm))
        return {
            'notes':  len(notes),
            'chords': chords,
            'rests':  rests,
            'bars':   bars,
            'tempos': tempos,
            'duration_seconds': dur,
            'duration_text':    format_time(dur),
        }

    # ── MIDI import ──
    def open_midi_dialog(self):
        if state.window is None:
            return ''
        try:
            import webview
            res = state.window.create_file_dialog(
                webview.OPEN_DIALOG, allow_multiple=False,
                file_types=('MIDI files (*.mid;*.midi)', 'All files (*.*)'))
            if not res:
                return ''
            return res[0] if isinstance(res, (list, tuple)) else res
        except Exception as e:
            print(f'[bridge] file dialog: {e}')
            return ''

    def midi_preview(self, path):
        try:
            data = midi_load(path, native=True)
        except Exception as e:
            return {'error': str(e)}
        suggested = midi_suggest_transpose(data['on_events'])
        sched = midi_native_schedule(data, transpose=suggested, max_poly=0)
        return {
            'note_count': len(data['on_events']),
            'cluster_count': len(sched),
            'default_bpm':  data['default_bpm'],
            'suggested_transpose': suggested,
            'duration_seconds': (sched[-1]['time'] + sched[-1]['duration']
                                  if sched else 0),
            'filename': Path(path).name,
        }

    def midi_import_native(self, path, name, transpose):
        if not path:
            return {'error': 'no file selected'}
        try:
            data = midi_load(path, native=True)
        except Exception as e:
            return {'error': str(e)}
        schedule = midi_native_schedule(data,
                                          transpose=int(transpose),
                                          max_poly=0)
        if not schedule:
            return {'error': 'No notes mapped to the Roblox piano range. '
                              'Try adjusting Transpose.'}
        try:
            filename = store_midi_file(path)
        except Exception as e:
            return {'error': str(e)}
        record = {
            'name': name or Path(path).stem,
            'kind': 'midi',
            'bpm':  data['default_bpm'],
            'midi_file':      filename,
            'midi_transpose': int(transpose),
        }
        state.songs.append(record)
        save_songs(state.songs)
        return {'ok': True, 'index': len(state.songs) - 1,
                'songs': self.list_songs()}

    # ── playback ──
    def play(self, index):
        if not (0 <= index < len(state.songs)):
            return {'error': 'no such song'}
        # If the user manually picks a song that's NOT in the queue,
        # disable autoplay. (If it IS in the queue, keep autoplay running.)
        if index not in state.queue:
            state.autoplay = False
        if state._play_index(index, skip_countdown=False):
            return {'ok': True, 'index': index}
        return {'error': 'failed to start playback'}

    def stop(self):
        """Stop playback. The engine emits 'stopped' via its callback so we
        don't double-fire here. We block briefly so any subsequent play
        call starts cleanly without a zombie thread."""
        state._cancel_play = True
        state.autoplay = False    # explicit user stop kills autoplay
        # Stop whichever engine is alive. stop() now waits for the
        # thread to actually exit (up to 1s).
        if state.sheet_eng.is_playing:
            state.sheet_eng.stop()
        if state.midi_eng.is_playing:
            state.midi_eng.stop()
        # If neither engine was alive but a countdown is in flight, the UI
        # should still know we're 'stopped' so it can reset.
        if not state.sheet_eng.is_playing and not state.midi_eng.is_playing:
            state._emit('playback_state', state='stopped', kind=None)
        return {'ok': True}

    def toggle_pause(self):
        paused = False
        if state.sheet_eng.is_playing:
            paused = state.sheet_eng.toggle_pause()
        elif state.midi_eng.is_playing:
            paused = state.midi_eng.toggle_pause()
        return {'paused': paused}

    def playback_state(self):
        return {
            'sheet_playing': state.sheet_eng.is_playing,
            'midi_playing':  state.midi_eng.is_playing,
            'paused': state.sheet_eng.is_paused or state.midi_eng.is_paused,
        }

    # ── settings ──
    def get_settings(self):
        return dict(state.settings)

    def update_setting(self, key, value):
        state.settings[key] = value
        save_settings(state.settings)
        return dict(state.settings)

    def open_data_folder(self):
        return _open_in_explorer(DATA_DIR)

    def open_midi_folder(self):
        return _open_in_explorer(MIDI_DIR)

    def open_url(self, url):
        """Open a URL in the user's default external browser. Only allows
        a small list of trusted hosts to prevent JS-side URL injection."""
        ALLOWED_HOSTS = {
            'rainbryan.com',
            'www.rainbryan.com',
            'roblox.com',
            'www.roblox.com',
            'github.com',
            'www.github.com',
        }
        try:
            from urllib.parse import urlparse
            parsed = urlparse(url)
            if parsed.scheme not in ('http', 'https'):
                print(f'[bridge] refused non-http URL: {url}')
                return False
            host = (parsed.hostname or '').lower()
            if host not in ALLOWED_HOSTS:
                print(f'[bridge] refused untrusted host: {host}')
                return False
            import webbrowser
            webbrowser.open(url)
            return True
        except Exception as e:
            print(f'[bridge] open_url failed: {e}')
            return False

    def check_for_updates(self):
        """Check if a newer release is available.

        Strategy:
            Hit the GitHub Releases API (the only update source).

        Returns a dict:
            {
              'ok': bool,
              'source': 'github' | None,
              'current': '1.0.1',
              'latest':  '1.0.2'  | None,
              'up_to_date': bool,
              'download_url': str | None,
              'release_url':  str | None,
              'error': str | None,
            }
        """
        current = APP_VERSION
        try:
            current = self.app_info()['version']
        except Exception:
            pass

        result = {
            'ok': False, 'source': None,
            'current': current, 'latest': None,
            'up_to_date': True,
            'download_url': None, 'release_url': None,
            'can_self_update': False,
            'install_mode': _install_mode(),
            'installer_url': None,
            'error': None,
        }

        def remember(src):
            # The trusted download target lives Python-side only.
            asset = src.get('asset_url')
            ok = bool(asset) and _update_host_ok(asset) \
                and not result['up_to_date']
            if not ok or (state.update_info or {}).get('asset_url') != asset:
                state.update_file = None        # stale download
            state.update_info = dict(src, version=result['latest']) \
                if ok else None
            result['can_self_update'] = ok and _can_self_update()

        # Try GitHub first
        gh = _fetch_github_release()
        if gh:
            result['source']  = 'github'
            result['latest']  = gh['version']
            result['release_url'] = gh.get('html_url')
            result['download_url'] = gh.get('download_url') or gh.get('html_url')
            result['up_to_date'] = _version_at_least(current, gh['version'])
            result['installer_url'] = gh.get('installer_url')
            result['ok'] = True
            remember(gh)
            return result

        result['error'] = 'Could not reach GitHub'
        return result

    def download_update(self):
        """Start downloading the update found by the last check. Progress
        arrives as `piano:update_progress` events (downloading → ready |
        error). Uses ONLY the URL remembered Python-side."""
        if not _can_self_update():
            return {'error': 'In-app updates only work in the Windows app. '
                             'Download the new version manually.'}
        info = state.update_info
        if not info:
            return {'error': 'No update available — check again first.'}
        if state.update_file and Path(state.update_file).exists():
            state._emit('update_progress', state='ready',
                        version=info.get('version'))
            return {'ok': True, 'cached': True}
        if state.update_busy:
            return {'ok': True, 'busy': True}
        state.update_busy = True
        threading.Thread(target=_download_update_worker, args=(info,),
                         daemon=True).start()
        return {'ok': True}

    def install_update(self):
        """Swap in the downloaded exe, relaunch it, close this window."""
        f = state.update_file
        if not (_can_self_update() and f and Path(f).exists()):
            return {'error': "The update isn't downloaded yet."}
        # Stop playback cleanly so no key is left held down
        state._cancel_play = True
        state.autoplay = False
        for eng in (state.sheet_eng, state.midi_eng):
            if eng.is_playing:
                eng.stop(wait=True, timeout=1.0)
        try:
            if _install_mode() == 'installed':
                _launch_installer(Path(f))
            else:
                _swap_and_relaunch(Path(f))
        except Exception as e:
            print(f'[update] install failed: {e}')
            return {'error': f'Could not install the update: {e}'}
        state.update_file = None

        def close_soon():
            import time
            time.sleep(0.4)          # let this call return to JS first
            if state.window:
                try:
                    state.window.destroy()
                except Exception as e:
                    print(f'[update] close: {e}')
        threading.Thread(target=close_soon, daemon=True).start()
        return {'ok': True}


api = Api()

# Back-compat: anyone importing `Bridge` still gets the same class
Bridge = Api
