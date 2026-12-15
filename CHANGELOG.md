# What's new

## 2.1.0

Piano Player is now a real Windows app.

### New

- **Installer:** `PianoPlayer-Setup.exe` installs Piano Player with a Start menu shortcut, an optional desktop shortcut, and an uninstaller in Windows Settings → Apps. It installs into your user folder, so it never asks for admin
- **Updates install by themselves:** in the installed app, **Update & Restart** downloads the new installer, checks its fingerprint against GitHub, installs it in the background and reopens Piano Player
- **Uninstall keeps your songs** unless you choose to delete them
- Settings → Updates & About shows whether you're on the installed or portable version, and links portable users to the installer

### Still here

- The portable `PianoPlayer.exe` is still in every release, and still updates itself with one click


## 2.0.0

A redesign of the whole app. Everything from v1 is still here and works the same way.

### New

- **Compact player:** a small window pinned over Roblox with play, pause, restart, skip and your Up next list. Add songs to the queue from its Songs tab
- **Switches to compact by itself** when you click into Roblox while a song is playing or counting down. Turn this off in Settings → Window & Playback
- **Settings and Help in one window:** ⚙ and ? open the same window, with sections on the left. Esc closes it
- **Simpler layout:** three tabs, Play, Edit and Queue, in the title bar
- **Queue from the library:** a + button on each song adds it to the queue
- The window can now be made smaller (820 × 540)

### Changed

- Updates are checked on GitHub only
- Fresh look for every page, in both dark and light themes

### Updating from v1

v1 tells you that v2 is out, but you need to download v2 from the [latest release](https://github.com/RainBryan/PianoPlayer/releases/latest) yourself this one time. Your songs and settings carry over. From v2 on, **Update & Restart** installs new versions for you.

## 1.1.0

### New

- **Configurable hotkeys:** change the Play, Pause and Stop keys in Settings → Hotkeys. Click Change and press the new key; no restart needed

### Fixed

- Repeated notes always play now. In legato MIDI files, a note that restarted the instant it ended could be swallowed. Each key now lifts just before it's pressed again, including shifted keys (`h` and `H`, `8` and `*`)
- Pausing and then stopping a song no longer breaks the next play
- The piano roll carries on correctly after pause and resume, and pausing mid-note no longer skips notes
- The progress bar, counters and sheet highlighting reset properly on stop
- The library scrolls properly with long song lists
- Deleting a song no longer mixes up the queue
- Skip-next keeps the queue playing
- The app's own dialogs replace the browser's pop-ups

### Experimental

- Early macOS groundwork in the source (key handling, permission check, build script). No Mac download yet
