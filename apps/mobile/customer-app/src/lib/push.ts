import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";
import { api } from "./api";

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
});

let registered: string | null = null;

/**
 * Ask for notification permission and register this device's FCM/APNs token with the API.
 * Needs a development or store build with Firebase configured (google-services.json); in Expo Go
 * or on a simulator it quietly does nothing.
 */
export async function registerForPush(): Promise<void> {
  if (!Device.isDevice) return;
  try {
    if (Platform.OS === "android") {
      await Notifications.setNotificationChannelAsync("orders", { name: "Order updates", importance: Notifications.AndroidImportance.HIGH });
    }
    let { status } = await Notifications.getPermissionsAsync();
    if (status !== "granted") status = (await Notifications.requestPermissionsAsync()).status;
    if (status !== "granted") return;
    const { data: token } = await Notifications.getDevicePushTokenAsync();
    if (typeof token !== "string" || token === registered) return;
    await api.me.registerDevice(token, Platform.OS === "ios" ? "IOS" : "ANDROID");
    registered = token;
  } catch {
    // Push isn't configured in this build; the app works without it.
  }
}

/** Call before signing out so the next person on this phone doesn't get this account's notifications. */
export async function unregisterPush(): Promise<void> {
  if (!registered) return;
  await api.me.removeDevice(registered).catch(() => undefined);
  registered = null;
}
