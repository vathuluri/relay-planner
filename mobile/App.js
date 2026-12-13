import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  AppState,
  FlatList,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { createAccountClient, ORIGIN } from "./account-client.mjs";
import { createController } from "./controller.mjs";
import {
  deviceStore,
  nativeCrypto,
  prepareNativeSecurity,
} from "./native-runtime";
import { projects, owners, dayKey, taskRows, timeLabel } from "./views.mjs";
import { Brand, Button, Choices, Field, s } from "./ui";
import Calendar from "./Calendar";
import TaskEditor from "./TaskEditor";

export default function App() {
  const controller = useRef(null);
  if (!controller.current) {
    const client = createAccountClient({
      onSession: (session) => deviceStore.update(session),
    });
    controller.current = createController({
      client,
      crypto: nativeCrypto,
      store: deviceStore,
      prepareSecurity: prepareNativeSecurity,
    });
  }
  const api = controller.current,
    [state, setState] = useState(api.state()),
    [covered, setCovered] = useState(AppState.currentState !== "active");
  const [email, setEmail] = useState(""),
    [password, setPassword] = useState(""),
    [vaultPassword, setVaultPassword] = useState(""),
    [remember, setRemember] = useState(false);
  const [page, setPage] = useState("tasks"),
    [filter, setFilter] = useState("inbox"),
    [query, setQuery] = useState(""),
    [date, setDate] = useState(dayKey(new Date())),
    [week, setWeek] = useState(false),
    [draft, setDraft] = useState(null),
    [detail, setDetail] = useState(null);
  const { ready, stage, busy, error, snapshot } = state;
  useEffect(() => {
    const unsubscribe = api.subscribe(setState);
    api.initialize();
    const sub = AppState.addEventListener("change", (value) => {
      setCovered(value !== "active");
      if (value === "background") api.lock();
    });
    return () => {
      unsubscribe();
      sub.remove();
      api.lock();
    };
  }, [api]);
  useEffect(() => {
    setPassword("");
    setVaultPassword("");
    setDraft(null);
    setDetail(null);
    setQuery("");
    setRemember(false);
  }, [state.lockVersion]);
  useEffect(() => {
    if (stage !== "open") return;
    const timer = setInterval(() => {
      if (!draft && !detail && AppState.currentState === "active")
        api.refresh();
    }, 30000);
    return () => clearInterval(timer);
  }, [api, stage, draft, detail]);
  function external(url) {
    let origin;
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== "https:" || parsed.username || parsed.password)
        return;
      origin = parsed.origin;
    } catch {
      return;
    }
    Alert.alert("Open link?", origin, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Open browser",
        onPress: () =>
          Linking.openURL(url).catch(() =>
            Alert.alert("Could not open link", "Please try again."),
          ),
      },
    ]);
  }
  function review(task, approved) {
    Alert.alert(
      approved ? "Approve this result?" : "Request changes?",
      approved
        ? "Marks it reviewed in Relay. No external action is started."
        : "Returns it to Planned. No agent is started.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: approved ? "Approve" : "Request changes",
          onPress: async () => {
            if (await api.mutate("review", task.id, approved)) setDetail(null);
          },
        },
      ],
    );
  }
  function edit(task) {
    setDraft(
      task
        ? {
            id: task.id,
            title: task.title,
            notes: task.notes ?? "",
            date: task.date ?? "",
            time: task.time ?? "",
            owner: task.owner,
            project: task.project,
            link: task.link ?? "",
          }
        : {
            title: "",
            notes: "",
            date: "",
            time: "",
            owner: "human",
            project: "content",
            link: "",
          },
    );
  }
  function row(task) {
    return (
      <View key={task.id} style={s.row}>
        {!task.activity && (
          <Pressable
            hitSlop={10}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: task.status === "done" }}
            accessibilityLabel={
              (task.status === "done" ? "Reopen " : "Complete ") + task.title
            }
            disabled={busy}
            onPress={() => api.mutate("complete", task.id)}
            style={[s.check, task.status === "done" && s.checked]}
          >
            <Text style={s.blue}>{task.status === "done" ? "✓" : ""}</Text>
          </Pressable>
        )}
        <Pressable
          style={s.rowBody}
          accessibilityRole="button"
          onPress={() => setDetail(task)}
        >
          <Text style={[s.taskTitle, task.status === "done" && s.done]}>
            {task.title}
          </Text>
          <Text style={s.metadata}>
            {projects[task.project]}
            {task.owner !== "human" ? " · " + owners[task.owner] : ""}
            {task.date ? " · " + task.date : ""}
            {task.activity ? " · " + timeLabel(task) : ""}
          </Text>
        </Pressable>
      </View>
    );
  }
  const rows = taskRows(snapshot.tasks, filter, dayKey(new Date()), query),
    pending = snapshot.tasks.filter((t) => t.status === "review");
  return (
    <SafeAreaProvider>
      <SafeAreaView style={s.screen} edges={["top", "bottom"]}>
        <StatusBar style="dark" />
        <View style={s.header}>
          <Brand />
          {stage === "open" && (
            <View style={s.inline}>
              <Button
                title="Refresh"
                disabled={busy || !!draft}
                onPress={() => api.refresh()}
              />
              <Button title="Lock" onPress={() => api.lock()} />
            </View>
          )}
        </View>
        {error !== "" && (
          <View accessibilityRole="alert" style={s.error}>
            <Text style={s.errorText}>{error}</Text>
            <Button title="Dismiss" onPress={() => api.dismiss()} />
          </View>
        )}
        {!ready ? (
          <View style={s.center}>
            {error ? (
              <>
                <Text style={s.description}>
                  This build has not passed the native security check.
                </Text>
                <Button
                  title="Retry security check"
                  onPress={() => api.initialize()}
                />
              </>
            ) : (
              <>
                <ActivityIndicator color="#2563eb" />
                <Text style={s.description}>Checking device security…</Text>
              </>
            )}
          </View>
        ) : stage === "login" ? (
          <KeyboardAvoidingView
            style={s.flex}
            behavior={Platform.OS === "ios" ? "padding" : undefined}
          >
            <ScrollView
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={s.auth}
            >
              <Text style={s.heading}>Sign in to Relay</Text>
              <Field
                label="Email"
                value={email}
                onChangeText={setEmail}
                autoCapitalize="none"
                keyboardType="email-address"
                autoComplete="email"
              />
              <Field
                label="Account password"
                value={password}
                onChangeText={setPassword}
                secureTextEntry
                autoComplete="current-password"
                autoCapitalize="none"
              />
              <Button
                title="Sign in"
                primary
                disabled={busy || !email || !password}
                onPress={() =>
                  api.login(email, password).finally(() => setPassword(""))
                }
              />
              <Button
                title="Unlock remembered account"
                disabled={busy}
                onPress={() => api.restore()}
              />
              <Button
                title="Forget remembered device"
                disabled={busy}
                onPress={() => api.forget()}
              />
              <Button
                title="Account setup or password help"
                onPress={() => external(ORIGIN)}
              />
            </ScrollView>
          </KeyboardAvoidingView>
        ) : stage === "unlock" ? (
          <KeyboardAvoidingView
            style={s.flex}
            behavior={Platform.OS === "ios" ? "padding" : undefined}
          >
            <ScrollView
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={s.auth}
            >
              <Text style={s.heading}>Unlock your encrypted data</Text>
              <Text style={s.description}>
                Use your existing vault password. It stays on this device.
              </Text>
              <Field
                label="Vault password"
                value={vaultPassword}
                onChangeText={setVaultPassword}
                autoCapitalize="none"
                autoComplete="off"
                secureTextEntry
              />
              <View style={s.row}>
                <Text style={s.flex}>Remember with device biometrics</Text>
                <Switch
                  accessibilityLabel="Remember with device biometrics"
                  value={remember}
                  onValueChange={setRemember}
                  disabled={busy}
                />
              </View>
              <Button
                title="Unlock"
                primary
                disabled={busy || !vaultPassword}
                onPress={() =>
                  api
                    .unlock(vaultPassword, remember)
                    .finally(() => setVaultPassword(""))
                }
              />
              <Button title="Back to sign in" onPress={() => api.lock()} />
            </ScrollView>
          </KeyboardAvoidingView>
        ) : (
          <View style={s.flex}>
            <View style={s.nav}>
              {[
                ["tasks", "Tasks"],
                ["calendar", "Calendar"],
                ["review", "Review " + pending.length],
                ["settings", "Settings"],
              ].map(([key, title]) => (
                <Pressable
                  key={key}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: page === key }}
                  onPress={() => setPage(key)}
                  style={[s.navItem, page === key && s.selected]}
                >
                  <Text style={[s.chipText, page === key && s.blue]}>
                    {title}
                  </Text>
                </Pressable>
              ))}
            </View>
            {snapshot.issues > 0 && (
              <Text accessibilityRole="alert" style={s.warning}>
                {snapshot.issues} reports could not be verified and are hidden.
              </Text>
            )}
            {page === "tasks" ? (
              <View style={s.flex}>
                <View style={s.toolbar}>
                  <TextInput
                    accessibilityLabel="Find a task"
                    style={[s.input, s.flex]}
                    placeholder="Find a task"
                    value={query}
                    onChangeText={setQuery}
                  />
                  <Button
                    title="+ Add"
                    primary
                    onPress={() => edit()}
                    disabled={busy}
                  />
                </View>
                <Choices
                  values={{
                    inbox: "Inbox",
                    today: "Today",
                    upcoming: "Upcoming",
                    agents: "Agent queue",
                    completed: "Completed",
                  }}
                  value={filter}
                  onChange={setFilter}
                />
                {filter === "agents" && (
                  <Text style={s.note}>
                    Queued for handoff. Assigning a task does not start an
                    agent.
                  </Text>
                )}
                <FlatList
                  data={rows}
                  keyExtractor={(t) => t.id}
                  renderItem={({ item }) => row(item)}
                  contentContainerStyle={s.list}
                  ListEmptyComponent={
                    <Text style={s.empty}>No tasks here.</Text>
                  }
                />
              </View>
            ) : page === "calendar" ? (
              <Calendar
                tasks={snapshot.tasks}
                date={date}
                onDate={setDate}
                week={week}
                onWeek={setWeek}
                onTask={setDetail}
              />
            ) : page === "review" ? (
              <FlatList
                data={pending}
                keyExtractor={(t) => t.id}
                contentContainerStyle={s.list}
                renderItem={({ item }) => (
                  <View style={s.reviewCard}>
                    {row(item)}
                    <View style={s.inline}>
                      <Button
                        title="Request changes"
                        disabled={busy}
                        onPress={() => review(item, false)}
                      />
                      <Button
                        title="Approve"
                        primary
                        disabled={busy}
                        onPress={() => review(item, true)}
                      />
                    </View>
                  </View>
                )}
                ListEmptyComponent={
                  <Text style={s.empty}>Nothing waiting for review.</Text>
                }
              />
            ) : (
              <ScrollView contentContainerStyle={s.list}>
                <Text style={s.heading}>Security</Text>
                <Text style={s.description}>
                  Native on-device encryption · Existing Relay account
                </Text>
                <Text style={s.description}>
                  The app locks when backgrounded. Remembered vault access
                  requires device biometrics.
                </Text>
                <Text style={s.description}>
                  Task content is not saved to a native plaintext cache. Agent
                  assignments do not start jobs.
                </Text>
                <Button title="Lock now" onPress={() => api.lock()} />
                <Button
                  title="Forget remembered device"
                  disabled={busy}
                  onPress={() => api.forget()}
                />
                <Button
                  title="Sign out"
                  disabled={busy}
                  onPress={() =>
                    Alert.alert(
                      "Sign out and forget this device?",
                      "Remembered session and vault access will be removed.",
                      [
                        { text: "Cancel", style: "cancel" },
                        {
                          text: "Sign out",
                          style: "destructive",
                          onPress: () => api.signOut(),
                        },
                      ],
                    )
                  }
                />
              </ScrollView>
            )}
          </View>
        )}
        {busy && (
          <View style={s.progress} pointerEvents="none">
            <ActivityIndicator size="small" color="#2563eb" />
            <Text style={s.metadata}>Working securely…</Text>
          </View>
        )}
        <TaskEditor
          error={error}
          draft={covered ? null : draft}
          setDraft={setDraft}
          busy={busy}
          onSave={async () => {
            if (await api.mutate("saveTask", draft)) setDraft(null);
          }}
        />
        <Modal
          visible={!!detail && !covered}
          animationType="slide"
          onRequestClose={() => setDetail(null)}
        >
          <SafeAreaView style={s.screen}>
            <ScrollView contentContainerStyle={s.list}>
              <Text style={s.heading}>{detail?.title}</Text>
              <Text style={s.metadata}>
                {detail
                  ? projects[detail.project] +
                    " · " +
                    owners[detail.owner] +
                    " · " +
                    timeLabel(detail)
                  : ""}
              </Text>
              {!!detail?.notes && (
                <Text style={s.description}>{detail.notes}</Text>
              )}
              {!!detail?.result && (
                <>
                  <Text style={s.sectionTitle}>Reported outcome</Text>
                  <Text style={s.description}>{detail.result}</Text>
                </>
              )}
              {detail?.activity && (
                <Text style={s.note}>
                  Agent-reported result; not independent verification.
                </Text>
              )}
              {!!detail?.link && /^https:\/\//i.test(detail.link) && (
                <Button
                  title="Open source link"
                  onPress={() => external(detail.link)}
                />
              )}
              {!!detail?.link && !/^https:\/\//i.test(detail.link) && (
                <Text style={s.description}>Link: {detail.link}</Text>
              )}
              <View style={s.inline}>
                <Button title="Close" onPress={() => setDetail(null)} />
                {detail && !detail.activity && (
                  <Button
                    title="Edit task"
                    onPress={() => {
                      edit(detail);
                      setDetail(null);
                    }}
                  />
                )}
              </View>
              {detail?.status === "review" && (
                <Button
                  title="Approve result"
                  primary
                  disabled={busy}
                  onPress={() => review(detail, true)}
                />
              )}
            </ScrollView>
          </SafeAreaView>
        </Modal>
        {covered && (
          <View style={s.cover} accessibilityViewIsModal>
            <Brand />
            <Text style={s.description}>Workspace protected</Text>
          </View>
        )}
      </SafeAreaView>
    </SafeAreaProvider>
  );
}
