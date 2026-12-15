import type { ExpoConfig } from "expo/config";

/**
 * Public settings only. Anything secret (Razorpay key secret, Firebase admin keys) lives on the API.
 * EXPO_PUBLIC_* values are compiled into the app and visible to anyone who unpacks it.
 */
const config: ExpoConfig = {
  name: process.env.EXPO_PUBLIC_STORE_NAME ?? "Velvet Crust",
  slug: "food-bakery-customer",
  scheme: "bakery",
  version: "0.1.0",
  orientation: "portrait",
  userInterfaceStyle: "light",
  icon: "./assets/icon.png",
  platforms: ["android", "ios"],
  ios: {
    bundleIdentifier: process.env.IOS_BUNDLE_ID ?? "com.example.bakery",
    supportsTablet: false,
    infoPlist: {
      NSPhotoLibraryUsageDescription: "Choose a reference photo for your custom cake.",
      // Razorpay hands UPI payments to these apps.
      LSApplicationQueriesSchemes: ["tez", "phonepe", "paytmmp", "credpay", "bhim", "upi"],
    },
  },
  android: {
    package: process.env.ANDROID_PACKAGE ?? "com.example.bakery",
    // FCM: download google-services.json from Firebase and point this at it (not committed).
    ...(process.env.GOOGLE_SERVICES_JSON ? { googleServicesFile: process.env.GOOGLE_SERVICES_JSON } : {}),
    adaptiveIcon: { foregroundImage: "./assets/adaptive-icon.png", backgroundColor: "#FDF5EA" },
    permissions: ["POST_NOTIFICATIONS", "ACCESS_FINE_LOCATION", "ACCESS_COARSE_LOCATION"],
  },
  plugins: [
    "expo-router",
    "expo-secure-store",
    ["expo-image-picker", { photosPermission: "Choose a reference photo for your custom cake." }],
    ["expo-notifications", { color: "#F26F1D" }],
    ["expo-location", { locationWhenInUsePermission: "Pin your delivery address so we can work out the exact delivery charge." }],
    ["expo-splash-screen", { image: "./assets/splash-icon.png", imageWidth: 220, resizeMode: "contain", backgroundColor: "#FDF5EA" }],
  ],
  web: { favicon: "./assets/favicon.png" },
  experiments: { typedRoutes: false },
  // EAS Update: JavaScript-only fixes reach installed apps without a store review. A new native
  // build is needed (and the version bumped) whenever native code or permissions change.
  runtimeVersion: { policy: "appVersion" },
  ...(process.env.EAS_PROJECT_ID ? { updates: { url: `https://u.expo.dev/${process.env.EAS_PROJECT_ID}` } } : {}),
  extra: {
    apiUrl: process.env.EXPO_PUBLIC_API_URL ?? "http://10.0.2.2:4000/api/v1",
    ...(process.env.EAS_PROJECT_ID ? { eas: { projectId: process.env.EAS_PROJECT_ID } } : {}),
  },
};

export default config;
