# Clipyzy: free offline video splitter for Android and Windows

Cuts one long video into many short, ready-to-post clips for Reels, Shorts and TikTok.
Free and unlimited, with no account. Everything runs on your own device.

![One long video on the left, three numbered 9:16 clips with text on the right](docs/images/example.png)

## Get the apps

There is no ready-made download, so you build the apps from this code.

### Windows, step by step

1. Install [Node.js](https://nodejs.org/) (18 or newer) and [Git](https://git-scm.com/).
2. Get the code:

   ```bash
   git clone https://github.com/Deveshpuri/clipyzy.git
   cd clipyzy/desktop
   ```

3. Download
   [FFmpeg 7.1.1 essentials](https://github.com/GyanD/codexffmpeg/releases/download/7.1.1/ffmpeg-7.1.1-essentials_build.zip),
   unzip it, and copy `ffmpeg.exe` and `ffprobe.exe` from its `bin` folder into a new folder,
   `clipyzy/desktop/bin`.
4. Start the app:

   ```bash
   npm install
   npm start
   ```

5. Optional: make one `.exe` that needs no Node or FFmpeg to run:

   ```bash
   npm run build
   ```

   It's saved as `desktop/dist/SplitVideo-free.exe`. It isn't code-signed, so on another
   computer Windows may say "Windows protected your PC". Choose **More info**, then
   **Run anyway**.

It listens on `127.0.0.1` only, so nothing leaves your computer.

### Android, step by step

1. Install Node.js 20.19.4 or newer, JDK 17 and the Android SDK (it comes with
   [Android Studio](https://developer.android.com/studio)), and set `ANDROID_HOME` to the SDK
   folder. On Windows, do all of this inside WSL.
2. Get the code and build it. The first build can take 15 minutes or more:

   ```bash
   git clone https://github.com/Deveshpuri/clipyzy.git
   cd clipyzy
   npm install
   npx expo prebuild --platform android --clean
   cd android
   ./gradlew assembleRelease
   ```

3. Copy `app/build/outputs/apk/release/app-release.apk` to your phone and open it. Android asks
   you to allow installs from your file manager the first time.

Without your own signing key the release is signed with the public debug key. See
`plugins/withReleaseSigning.js` to set one up.

## How to use

**Windows**

1. Click **Choose video** and pick a video. It's read where it is, not copied.
2. Set the clip length (fixed or random), the speed, the shape and the text. The preview shows the
   result. Clip lengths are measured after the speed change.
3. To style a text, pick a style, font, size and colours, then drag the text on the preview to
   where you want it.
4. Click **Split video**. Clips go to `C:\SplitVideo` unless you choose another folder.

**Android**

1. **Import:** tap **Choose Video**, or **Browse Files** if it isn't in the gallery.
2. **Split:** choose fixed or random lengths, and the speed if you want to change it.
3. **Format:** choose the shape, background and clip size.
4. **Preview:** add text if you want it, pick its style and drag it into place, then tap the **Split** button. You can leave the app; a
   notification shows progress and the clips are saved to your gallery.

Emojis and Hindi letters can't be drawn on clips yet, so both apps leave them out.

A new text on Android shows for the first few seconds. Turn on **Whole clip** to keep it on
screen.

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
- Speed the video up or slow it down (0.5x to 2x) before it's cut, with the voice kept
  natural or its pitch changed too
- 9:16, 1:1 or original shape, with a blurred background, black bars or crop to fill
- Text on every clip, each with its own timing, and automatic part numbers
- Drag each text into place, with one-tap styles, more than a dozen fonts, size, colours, outline
  and box
- Small size (540 px wide) or full quality
- Hardware encoding where the device has it, with a software fallback
- Runs more clips at once only while that is faster and enough memory stays free
- Android: keeps splitting in the background, with a progress notification
- Clears its own temporary files

## Speed

Tested with a 40-minute 360p video, cut into about 30 clips at 9:16 with a blurred background,
two texts and Small size:

| | Windows `.exe` | Android app |
|---|---|---|
| Device | Laptop, Ryzen 5 5500U | Android phone |
| Time | **2 min 14 s** | **about 11.6 min** |
| Speed | 18x | 3.5x |
| Voice and picture in sync | ✅ Within 19 ms | ✅ Within 10 ms |
| Blur and two texts | ✅ | ✅ |
| Keeps going in the background | ✅ | ✅ With a notification |
| Best for | Long videos | Short videos, or away from the computer |

Sync was measured on three or four clips from each split.

### How long a video takes

Estimates from that test, with the same settings:

| Video length | Windows `.exe` | Android app |
|---|---|---|
| 10 min | about 35 s | about 3 min |
| 30 min | about 1 min 40 s | about 9 min |
| 1 hour | about 3 min 20 s | about 17 min |
| 2 h 41 min | about 9 min | about 47 min |

Full HD video takes about twice as long on the same laptop. Yours will differ with the device
and the video.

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
apps. The steps above use the unmodified FFmpeg 7.1.1 essentials build from
[gyan.dev](https://www.gyan.dev/ffmpeg/builds/), under the GPL v3. Its source code is at
[ffmpeg.org](https://ffmpeg.org/releases/ffmpeg-7.1.1.tar.xz).
