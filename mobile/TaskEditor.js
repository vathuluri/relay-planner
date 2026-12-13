import React from "react";
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Choices, Field, s } from "./ui";
import { projects, owners } from "./views.mjs";
export default function TaskEditor({ draft, setDraft, busy, onSave, error }) {
  const change = (key, value) => setDraft((d) => ({ ...d, [key]: value }));
  return (
    <Modal
      visible={!!draft}
      animationType="slide"
      onRequestClose={() => {
        if (!busy) setDraft(null);
      }}
    >
      <SafeAreaView style={s.screen}>
        <KeyboardAvoidingView
          style={s.flex}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
        >
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={s.list}
          >
            <>
              {error && (
                <Text accessibilityRole="alert" style={s.errorText}>
                  {error}
                </Text>
              )}
            </>
            <Text style={s.heading}>
              {draft?.id ? "Edit task" : "New task"}
            </Text>
            <Field
              label="Task title"
              value={draft?.title ?? ""}
              onChangeText={(v) => change("title", v)}
              maxLength={120}
            />
            <Text style={s.label}>Project</Text>
            <Choices
              values={projects}
              value={draft?.project}
              onChange={(v) => change("project", v)}
            />
            <Text style={s.label}>Assign to</Text>
            <Choices
              values={owners}
              value={draft?.owner}
              onChange={(v) => change("owner", v)}
            />
            <Field
              label="Date (YYYY-MM-DD, optional)"
              value={draft?.date ?? ""}
              onChangeText={(v) => change("date", v)}
              maxLength={10}
            />
            <Field
              label="Time (HH:MM, optional)"
              value={draft?.time ?? ""}
              onChangeText={(v) => change("time", v)}
              maxLength={5}
            />
            <Field
              label="Notes"
              value={draft?.notes ?? ""}
              onChangeText={(v) => change("notes", v)}
              multiline
              maxLength={4000}
            />
            <Field
              label="Link (HTTPS, optional)"
              value={draft?.link ?? ""}
              onChangeText={(v) => change("link", v)}
              autoCapitalize="none"
              maxLength={2000}
            />
            <View style={s.inline}>
              <Button
                title="Cancel"
                disabled={busy}
                onPress={() => setDraft(null)}
              />
              <Button
                title="Save encrypted task"
                primary
                disabled={busy || !draft?.title.trim()}
                onPress={onSave}
              />
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}
