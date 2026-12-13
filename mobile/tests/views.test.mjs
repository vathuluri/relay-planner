import { test } from "node:test";
import assert from "node:assert/strict";
import { addDays, weekDays, taskRows, minutes } from "../views.mjs";
test("native calendar and filters preserve local dates, overdue work and receipt separation", () => {
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.deepEqual(weekDays("2026-12-12"), [
    "2026-12-07",
    "2026-12-08",
    "2026-12-09",
    "2026-12-10",
    "2026-12-11",
    "2026-12-12",
    "2026-12-13",
  ]);
  const base = { title: "Synthetic", status: "planned", owner: "human" },
    tasks = [
      { ...base, id: "late", date: "2026-12-11" },
      { ...base, id: "future", date: "2026-12-13", owner: "code" },
      { ...base, id: "done", date: "", status: "done" },
      { ...base, id: "receipt", date: "", activity: {} },
    ];
  assert.deepEqual(
    taskRows(tasks, "today", "2026-12-12").map((t) => t.id),
    ["late"],
  );
  assert.deepEqual(
    taskRows(tasks, "agents", "2026-12-12").map((t) => t.id),
    ["future"],
  );
  assert.deepEqual(
    taskRows(tasks, "completed", "2026-12-12").map((t) => t.id),
    ["done"],
  );
  assert.equal(minutes({ activity: { completedAt: "bad" } }), null);
});
