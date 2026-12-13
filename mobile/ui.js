import React from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
export function Button({
  title,
  onPress,
  primary = false,
  disabled = false,
  label,
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label ?? title}
      disabled={disabled}
      onPress={onPress}
      style={[s.button, primary && s.primary, disabled && s.disabled]}
    >
      <Text style={[s.buttonText, primary && s.primaryText]}>{title}</Text>
    </Pressable>
  );
}
export function Field({ label, ...props }) {
  return (
    <View style={s.field}>
      <Text style={s.label}>{label}</Text>
      <TextInput
        {...props}
        accessibilityLabel={label}
        style={[s.input, props.multiline && s.multiline]}
        autoCorrect={false}
      />
    </View>
  );
}
export function Choices({ values, value, onChange }) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={s.choices}
    >
      {Object.entries(values).map(([key, title]) => (
        <Pressable
          key={key}
          accessibilityRole="button"
          accessibilityState={{ selected: value === key }}
          onPress={() => onChange(key)}
          style={[s.chip, value === key && s.selected]}
        >
          <Text style={[s.chipText, value === key && s.blue]}>{title}</Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}
export function Brand() {
  return (
    <View style={s.identity}>
      <View style={s.mark}>
        <Text style={s.markText}>r.</Text>
      </View>
      <Text style={s.brand}>relay.</Text>
    </View>
  );
}
export const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#f6f8fc" },
  flex: { flex: 1 },
  header: {
    height: 52,
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderBottomWidth: 1,
    borderBottomColor: "#dce3ef",
    backgroundColor: "white",
  },
  identity: { flexDirection: "row", alignItems: "center", gap: 7 },
  mark: {
    width: 30,
    height: 30,
    borderRadius: 9,
    backgroundColor: "#2563eb",
    alignItems: "center",
    justifyContent: "center",
  },
  markText: { color: "white", fontWeight: "700", fontSize: 24, lineHeight: 28 },
  brand: { fontWeight: "700", fontSize: 23, color: "#17314d" },
  inline: {
    flexDirection: "row",
    gap: 8,
    alignItems: "center",
    flexWrap: "wrap",
  },
  button: {
    minHeight: 44,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 12,
    borderRadius: 7,
  },
  buttonText: { fontSize: 13, color: "#2563eb" },
  primary: { backgroundColor: "#2563eb" },
  primaryText: { color: "white", fontWeight: "600" },
  disabled: { opacity: 0.45 },
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
    padding: 24,
  },
  auth: {
    padding: 24,
    gap: 16,
    width: "100%",
    maxWidth: 520,
    alignSelf: "center",
  },
  heading: {
    fontSize: 23,
    fontWeight: "600",
    color: "#17314d",
    marginBottom: 12,
  },
  description: {
    fontSize: 14,
    lineHeight: 22,
    color: "#546884",
    marginVertical: 8,
  },
  field: { marginVertical: 7 },
  label: { fontSize: 12, color: "#546884", marginBottom: 6 },
  input: {
    borderWidth: 1,
    borderColor: "#d6dfed",
    borderRadius: 7,
    padding: 11,
    fontSize: 16,
    color: "#17314d",
    backgroundColor: "white",
  },
  multiline: { minHeight: 100, textAlignVertical: "top" },
  toolbar: { padding: 12, flexDirection: "row", gap: 5, alignItems: "center" },
  nav: {
    flexDirection: "row",
    padding: 7,
    gap: 4,
    borderBottomWidth: 1,
    borderColor: "#dce3ef",
    backgroundColor: "white",
  },
  navItem: {
    flex: 1,
    minHeight: 44,
    justifyContent: "center",
    alignItems: "center",
    borderRadius: 7,
  },
  choices: { paddingHorizontal: 12, paddingVertical: 8, gap: 6 },
  chip: {
    minHeight: 44,
    justifyContent: "center",
    paddingHorizontal: 11,
    paddingVertical: 9,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: "#dce3ef",
    backgroundColor: "white",
  },
  chipText: { fontSize: 12, color: "#17314d" },
  selected: { backgroundColor: "#eaf1ff" },
  blue: { color: "#2563eb" },
  list: { padding: 14, paddingBottom: 32 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderColor: "#e0e6ef",
  },
  rowBody: { flex: 1, minWidth: 0 },
  check: {
    width: 24,
    height: 24,
    borderWidth: 1,
    borderColor: "#8a9eb9",
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  checked: { backgroundColor: "#eaf1ff", borderColor: "#2563eb" },
  taskTitle: { fontSize: 14, fontWeight: "500", color: "#17314d" },
  metadata: { fontSize: 11, color: "#60728d", marginTop: 4 },
  done: { textDecorationLine: "line-through", color: "#60728d" },
  empty: { padding: 22, color: "#60728d", textAlign: "center" },
  note: { padding: 12, color: "#60728d", fontSize: 12, lineHeight: 18 },
  warning: {
    padding: 10,
    backgroundColor: "#fff1d9",
    color: "#715017",
    fontSize: 12,
  },
  error: {
    padding: 10,
    backgroundColor: "#fff0ed",
    flexDirection: "row",
    alignItems: "center",
  },
  errorText: { flex: 1, color: "#983c31", fontSize: 12 },
  progress: {
    position: "absolute",
    bottom: 30,
    alignSelf: "center",
    backgroundColor: "white",
    padding: 12,
    borderRadius: 9,
    flexDirection: "row",
    gap: 8,
  },
  cover: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "#f6f8fc",
    alignItems: "center",
    justifyContent: "center",
    gap: 16,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: "600",
    marginTop: 18,
    color: "#17314d",
  },
});
