const { withAppBuildGradle } = require('@expo/config-plugins');

/**
 * Signs release builds with the real Clipyzy keystore instead of the debug one.
 *
 * The generated `android/app/build.gradle` ships with `release { signingConfig
 * signingConfigs.debug }` and a comment telling you to fix it. That debug keystore is
 * the standard Android one — byte-identical on every machine, publicly distributed with
 * the SDK — so it can never be a real app identity: anyone can sign an APK with the
 * same package name and the same key. It also blocks Play Store publishing, and Google
 * Sign-In authenticates by package + SHA-1, so it would have meant registering a public
 * key as our identity.
 *
 * This has to be a plugin rather than an edit: `expo prebuild --clean` regenerates the
 * whole `android/` directory on every build, so a hand edit lasts exactly one build.
 *
 * **Where the credentials live.** The keystore path and passwords are read from Gradle
 * properties, set in `~/.gradle/gradle.properties` on the build machine — outside the
 * repo, outside the generated project, and outside anything git can see. Nothing secret
 * appears in this file or in the APK's build inputs.
 *
 *   CLIPYZY_STORE_FILE=/path/to/release.keystore
 *   CLIPYZY_STORE_PASSWORD=…
 *   CLIPYZY_KEY_ALIAS=clipyzy
 *   CLIPYZY_KEY_PASSWORD=…
 *
 * When those properties are absent the build falls back to debug signing and says so,
 * rather than failing. A fresh clone should still be able to produce a runnable APK;
 * only the machine that ships builds needs the real key.
 */
const MARKER = '// @generated withReleaseSigning';

const SIGNING_CONFIG = `
    ${MARKER}
    release {
      if (project.hasProperty('CLIPYZY_STORE_FILE')) {
        storeFile file(CLIPYZY_STORE_FILE)
        storePassword CLIPYZY_STORE_PASSWORD
        keyAlias CLIPYZY_KEY_ALIAS
        keyPassword CLIPYZY_KEY_PASSWORD
      }
    }`;

function withReleaseSigning(config) {
  return withAppBuildGradle(config, (mod) => {
    if (mod.modResults.language !== 'groovy') {
      throw new Error('withReleaseSigning expects a Groovy app/build.gradle');
    }
    if (mod.modResults.contents.includes(MARKER)) return mod;

    let contents = mod.modResults.contents;

    // Add a `release` signing config alongside the existing `debug` one.
    const anchor = `    signingConfigs {`;
    if (!contents.includes(anchor)) {
      throw new Error('withReleaseSigning could not find the signingConfigs block');
    }
    contents = contents.replace(anchor, anchor + SIGNING_CONFIG);

    // Point the release build type at it — but only when the key is actually
    // configured, so a machine without it still builds a debug-signed APK.
    //
    // Anchored on the template's own comment, not the bare `signingConfig
    // signingConfigs.debug` line: that line appears in BOTH buildTypes at the same
    // indentation, and replacing the first would rewrite the debug build instead of
    // the release one — silently leaving releases signed with the public key, which is
    // the exact bug this plugin exists to fix.
    const releaseSigning = `            // Caution! In production, you need to generate your own keystore file.
            // see https://reactnative.dev/docs/signed-apk-android.
            signingConfig signingConfigs.debug`;
    const count = contents.split(releaseSigning).length - 1;
    if (count !== 1) {
      // The upstream template changed. Failing loudly beats silently shipping a
      // release signed with a key anyone can reproduce.
      throw new Error(
        `withReleaseSigning expected exactly one release signingConfig block, found ${count}`
      );
    }
    contents = contents.replace(
      releaseSigning,
      `            signingConfig project.hasProperty('CLIPYZY_STORE_FILE')
                ? signingConfigs.release
                : signingConfigs.debug
            if (!project.hasProperty('CLIPYZY_STORE_FILE')) {
              logger.warn('WARNING: signing release with the PUBLIC debug key — set CLIPYZY_STORE_FILE in ~/.gradle/gradle.properties')
            }`
    );

    mod.modResults.contents = contents;
    return mod;
  });
}

module.exports = withReleaseSigning;
