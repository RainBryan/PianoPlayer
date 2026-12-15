<div align="center">

<img src="build/icon.png" width="110" alt="Piano Player icon">

# Piano Player

**Auto-play Roblox piano sheets and MIDI files, right from your desktop.**

[![Latest release](https://img.shields.io/github/v/release/RainBryan/PianoPlayer?label=release&color=4a9eff)](https://github.com/RainBryan/PianoPlayer/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/RainBryan/PianoPlayer/total?label=downloads&color=4a9eff)](https://github.com/RainBryan/PianoPlayer/releases)
[![Windows 10/11](https://img.shields.io/badge/platform-Windows%2010%2F11-0078D4)](#install)
[![Made for Roblox](https://img.shields.io/badge/made%20for-Roblox-4a9eff)](#how-to-use)
[![No tracking](https://img.shields.io/badge/tracking-none-3fbf7f)](#privacy)
[![License](https://img.shields.io/github/license/RainBryan/PianoPlayer?color=3fbf7f)](LICENSE)

Pick a song, press play, click into Roblox, and Piano Player presses the keys for you, in time.<br>
A real Windows app with a one-click installer and automatic updates.<br>No account, no admin rights, no tracking.

[![Download for Windows](https://img.shields.io/badge/Download-for%20Windows-0078D4?style=for-the-badge&logo=windows11&logoColor=white)](https://github.com/RainBryan/PianoPlayer/releases/latest/download/PianoPlayer-Setup.exe)

[Features](#features) · [Screenshots](#screenshots) · [Install](#install) · [How to use](#how-to-use) · [Find songs](#where-to-find-songs) · [Questions](#questions) · [What's new](CHANGELOG.md) · [Privacy](#privacy)

<br>

<img src="docs/screenshots/play.png" width="800" alt="Piano Player playing a MIDI file, with notes falling onto an on-screen keyboard">

</div>

## Features

- **Sheet music:** type or paste Roblox piano sheets (`c d e f g`, `[ceg]` chords) and play them at any BPM
- **MIDI files:** import a `.mid` and it plays with the file's exact timing. It suggests a transpose so the song fits the Roblox piano, and you can change it
- **Musician notation:** holds `=`, fermatas `~`, staccato `.`, rests `-`, tempo changes `(160)`, bar lines `|` and repeats `: … :x3`. See [Sheet notation](#sheet-notation)
- **Expression:** Note Length, Note Spacing, Swing and Human Feel sliders for each sheet song
- **Queue:** line songs up and they play one after another, with a gap you choose between them
- **Compact player:** a small window pinned over Roblox with play, pause, skip and your Up next list. It can switch to it by itself when you click into the game mid-song
- **Watch it play:** notes fall onto an on-screen piano (Waterfall) or slide past a playhead (Roll), with a real keyboard, glowing lights, or both
- **Global hotkeys:** F6 play, F7 pause, F8 stop, working while Roblox is focused. Change them to any key you like
- **Library:** search, filter by Sheet or MIDI, and favorite the songs you play most
- **Make it yours:** System, Dark or Light theme, blue, green, red, pink or any custom accent color, and a Reduce motion switch
- **Always on top:** pin the window above Roblox with one click
- **Real installer:** Start menu and desktop shortcuts, an uninstaller in Windows Settings, and no admin rights needed
- **One-click updates:** when a new version is out, press **Update & Restart** and it installs itself and reopens
- **Private:** no accounts, no ads, no tracking. Your songs stay on your PC

## Screenshots

The compact player over Roblox, and Settings:

<img src="docs/screenshots/compact.png" height="340" alt="The compact player with a song playing and three songs up next">&nbsp;&nbsp;
<img src="docs/screenshots/settings.png" height="340" alt="The Settings window on the Appearance page">

Writing a sheet, and lining up a queue (light theme):

| Edit | Queue |
| --- | --- |
| ![The Edit tab with a sheet in musician notation and the expression sliders](docs/screenshots/edit.png) | ![The Queue tab with three songs up next](docs/screenshots/queue.png) |

<sub>Screenshots use sample songs.</sub>

## Install

1. Download **[`PianoPlayer-Setup.exe`](https://github.com/RainBryan/PianoPlayer/releases/latest/download/PianoPlayer-Setup.exe)** from the [latest release](../../releases/latest).
2. Run it, choose whether you want a desktop shortcut, and press **Install**. No admin rights needed.
3. Piano Player opens when it's done. Next time, open it from the Start menu or the desktop shortcut.

Windows may show "Windows protected your PC" because the installer isn't code-signed. Select **More info**, then **Run anyway**.

Needs Windows 10 or 11 (64-bit). Piano Player installs into your user folder (`%LOCALAPPDATA%\Programs\Piano Player`), so it never asks for admin.

**To uninstall,** go to Windows Settings → Apps → Installed apps → Piano Player → Uninstall. It asks whether to also delete your songs and settings; choose No to keep them.

**Rather not install anything?** Download the portable **`PianoPlayer.exe`** from the same release instead, put it anywhere and double-click it. It updates itself too.

### Updating

Piano Player checks GitHub for a new version each time it opens. When there is one, an **Update** button shows in the title bar: click it, then **Update & Restart**. It downloads the update, checks its fingerprint against GitHub, installs it in the background and reopens. It never downloads anything until you click.

If you use the portable exe from a folder Windows won't let it write to (like Program Files), you get a **Download Manually** button instead.

> **Coming from an older version?** Your songs and settings carry over. If you're on v2.0.0, **Update & Restart** updates your portable exe; to switch to the installed app, run `PianoPlayer-Setup.exe` once (Settings → Updates & About has a link). On v1, download the installer yourself this one time.

See [what's new](CHANGELOG.md) in each version.

## How to use

### Your first song

1. Pick a song in the library on the left, or press **New Song** to paste a sheet, or **Import MIDI** to add a `.mid` file.
2. Press **Play** (or **F6**). A short countdown starts.
3. During the countdown, click into Roblox and walk up to the piano so the game has your keyboard.
4. Piano Player plays the song. Press **F7** to pause and **F8** to stop, even while Roblox is focused.

### The three tabs

- **Play:** the song you picked, the falling notes, and Waterfall / Roll and Piano / Glow / Both buttons to change how they look.
- **Edit:** the song's name, BPM and sheet. Turn on **Musician Notation** to use the symbols below. MIDI songs have a Transpose slider here instead.
- **Queue:** add songs with **+**, reorder them with the arrows, set the **Gap** between songs, then press **Start Queue**. While a queue plays, the ⏭ button in the bottom bar skips to the next song.

### Compact player

Press the ⤡ button in the title bar to shrink Piano Player into a small window that stays on top of Roblox. It shows the song, the falling notes, ⏮ ⏹ ⏯ ⏭, and two tabs: **Up next** (reorder or remove queued songs) and **Songs** (add any song with **+**).

With **Compact player while playing** on (Settings → Window & Playback, on by default), it switches to the compact player by itself when you click into Roblox while a song is playing or counting down. It never switches back on its own: press ⤢ to go back to the full window, right where it was.

### Settings and Help

The ⚙ button opens Settings, and the **?** button opens Help, in the same window. Press **Esc** or ✕ to close it.

| Section | What's in it |
| --- | --- |
| Appearance | Theme, accent color, Reduce motion |
| Visualizer | Waterfall or Roll, keyboard style, key labels |
| Window & Playback | Always on top, countdown, Compact player while playing |
| Hotkeys | Change the Play, Pause and Stop keys |
| Storage | Open the folders your songs and MIDI files are saved in |
| Updates & About | Check for updates, Update & Restart, version |

### Hotkeys

| Default | Action |
| --- | --- |
| `F6` | Play / Resume |
| `F7` | Pause / Resume |
| `F8` | Stop |
| `Space` | Play / Pause, while Piano Player is focused |

F6, F7 and F8 work anywhere, including inside Roblox. To change one, go to **Settings → Hotkeys**, click **Change** and press the new key. It takes effect right away.

### Sheet notation

Every character in a sheet is a key to press. Turn on **Musician Notation** in the Edit tab to also use these:

| Symbol | Meaning | Example |
| --- | --- | --- |
| `c d e` | Single notes, one after another | `c d e f g` |
| `[ceg]` | Chord: keys pressed together | `[ceg] [dfa]` |
| `-` | Rest: one beat per dash | `c - d --- e` |
| `=` | Hold: the note keeps ringing under the next notes | `c== d e f` |
| `~` | Fermata: the song waits while the note is held | `c d e~~ f` |
| `.` | Staccato: a very short press | `c. d. e. f.` |
| `(160)` | Tempo change to 160 BPM, mid-song | `c d (240) e f` |
| `\|` | Bar line, just to make the sheet easier to read | `c d e f \| g a b c` |
| `: … :x3` | Repeat the part between the colons 3 times | `: c d e f :x3` |

### Fine-tuning a sheet

The Expression sliders in the Edit tab change how a sheet song plays:

- **Note Length:** how long each key is held
- **Note Spacing:** how much time sits between notes
- **Swing:** makes notes alternate long and short, for a swung feel
- **Human Feel:** adds small timing differences and the odd skipped note, so it sounds less robotic

MIDI songs ignore these, the BPM included: they always play exactly as the file is written. Only **Transpose** applies, moving every note up or down by semitones.

## Where to find songs

Copy any sheet straight into Piano Player with **New Song**, or download a MIDI file and add it with **Import MIDI**.

| Sheets | |
| --- | --- |
| [Play Piano Sheets](https://playpianosheets.com/) | Huge library, formatted for copy and paste |
| [VPSheet](https://vpsheet.com/) | Modern sheet browser with search and difficulty tags |
| [Virtual Piano](https://virtualpiano.net/music-sheets/) | The classic Virtual Piano sheet archive |
| [PianoBlox](https://pianoblox.com/) | Free Roblox piano sheets with chords like `[ceg]`, several difficulty levels, and a practice mode in the browser |

| MIDI files | |
| --- | --- |
| [Yaron Music](https://sites.google.com/view/yaronmusic/home) | Curated MIDI collection |
| [Online Sequencer](https://onlinesequencer.net/sequences) | Community-made sequences you can export to MIDI |
| [Midiano](https://midiano.com/songs/) | Anime, game and pop MIDI files |
| [BitMidi](https://bitmidi.com/) | Huge searchable MIDI archive |

<sub>These are third-party sites I don't run, so quality and content vary. PianoBlox was [suggested by a user](https://github.com/RainBryan/PianoPlayer/issues/1). Know a great source I missed? [Let me know](../../issues/new).</sub>

## Questions

**Nothing happens in Roblox when a song plays.** Roblox has to be the focused window: click into the game during the countdown. If you run Roblox as administrator, run Piano Player as administrator too, because Windows blocks key presses from a normal app to an administrator one.

**F6, F7 or F8 don't do anything.** Another app may already be using that key. Pick a different one in **Settings → Hotkeys**.

**Wrong notes play.** Piano Player presses keys by their position on a US keyboard. If you use a different keyboard layout, switch Windows to English (US) while you play.

**The compact player keeps popping up.** Turn off **Compact player while playing** in **Settings → Window & Playback**. The ⤡ button still works whenever you want it.

**My antivirus flags Piano Player.** That's a false positive that's common for unsigned apps packaged with PyInstaller. The installed version gets flagged less often than the portable exe. The full source is in this repo, and you can [build the .exe yourself](#building-from-source).

**Where are my songs saved?** In the `PianoPlayer` folder in your user folder (`C:\Users\<you>\PianoPlayer`), whichever version you use: `songs.json`, `settings.json`, and a `midi` folder for imported files. **Settings → Storage** opens it. Copy that folder to back up your songs or move them to another PC.

**Is this against Roblox's rules?** Piano Player only sends normal key presses, the same keys you'd press yourself. It doesn't read game memory, change the Roblox client, or automate anything else in the game. It's like using a macro keyboard. **Use it at your own discretion.**

**Is there a Mac version?** Not yet. Early macOS support is in the source, but it isn't working fully, so there's no Mac download. See [macOS (experimental)](#macos-experimental) if you want to try it.

**Something isn't working.** Please [open an issue](../../issues/new) or message me on Discord. Tell me your Windows version and what you were doing when it happened.

## Privacy

Piano Player runs on your PC. It has no accounts, ads, analytics or tracking. The only thing it connects to is GitHub: once when it opens, to check for a new version, and to download an update when you press **Update & Restart**. Your songs and settings are saved only in the `PianoPlayer` folder in your user folder.

## Building from source

Requirements: Windows 10 or 11, Python 3.10+, and [Inno Setup 6](https://jrsoftware.org/isinfo.php) for the installer (`winget install JRSoftware.InnoSetup`).

```powershell
git clone https://github.com/RainBryan/PianoPlayer.git
cd PianoPlayer
pip install -r requirements.txt
python app.py              # run the app
build\build.bat            # build dist\PianoPlayer-Setup.exe and the portable dist\PianoPlayer.exe
```

The interface is plain HTML, CSS and JavaScript in `ui/`, with no build step. The Python side is in `bridge.py` and `core/`.

### macOS (experimental)

macOS support is in progress. It runs, but it isn't fully working yet.

```sh
pip3 install -r requirements.txt
python3 app.py                       # run it
chmod +x build/build_mac.sh
./build/build_mac.sh                 # or build dist/PianoPlayer.app
```

On first launch, give the app (or Terminal, if you run it from source) **Accessibility** permission in System Settings → Privacy & Security, so it can send key presses. Some macOS versions also need **Input Monitoring** for the hotkeys. The app asks for this when it starts. Builds are unsigned, so right-click → **Open** the first time to get past Gatekeeper.

## Credits

Made by **[RainBryan](https://rainbryan.com)** · [@RainBryan192](https://www.roblox.com/users/559231096/profile) on Roblox

Made using Claude AI. Thank you for your support!

## License

[MIT](LICENSE)
