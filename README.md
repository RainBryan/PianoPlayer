# Piano Player

Roblox piano automation. Drop in a sheet or MIDI file, hit play.

![Piano Player](screenshot.png)

---

## Download

Grab the latest **`PianoPlayer.exe`** from the [Releases page](https://github.com/RainBryan/PianoPlayer/releases/latest).

Run it once — that's it. No installer, no console window, no Python required.

You can also get it from [rainbryan.com](https://rainbryan.com).

> **Windows SmartScreen warning:** Since the .exe is unsigned, Windows may
> warn you the first time you run it. Click **More info → Run anyway**.

---

## What it does

- Plays **sheet notation** (like `c d e f g` or `[ceg]` chords) at any BPM
- Plays **MIDI files** with their original timing — drag in a `.mid`, it transposes to fit the Roblox piano automatically
- **Queue songs** to play one after another
- **Favorites** so your best songs are always one click away
- Built-in **note expression**: hold notes, fermatas, staccato, swing, BPM changes mid-song
- **Configurable global hotkeys** that work while Roblox is focused

## Hotkeys

| Default | Action |
| ------- | ------ |
| `F6` | Play / Resume |
| `F7` | Pause / Resume |
| `F8` | Stop |

All three can be changed in **Settings → Hotkeys** — click Change, press the
new key. Takes effect instantly.

## Is this against Roblox TOS?

Piano Player only sends standard keyboard input — the exact same keys you'd
press yourself. It does not read game memory, modify the client, or
automate anything inside Roblox. It's equivalent to using a macro keyboard
or having a friend type for you. **Use at your own discretion.**

---

## Running from source

```sh
git clone https://github.com/RainBryan/PianoPlayer.git
cd PianoPlayer
pip install -r requirements.txt
python app.py
```

Tested on Python 3.10+. Windows 10/11 are the primary targets.

## Building the .exe yourself

```sh
build\build.bat
```

Produces `dist/PianoPlayer.exe` (single file).

## macOS (experimental)

Early macOS support is in progress — it runs, but isn't polished yet.
Expect rough edges. If you want to try it anyway, build from source:

```sh
pip3 install -r requirements.txt
chmod +x build/build_mac.sh
./build/build_mac.sh        # → dist/PianoPlayer.app
```

Or run directly with `python3 app.py`.

**Required permissions (first launch):**
1. **Accessibility** — so the app can send keystrokes to Roblox.
   System Settings → Privacy & Security → Accessibility → enable the app
   that launched it (Terminal, or Python if running from source).
2. **Input Monitoring** — some macOS versions also require this for the
   global hotkeys.

The app checks the permission at startup and pops the system dialog if
it's missing. Since builds are unsigned, right-click → **Open** the first
time to get past Gatekeeper.

---

## Known Bugs/Errors/Issues

- `PianoPlayer.exe` gets flagged by some antivirus software — this is a
  false positive common to unsigned PyInstaller apps. See the SmartScreen
  note above.
- macOS support is experimental and not fully working yet.

For any other bugs, errors, or issues, please report them to me via
Discord or GitHub.

Thank you for your support!

---

## Credits

Made by **[RainBryan](https://rainbryan.com)** · [@RainBryan192](https://www.roblox.com/users/559231096/profile) on Roblox

Made using Claude AI

## License

[See LICENSE](LICENSE)
