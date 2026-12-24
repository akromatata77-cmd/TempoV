const { withAndroidManifest } = require('@expo/config-plugins');

module.exports = function withTempoVNetwork(config) {
  return withAndroidManifest(config, (modConfig) => {
    const application = modConfig.modResults.manifest.application?.[0];
    if (!application) throw new Error('Android application manifest is missing.');

    application.$ = application.$ ?? {};
    application.$['android:usesCleartextTraffic'] = 'true';
    return modConfig;
  });
};
