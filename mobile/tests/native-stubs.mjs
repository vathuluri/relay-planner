import React from "react";
import * as crypto from "node:crypto";
import { createCryptoAdapter } from "../crypto-adapter.mjs";
import { verifyCryptoProvider } from "../crypto-selftest.mjs";
import fixture from "../crypto-selftest-fixture.mjs";
export const controls = {
  alerts: [],
  opens: [],
  stateListener: null,
  securityPassed: false,
};
export const View = "View",
  Text = "Text",
  Pressable = "Pressable",
  ActivityIndicator = "ActivityIndicator",
  SafeAreaProvider = "SafeAreaProvider",
  SafeAreaView = "SafeAreaView",
  StatusBar = "StatusBar",
  TextInput = "TextInput",
  ScrollView = "ScrollView",
  KeyboardAvoidingView = "KeyboardAvoidingView",
  Switch = "Switch";
export const StyleSheet = {
  create: (styles) => styles,
  absoluteFillObject: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
};
export const Platform = { OS: "android" },
  Alert = { alert: (...args) => controls.alerts.push(args) },
  Linking = { openURL: async (url) => controls.opens.push(url) };
export const AppState = {
  currentState: "active",
  addEventListener: (_type, listener) => {
    controls.stateListener = (state) => {
      AppState.currentState = state;
      listener(state);
    };
    return {
      remove() {
        controls.stateListener = null;
      },
    };
  },
};
export function Modal({ visible, children }) {
  return visible ? React.createElement("Modal", {}, children) : null;
}
export function FlatList({ data, renderItem, ListEmptyComponent, ...props }) {
  return React.createElement(
    "FlatList",
    props,
    ...(data.length
      ? data.map((item, index) =>
          React.createElement(
            React.Fragment,
            { key: item.id },
            renderItem({ item, index }),
          ),
        )
      : [ListEmptyComponent]),
  );
}
export const nativeCrypto = createCryptoAdapter(crypto, Buffer);
export async function prepareNativeSecurity() {
  verifyCryptoProvider(nativeCrypto);
  controls.securityPassed = true;
}
export const deviceStore = {
  update: async () => {},
  cancelPending() {},
  forget: async () => {},
  remember: async () => {},
  restore: async () => null,
};
export function fakeAccount() {
  const task = {
    id: "synthetic-manual",
    title: "Synthetic native task",
    project: "content",
    owner: "human",
    status: "planned",
    date: "",
    time: "",
    notes: "Synthetic note",
    result: "",
    link: "",
    history: [],
  };
  const receipt = {
    ...task,
    id: "activity-synthetic",
    title: "Synthetic native report",
    status: "review",
    result: "Synthetic reported result",
    activity: { completedAt: "2026-12-12T09:00:00Z", timeZone: "UTC" },
  };
  let envelope = nativeCrypto.seal(
    { tasks: [task], reviews: {} },
    fixture.keys,
    fixture.accountId,
    "schedule",
  );
  const writes = [];
  return {
    writes,
    fetcher: async (url, options) => {
      if (url.endsWith("/token"))
        return Response.json({
          access_token: "synthetic-access",
          refresh_token: "synthetic-refresh",
          expires_in: 3600,
        });
      if (url.endsWith("/user"))
        return Response.json({ id: fixture.accountId });
      if (options.method === "PUT") {
        writes.push(JSON.parse(options.body));
        envelope = writes.at(-1).envelope;
        return Response.json({ version: "v2" });
      }
      return Response.json({
        accountId: fixture.accountId,
        version: "v1",
        vault: { keys: fixture.keys, envelope },
        feed: [
          {
            id: receipt.id,
            keyId: fixture.keys.keyId,
            envelope: nativeCrypto.seal(
              receipt,
              fixture.keys,
              fixture.accountId,
              receipt.id,
            ),
          },
        ],
      });
    },
  };
}
