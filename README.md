# Clipyzy: free offline video splitter for Android and Windows

Cuts one long video into many short, ready-to-post clips. Free, unlimited and offline:
everything runs on your own device.

- **Android app**: splits in the background, with a progress notification.
- **Windows app**: a single `.exe` that opens in its own window.

## Features

- Fixed or random clip lengths
- 9:16, 1:1 or original shape, with a blurred background, black bars or crop to fill
- Text on every clip, each with its own timing, and automatic part numbers
- Small size (540 px wide) or full quality
- Hardware encoding where the device has it, with a software fallback
- Runs more clips at once only while that is faster and enough memory stays free
- Clears its own temporary files

## Layout

```
src/       Android app (Expo / React Native)
modules/   Android foreground service (Kotlin)
plugins/   Expo config plugins: FFmpeg build, release signing
shared/    Code both apps use: split lengths, text, sizes, speed tuning
desktop/   Windows app (Node, no runtime dependencies)
```

## Android

Needs Node, JDK 17 and the Android SDK. On Windows, build inside WSL.

```bash
npm install
npx expo prebuild --platform android --clean
cd android
./gradlew assembleRelease
```

Without your own signing key the release is signed with the public debug key. See
`plugins/withReleaseSigning.js` to set one up.

## Windows

Put `ffmpeg.exe` and `ffprobe.exe` in `desktop/bin/` first. They are not in this repository.

```bash
cd desktop
npm install
npm start        # run from source
npm run build    # make dist/SplitVideo-free.exe
```

It listens on `127.0.0.1` only, so nothing leaves your computer.

## Licences

The code is under the MIT License, see `LICENSE`. You can use, change and share it.

Fonts are under the SIL Open Font License, see `assets/fonts/OFL.txt`. The apps use FFmpeg
builds that include GPL parts, so follow the GPL if you distribute built apps.
