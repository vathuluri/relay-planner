const { withAndroidManifest } = require("expo/config-plugins");
module.exports = (config) =>
  withAndroidManifest(config, (config) => {
    const app = config.modResults.manifest.application?.[0];
    if (!app) throw Error("Android application manifest missing.");
    app.$["android:usesCleartextTraffic"] = "false";
    return config;
  });
