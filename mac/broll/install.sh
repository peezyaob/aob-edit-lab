#!/bin/sh
# Builds AOB B-roll on his Mac. `sh install.sh` builds it and asks for Photos access; `sh install.sh daily` also turns on the daily check. `sh install.sh off` takes it all away.
set -e
cd "$(dirname "$0")"; APP="$HOME/Applications/AOB B-roll.app"; JOB="$HOME/Library/LaunchAgents/com.aobcg.broll.plist"; DATA="$HOME/Library/Application Support/AOB B-roll"
if [ "$1" = off ]; then launchctl bootout "gui/$(id -u)" "$JOB" 2>/dev/null || true; rm -rf "$APP" "$JOB" "$DATA"; echo "AOB B-roll is gone. Your photos were never changed."; exit; fi
command -v swiftc >/dev/null || { echo "This Mac needs Apple's Command Line Tools first: xcode-select --install"; exit 1; }
mkdir -p "$APP/Contents/MacOS" "$DATA"; chmod 700 "$DATA"
cat > "$APP/Contents/Info.plist" <<P
<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>CFBundleIdentifier</key><string>com.aobcg.broll</string><key>CFBundleName</key><string>AOB B-roll</string><key>CFBundleExecutable</key><string>broll</string><key>CFBundlePackageType</key><string>APPL</string><key>CFBundleShortVersionString</key><string>1.0</string><key>LSUIElement</key><true/>
<key>NSPhotoLibraryUsageDescription</key><string>Finds the videos you filmed, so the Edit Lab can sort them as B-roll. It never changes your photos.</string></dict></plist>
P
swiftc -O -o "$APP/Contents/MacOS/broll" main.swift -lsqlite3; codesign --force --sign - "$APP"
[ "$1" = daily ] || { echo "Built. Open it once with --ask to allow Photos."; exit; }
mkdir -p "$(dirname "$JOB")"
cat > "$JOB" <<P
<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>Label</key><string>com.aobcg.broll</string><key>ProgramArguments</key><array><string>$APP/Contents/MacOS/broll</string></array>
<key>StartCalendarInterval</key><dict><key>Hour</key><integer>9</integer><key>Minute</key><integer>30</integer></dict><key>ProcessType</key><string>Background</string><key>StandardOutPath</key><string>$DATA/log.txt</string><key>StandardErrorPath</key><string>$DATA/log.txt</string></dict></plist>
P
launchctl bootout "gui/$(id -u)" "$JOB" 2>/dev/null || true; launchctl bootstrap "gui/$(id -u)" "$JOB"; echo "On. It checks every day at 9:30 AM, or when the Mac next wakes."
