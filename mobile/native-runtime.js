import QuickCrypto, { Buffer } from "react-native-quick-crypto";
import * as SecureStore from "expo-secure-store";
import * as ScreenCapture from "expo-screen-capture";
import { Platform } from "react-native";
import { createCryptoAdapter } from "./crypto-adapter.mjs";
import { verifyCryptoProvider } from "./crypto-selftest.mjs";
import { createDeviceStore } from "./device-store.mjs";
export const deviceStore = createDeviceStore(SecureStore);
export const nativeCrypto = createCryptoAdapter(QuickCrypto, Buffer);
export async function prepareNativeSecurity() {
  if (!(await SecureStore.isAvailableAsync()))
    throw Error("Protected device storage unavailable.");
  if (!(await ScreenCapture.isAvailableAsync()))
    throw Error("Screen privacy protection unavailable.");
  await ScreenCapture.preventScreenCaptureAsync("relay");
  if (Platform.OS === "ios")
    await ScreenCapture.enableAppSwitcherProtectionAsync();
  verifyCryptoProvider(nativeCrypto);
}
