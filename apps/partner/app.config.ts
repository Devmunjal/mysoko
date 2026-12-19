import type { ExpoConfig, ConfigContext } from 'expo/config';

// Values from the environment override app.json, so keys never need to be committed.
//   EXPO_PUBLIC_API_URL=http://192.168.1.10:8080   (your computer's LAN IP when testing on a phone)
//   GOOGLE_MAPS_API_KEY=...                         (Android maps in production builds)
export default ({ config }: ConfigContext): ExpoConfig => ({
  ...(config as ExpoConfig),
  android: {
    ...config.android,
    config: { ...config.android?.config, googleMaps: { apiKey: process.env.GOOGLE_MAPS_API_KEY ?? '' } },
  },
  ios: { ...config.ios, config: { ...config.ios?.config, googleMapsApiKey: process.env.GOOGLE_MAPS_API_KEY ?? '' } },
  extra: { ...config.extra, apiUrl: process.env.EXPO_PUBLIC_API_URL ?? config.extra?.apiUrl },
});
