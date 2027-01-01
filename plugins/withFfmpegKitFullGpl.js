const { withProjectBuildGradle } = require('@expo/config-plugins');

/**
 * The `@apescoding/ffmpeg-kit-react-native` wrapper (a maintained fork of the
 * now-archived `ffmpeg-kit-react-native`) requests `com.arthenica:ffmpeg-kit-https`
 * from Maven Central by default. Arthenica pulled every `com.arthenica:ffmpeg-kit-*`
 * artifact from Maven Central, so that coordinate 404s.
 *
 * This plugin redirects that exact request, at the Gradle dependency-resolution
 * level, to the community-republished full-GPL AAR (libx264 + filter_complex)
 * that IS live on Maven Central: `com.antonkarpenko:ffmpeg-kit-full-gpl:2.2.1`.
 *
 * Runs on every `expo prebuild` — the marker comment makes it idempotent.
 */
const MARKER = '// @generated withFfmpegKitFullGpl';

const SUBSTITUTION_BLOCK = `
${MARKER}
allprojects {
  configurations.all {
    resolutionStrategy.dependencySubstitution {
      substitute(module('com.arthenica:ffmpeg-kit-https'))
        .using(module('com.antonkarpenko:ffmpeg-kit-full-gpl:2.2.1'))
        .because('com.arthenica:ffmpeg-kit-* was pulled from Maven Central; redirect to the full-gpl republish')
    }
  }
}
`;

function withFfmpegKitFullGpl(config) {
  return withProjectBuildGradle(config, (config) => {
    if (config.modResults.language !== 'groovy') {
      throw new Error('withFfmpegKitFullGpl only supports Groovy project build.gradle files');
    }

    if (!config.modResults.contents.includes(MARKER)) {
      config.modResults.contents += SUBSTITUTION_BLOCK;
    }

    return config;
  });
}

module.exports = withFfmpegKitFullGpl;
