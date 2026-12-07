import { createApi, type TokenStore } from "@erp/api-client";
import Constants from "expo-constants";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

const KEY = "erp.refreshToken";

/** Refresh token in the Keychain (iOS) / Keystore-backed storage (Android). Never AsyncStorage. */
const tokenStore: TokenStore = {
  getRefreshToken: () => SecureStore.getItemAsync(KEY),
  setRefreshToken: async (t) => {
    if (t) await SecureStore.setItemAsync(KEY, t, { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK });
    else await SecureStore.deleteItemAsync(KEY);
  },
};

const apiUrl = (Constants.expoConfig?.extra as { apiUrl?: string } | undefined)?.apiUrl ?? "http://10.0.2.2:4000/api/v1";

const CART_KEY = "erp.cartToken";

export const api = createApi({
  baseUrl: apiUrl,
  platform: Platform.OS === "ios" ? "IOS" : "ANDROID",
  tokenStore,
  // Guest cart token (merged into the account on sign-in).
  cartTokenStore: {
    get: () => SecureStore.getItemAsync(CART_KEY),
    set: (t) => (t ? SecureStore.setItemAsync(CART_KEY, t) : SecureStore.deleteItemAsync(CART_KEY)),
  },
});
