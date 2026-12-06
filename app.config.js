// app.config.js
// The app's settings live in app.json. This file only changes them for the development
// build (eas.json's "development" profile sets APP_VARIANT=development), so it installs as a
// separate app, "WaveCue Dev", next to the real WaveCue from TestFlight:
//  - its own name and app IDs, so iPhone / Android treat it as a different app
//  - its own link scheme (wavecue-dev://), and it doesn't claim wavecueapp.com links:
//    shared clip links always open the real WaveCue
// Every other build (TestFlight / App Store, updates) uses app.json exactly as it is.
const IS_DEV_BUILD = process.env.APP_VARIANT === 'development';

module.exports = ({ config }) => {
  if (!IS_DEV_BUILD) return config;

  const { associatedDomains, ...ios } = config.ios ?? {};
  return {
    ...config,
    name: 'WaveCue Dev',
    scheme: 'wavecue-dev',
    ios: {
      ...ios,
      bundleIdentifier: 'com.justinlesn.wavecue.dev',
    },
    android: {
      ...config.android,
      package: 'com.justinlesn.djsetstracker.dev',
    },
  };
};
