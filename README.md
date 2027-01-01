# Clipyzy: free offline video splitter for Android and Windows

Cuts one long video into many short, ready-to-post clips for Reels, Shorts and TikTok.
Free and unlimited, with no account. Everything runs on your own device.

![One long video on the left, three numbered 9:16 clips with text on the right](docs/images/example.png)

## Download

**Windows:** get `SplitVideo-free.exe` from
[Releases](https://github.com/Deveshpuri/clipyzy/releases), then double-click it. Nothing to
install, and FFmpeg is included.

The app isn't code-signed, so Windows may show a "Windows protected your PC" message the first
time. Choose **More info**, then **Run anyway**, or build it yourself with the steps below.

**Android:** build it from source with the steps below.

## Example

A 2:30 video, cut into random lengths of 15 to 25 seconds:

| Setting | Value |
|---|---|
| Split | Random, 15 to 25 s |
| Shape | 9:16 with a blurred background |
| Text 1 | `Watch till the end` with the part number, for 15 s |
| Text 2 | `@clipyzy`, for the whole clip |
| Size | Small |

Result: 7 clips in 17 seconds on a Ryzen 5 5500U laptop, named `deep_zoom_part1.mp4` to
`deep_zoom_part7.mp4`.

## Screenshots

### Windows

![Settings with a live preview: split, format and text](docs/images/windows.png)

Watch each part as it's made. Click a finished part to play it.

![A split in progress, and the same split finished](docs/images/splitting.png)

### Android

![The Import and Format screens](docs/images/android.png)

## Features

- Fixed or random clip lengths
- 9:16, 1:1 or original shape, with a blurred background, black bars or crop to fill
- Text on every clip, each with its own timing, and automatic part numbers
- Small size (540 px wide) or full quality
- Hardware encoding where the device has it, with a software fallback
- Runs more clips at once only while that is faster and enough memory stays free
- Android: keeps splitting in the background, with a progress notification
- Clears its own temporary files

## Speed

A 40-minute 360p video, cut into about 30 clips at 9:16 with a blurred background, two texts
and Small size:

| Device | Time | Speed |
|---|---|---|
| Laptop, Ryzen 5 5500U | 2 min 14 s | 18x |
| Android phone | about 11.6 min | 3.5x |

Yours will differ with the device and the video.

## Build it yourself

### Windows

Needs Node. Put `ffmpeg.exe` and `ffprobe.exe` in `desktop/bin/` first; they are not in this
repository.

```bash
cd desktop
npm install
npm start        # run from source
npm run build    # make dist/SplitVideo-free.exe
```

It listens on `127.0.0.1` only, so nothing leaves your computer.

### Android

Needs Node, JDK 17 and the Android SDK. On Windows, build inside WSL.

```bash
npm install
npx expo prebuild --platform android --clean
cd android
./gradlew assembleRelease
```

Without your own signing key the release is signed with the public debug key. See
`plugins/withReleaseSigning.js` to set one up.

## Layout

```
src/       Android app (Expo / React Native)
modules/   Android foreground service (Kotlin)
plugins/   Expo config plugins: FFmpeg build, release signing
shared/    Code both apps use: split lengths, text, sizes, speed tuning
desktop/   Windows app (Node, no runtime dependencies)
```

## Licences

The code is under the MIT License, see `LICENSE`. You can use, change and share it.

Fonts are under the SIL Open Font License, see `assets/fonts/OFL.txt`.

The apps use FFmpeg builds that include GPL parts, so follow the GPL if you distribute built
apps. The Windows download includes the unmodified FFmpeg 7.1.1 essentials build from
[gyan.dev](https://www.gyan.dev/ffmpeg/builds/), under the GPL v3. Its source code is at
[ffmpeg.org](https://ffmpeg.org/releases/ffmpeg-7.1.1.tar.xz).
