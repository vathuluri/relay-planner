const owners = new Set(["human", "code", "research", "writing", "automation"]),
  statuses = new Set(["planned", "working", "review", "done", "attention"]),
  projects = new Set(["launch", "engineering", "content"]);
export function validateTask(task) {
  if (
    !task ||
    typeof task !== "object" ||
    !owners.has(task.owner) ||
    !statuses.has(task.status) ||
    !projects.has(task.project)
  )
    throw Error("Invalid task.");
  for (const [key, max] of Object.entries({
    id: 100,
    title: 120,
    date: 10,
    time: 5,
    notes: 4000,
    result: 4000,
    link: 2000,
  }))
    if (typeof (task[key] ?? "") !== "string" || (task[key] ?? "").length > max)
      throw Error("Invalid task field.");
  if (!task.id || !task.title?.trim()) throw Error("A task needs a title.");
  if (
    task.date &&
    (!/^\d{4}-\d{2}-\d{2}$/.test(task.date) ||
      !Number.isFinite(Date.parse(task.date + "T12:00:00Z")) ||
      new Date(task.date + "T12:00:00Z").toISOString().slice(0, 10) !==
        task.date)
  )
    throw Error("Use a valid date: YYYY-MM-DD.");
  if (task.time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(task.time))
    throw Error("Use a valid time: HH:MM.");
  if (task.link && !/^https?:\/\//i.test(task.link))
    throw Error("Use an HTTPS link.");
  if (
    task.history !== undefined &&
    (!Array.isArray(task.history) ||
      task.history.length > 10 ||
      task.history.some(
        (e) =>
          typeof e?.text !== "string" ||
          e.text.length > 500 ||
          !Number.isFinite(Date.parse(e.at)),
      ))
  )
    throw Error("Invalid task history.");
  return task;
}
export function createVaultSession({ client, crypto }) {
  let active = true,
    key = null,
    data = null,
    tasks = [],
    reviews = Object.create(null),
    issues = 0,
    busy = false,
    feedIds = new Set(),
    needsRefresh = false;
  const requireActive = () => {
    if (!active) throw Error("Session locked.");
  };
  const stamp = (task, text) => ({
    ...task,
    history: [
      ...(task.history ?? []),
      { text, at: new Date().toISOString() },
    ].slice(-10),
  });
  async function read(unlockPassword) {
    requireActive();
    if (busy) throw Error("A save is in progress.");
    busy = true;
    try {
      const latest = await client.read();
      requireActive();
      if (!latest.vault || latest.migrationRequired)
        throw Error(
          "Set up your encrypted Relay account on the website first.",
        );
      if (
        data &&
        (latest.accountId !== data.accountId ||
          JSON.stringify(latest.vault.keys) !== JSON.stringify(data.vault.keys))
      )
        throw Object.assign(Error("Vault changed. Lock and sign in again."), {
          lockSession: true,
        });
      if (
        key &&
        data &&
        latest.version === data.version &&
        latest.feedVersion === data.feedVersion
      ) {
        data = { ...data, reporting: latest.reporting };
        needsRefresh = false;
        return snapshot();
      }
      const nextKey =
        key ??
        crypto.unlock(
          latest.vault.keys,
          unlockPassword ?? "",
          latest.accountId,
        );
      const saved = crypto.open(
        latest.vault.envelope,
        nextKey,
        latest.accountId,
        "schedule",
      );
      if (!Array.isArray(saved.tasks))
        throw Error("Invalid encrypted schedule.");
      if (
        saved.reviews !== undefined &&
        (!saved.reviews ||
          typeof saved.reviews !== "object" ||
          Array.isArray(saved.reviews))
      )
        throw Error("Invalid encrypted reviews.");
      const nextTasks = saved.tasks.map(validateTask);
      if (new Set(nextTasks.map((t) => t.id)).size !== nextTasks.length)
        throw Error("Duplicate task IDs.");
      const nextReviews = Object.assign(
          Object.create(null),
          saved.reviews ?? {},
        ),
        nextFeedIds = new Set();
      let bad = 0;
      if (!Array.isArray(latest.feed ?? []))
        throw Error("Invalid encrypted feed.");
      const ids = new Set(nextTasks.map((t) => t.id));
      for (let index = 0; index < (latest.feed ?? []).length; index++) {
        if (index % 8 === 0) {
          await new Promise((resolve) => setTimeout(resolve, 0));
          requireActive();
        }
        const record = latest.feed[index];
        try {
          if (record.keyId !== latest.vault.keys.keyId || ids.has(record.id))
            throw Error("Invalid receipt.");
          const task = crypto.open(
            record.envelope,
            nextKey,
            latest.accountId,
            record.id,
          );
          validateTask(task);
          if (
            task.id !== record.id ||
            !task.activity ||
            typeof task.activity !== "object"
          )
            throw Error("Invalid receipt.");
          ids.add(task.id);
          const review = Object.hasOwn(nextReviews, task.id)
            ? nextReviews[task.id]
            : null;
          const original = {
            ...task,
            activity: { ...task.activity, receiptTitle: task.title },
          };
          if (review) {
            if (!statuses.has(review.status) || !Array.isArray(review.history))
              throw Error("Invalid private review.");
            nextTasks.push(
              validateTask({
                ...original,
                status: review.status,
                history: review.history,
                ...(typeof review.title === "string" && review.title.trim()
                  ? { title: review.title }
                  : {}),
              }),
            );
          } else nextTasks.push(original);
          nextFeedIds.add(task.id);
        } catch {
          bad++;
        }
      }
      requireActive();
      key = nextKey;
      data = latest;
      tasks = nextTasks;
      reviews = nextReviews;
      issues = bad;
      feedIds = nextFeedIds;
      needsRefresh = false;
      return snapshot();
    } finally {
      busy = false;
    }
  }
  function snapshot() {
    requireActive();
    return {
      tasks: JSON.parse(JSON.stringify(tasks)),
      issues,
      accountId: data?.accountId,
      keyId: data?.vault.keys.keyId,
      reporting: data?.reporting ?? {},
    };
  }
  async function commit(next) {
    requireActive();
    if (!key || !data) throw Error("Unlock first.");
    if (busy) throw Error("A save is in progress.");
    if (needsRefresh)
      throw Object.assign(Error("Refresh before saving again."), {
        uncertainWrite: true,
      });
    busy = true;
    let sent = false;
    try {
      const updated = Object.assign(Object.create(null), reviews);
      for (const t of next)
        if (feedIds.has(t.id))
          updated[t.id] = {
            status: t.status,
            history: t.history ?? [],
            title: t.title,
          };
      const manual = next.filter((t) => !feedIds.has(t.id));
      manual.forEach(validateTask);
      const envelope = crypto.seal(
        { tasks: manual, reviews: updated },
        data.vault.keys,
        data.accountId,
        "schedule",
      );
      sent = true;
      const saved = await client.save({
        accountId: data.accountId,
        version: data.version,
        keys: data.vault.keys,
        envelope,
      });
      requireActive();
      if (typeof saved.version !== "string" || !saved.version)
        throw Error("Save was not confirmed. Refresh before continuing.");
      data = { ...data, version: saved.version };
      tasks = next;
      reviews = updated;
      return snapshot();
    } catch (error) {
      if (sent) {
        needsRefresh = true;
        throw Object.assign(
          error instanceof Error ? error : Error("Save was not confirmed."),
          { uncertainWrite: true },
        );
      }
      throw error;
    } finally {
      busy = false;
    }
  }
  return {
    unlock: read,
    refresh: () => read(),
    snapshot,
    async saveTask(input) {
      requireActive();
      const existing = input.id ? tasks.find((t) => t.id === input.id) : null;
      if (input.id && !existing) throw Error("Task no longer exists.");
      if (existing?.activity)
        throw Error("Imported reports cannot be rewritten.");
      if (
        input.link &&
        input.link !== existing?.link &&
        !/^https:\/\//i.test(input.link)
      )
        throw Error("Use an HTTPS link.");
      const task = validateTask({
        ...existing,
        ...input,
        id: existing?.id ?? crypto.id(),
        status: existing?.status ?? "planned",
        result: existing?.result ?? "",
        history: existing?.history ?? [],
      });
      return commit(
        existing
          ? tasks.map((t) =>
              t.id === task.id ? stamp(task, "Updated by owner") : t,
            )
          : [...tasks, stamp(task, "Created by owner")],
      );
    },
    async complete(id) {
      requireActive();
      const task = tasks.find((t) => t.id === id);
      if (!task || task.activity)
        throw Error("Use review controls for agent reports.");
      return commit(
        tasks.map((t) =>
          t.id === id
            ? stamp(
                { ...t, status: t.status === "done" ? "planned" : "done" },
                t.status === "done"
                  ? "Reopened by owner"
                  : "Completed by owner",
              )
            : t,
        ),
      );
    },
    async review(id, approved) {
      requireActive();
      const task = tasks.find((t) => t.id === id);
      if (!task || task.status !== "review")
        throw Error("Task is not waiting for review.");
      return commit(
        tasks.map((t) =>
          t.id === id
            ? stamp(
                { ...t, status: approved ? "done" : "planned" },
                approved
                  ? "Reviewed locally; no external publication"
                  : "Changes requested",
              )
            : t,
        ),
      );
    },
    lock() {
      active = false;
      key = null;
      tasks = [];
      data = null;
      reviews = Object.create(null);
      feedIds = new Set();
      issues = 0;
    },
  };
}
