"""
PianoPlayer / app.py
─────────────────────────────────────────────────────────────────────────
Application entry point. Spawns a borderless pywebview window that hosts
the HTML/CSS/JS UI, and starts a global hotkey listener (F6 play /
F7 pause / F8 stop).

Run with:
    python app.py

Packaged with PyInstaller:
    pyinstaller build/PianoPlayer.spec
"""

from __future__ import annotations
import sys
import os
import threading
from pathlib import Path

# ── Make `core` importable whether we're running from source or a frozen exe ─
APP_DIR = Path(__file__).resolve().parent
if str(APP_DIR) not in sys.path:
    sys.path.insert(0, str(APP_DIR))

# When frozen by PyInstaller, the UI files live inside _MEIPASS
if getattr(sys, 'frozen', False):
    BUNDLE_DIR = Path(sys._MEIPASS)
else:
    BUNDLE_DIR = APP_DIR

UI_DIR = BUNDLE_DIR / 'ui'
ENTRY  = UI_DIR / 'index.html'

import webview

from bridge import api, state


# ─────────────────────────────────────────────────────────────────────────────
#  Global hotkeys — configurable via Settings (defaults F6/F7/F8)
# ─────────────────────────────────────────────────────────────────────────────
def _key_to_name(key, pkb):
    """Canonical name for a pressed key: 'F6' for function/special keys,
    lowercase char for regular keys, or None if unidentifiable."""
    try:
        if isinstance(key, pkb.Key):
            return key.name.upper()          # 'f6' -> 'F6', 'space' -> 'SPACE'
        ch = getattr(key, 'char', None)
        if ch:
            return ch.lower()
    except Exception:
        pass
    return None


def start_hotkeys():
    """Listen globally for the configured play/pause/stop hotkeys.
    Reads settings on every keypress, so changes apply instantly with
    no listener re-registration."""
    try:
        from pynput import keyboard as pkb
    except ImportError:
        print('[app] pynput unavailable — hotkeys disabled')
        return

    def on_press(key):
        try:
            name = _key_to_name(key, pkb)
            if not name:
                return
            s = state.settings
            play_k  = str(s.get('play_hotkey',  'F6')).strip()
            pause_k = str(s.get('pause_hotkey', 'F7')).strip()
            stop_k  = str(s.get('stop_hotkey',  'F8')).strip()
            # Case-insensitive for single chars, exact for named keys
            def match(want):
                return name == want or name.lower() == want.lower()

            if match(play_k):
                # Playing → no-op; paused → resume; idle → start selected
                if state.sheet_eng.is_playing or state.midi_eng.is_playing:
                    if state.sheet_eng.is_paused or state.midi_eng.is_paused:
                        api.toggle_pause()
                else:
                    idx = state.selected
                    if idx >= 0:
                        api.play(idx)
            elif match(pause_k):
                api.toggle_pause()
            elif match(stop_k):
                api.stop()
        except Exception as e:
            print(f'[hotkey] {e}')

    listener = pkb.Listener(on_press=on_press, daemon=True)
    listener.start()


# ─────────────────────────────────────────────────────────────────────────────
#  macOS Accessibility check
# ─────────────────────────────────────────────────────────────────────────────
def check_mac_permissions():
    """On macOS, simulated keystrokes are silently discarded unless the
    launching process (Terminal / Python) has Accessibility permission.
    This asks the OS directly and — if not granted — pops the system
    dialog that adds the correct app to the Accessibility list."""
    if sys.platform != 'darwin':
        return True
    try:
        from ApplicationServices import (
            AXIsProcessTrustedWithOptions, kAXTrustedCheckOptionPrompt)
        trusted = AXIsProcessTrustedWithOptions(
            {kAXTrustedCheckOptionPrompt: True})
        if trusted:
            print('[app] macOS Accessibility: GRANTED — keystrokes will work')
        else:
            print('=' * 62)
            print('[app] macOS Accessibility: NOT GRANTED')
            print('  Playback will appear to run but NO KEYS will be sent.')
            print('  A system dialog should have just appeared — approve it,')
            print('  or go to: System Settings > Privacy & Security >')
            print('  Accessibility, and enable the app shown there')
            print('  (Terminal, iTerm, or Python — whichever launched this).')
            print('  Then FULLY QUIT that app (Cmd+Q) and relaunch.')
            print('=' * 62)
        return bool(trusted)
    except Exception as e:
        print(f'[app] could not query Accessibility status: {e}')
        return True   # don't block startup on the check itself


# ─────────────────────────────────────────────────────────────────────────────
#  Window setup
# ─────────────────────────────────────────────────────────────────────────────
def main():
    check_mac_permissions()
    start_hotkeys()

    # pywebview window.
    # easy_drag=False — we implement drag ourselves so only the titlebar
    # is draggable (easy_drag=True makes the whole window draggable,
    # which breaks click interactions).
    window = webview.create_window(
        title='Piano Player',
        url=str(ENTRY),
        js_api=api,
        width=1180,
        height=780,
        min_size=(960, 640),
        frameless=True,
        easy_drag=False,
        background_color='#0a0a0c',
        resizable=True,
        confirm_close=False,
        text_select=True,
    )
    state.window = window

    debug = os.environ.get('PIANOPLAYER_DEBUG') == '1'

    # Block until the window closes. Keep things simple: no http_server
    # (file:// works fine with our small UI footprint).
    webview.start(
        debug=debug,
        gui=None,
    )


if __name__ == '__main__':
    main()
