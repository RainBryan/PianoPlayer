#!/bin/bash
# ─────────────────────────────────────────────────────────────────────────
# Piano Player · macOS build
#
# Produces dist/PianoPlayer.app — double-clickable, no Terminal window.
#
# Run from the project root:
#     chmod +x build/build_mac.sh
#     ./build/build_mac.sh
#
# Requirements:  python3 with pip;  `pip3 install -r requirements.txt pyinstaller`
#
# First launch on each Mac: grant Accessibility permission so the app can
# send keystrokes (System Settings → Privacy & Security → Accessibility →
# enable Piano Player). Some macOS versions also require Input Monitoring
# for the global hotkeys.
# ─────────────────────────────────────────────────────────────────────────
set -euo pipefail
cd "$(dirname "$0")/.."

echo "── Cleaning previous build ──"
rm -rf build/pyi-work dist/PianoPlayer dist/PianoPlayer.app

echo "── Running PyInstaller ──"
python3 -m PyInstaller \
    --name PianoPlayer \
    --windowed \
    --noconfirm \
    --icon build/icon.icns \
    --add-data "ui/index.html:ui" \
    --add-data "ui/styles.css:ui" \
    --add-data "ui/app.js:ui" \
    --add-data "ui/rain-logo.png:ui" \
    --osx-bundle-identifier "com.rainbryan.pianoplayer" \
    --workpath build/pyi-work \
    --distpath dist \
    app.py

echo ""
echo "✓ Built dist/PianoPlayer.app"
echo ""
echo "To ship it, zip the bundle:"
echo "    cd dist && zip -r PianoPlayer-mac.zip PianoPlayer.app"
echo ""
echo "Note: the app is unsigned. Users must right-click → Open the first"
echo "time (Gatekeeper), then grant Accessibility permission when prompted."
