import { Platform } from "react-native";
import * as SecureStore from "expo-secure-store";

const SESSION_TOKEN_KEY = "aloyz.mobile.session-token";
let fallbackToken: string | null = null;

function webSession() {
  if (Platform.OS !== "web" || typeof globalThis.sessionStorage === "undefined") return null;
  return globalThis.sessionStorage;
}

async function canUseSecureStore() {
  return Platform.OS !== "web" && SecureStore.isAvailableAsync();
}

export const sessionStorage = {
  async getToken() {
    if (await canUseSecureStore()) {
      return SecureStore.getItemAsync(SESSION_TOKEN_KEY);
    }
    const webStorage = webSession();
    if (webStorage) return webStorage.getItem(SESSION_TOKEN_KEY);
    return fallbackToken;
  },

  async setToken(token: string) {
    if (await canUseSecureStore()) {
      await SecureStore.setItemAsync(SESSION_TOKEN_KEY, token, {
        keychainAccessible: SecureStore.WHEN_UNLOCKED,
      });
      return;
    }
    const webStorage = webSession();
    if (webStorage) {
      webStorage.setItem(SESSION_TOKEN_KEY, token);
      return;
    }
    fallbackToken = token;
  },

  async clearToken() {
    if (await canUseSecureStore()) {
      await SecureStore.deleteItemAsync(SESSION_TOKEN_KEY);
    }
    webSession()?.removeItem(SESSION_TOKEN_KEY);
    fallbackToken = null;
  },
};
