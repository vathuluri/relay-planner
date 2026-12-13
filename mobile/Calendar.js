import React from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Button, s } from "./ui";
import { dayKey, addDays, weekDays, minutes, timeLabel } from "./views.mjs";
export default function Calendar({
  tasks,
  date,
  onDate,
  week,
  onWeek,
  onTask,
}) {
  const days = week ? weekDays(date) : [date],
    groups = days.map((day) => tasks.filter((t) => t.date === day)),
    untimed = groups.map((list) => list.filter((t) => minutes(t) === null));
  const card = (task) => (
    <Pressable
      key={task.id}
      accessibilityRole="button"
      onPress={() => onTask(task)}
      style={c.card}
    >
      <Text numberOfLines={2} style={s.taskTitle}>
        {task.title}
      </Text>
      <Text style={s.metadata}>{timeLabel(task)}</Text>
    </Pressable>
  );
  const grid = (
    <View style={!week && s.flex}>
      <View style={c.row}>
        <Text style={c.hour}>Time</Text>
        {days.map((day) => (
          <Text key={day} style={[c.day, week ? c.week : s.flex]}>
            {day.slice(5)}
          </Text>
        ))}
      </View>
      <View style={c.row}>
        <Text style={c.hour}>No time</Text>
        {untimed.map((list, i) => (
          <View key={days[i]} style={[c.cell, week ? c.week : s.flex]}>
            {list.map(card)}
          </View>
        ))}
      </View>
      {Array.from({ length: 24 }, (_, hour) => (
        <View key={hour} style={c.row}>
          <Text style={c.hour}>{String(hour).padStart(2, "0")}:00</Text>
          {groups.map((list, i) => (
            <View key={days[i]} style={[c.cell, week ? c.week : s.flex]}>
              {list
                .filter(
                  (t) =>
                    minutes(t) !== null && Math.floor(minutes(t) / 60) === hour,
                )
                .sort((a, b) => minutes(a) - minutes(b))
                .map(card)}
            </View>
          ))}
        </View>
      ))}
    </View>
  );
  return (
    <View style={s.flex}>
      <View style={s.toolbar}>
        <Button
          title="‹"
          label="Previous date"
          onPress={() => onDate(addDays(date, week ? -7 : -1))}
        />
        <Button title="Today" onPress={() => onDate(dayKey(new Date()))} />
        <Button
          title="›"
          label="Next date"
          onPress={() => onDate(addDays(date, week ? 7 : 1))}
        />
        <Text style={[s.metadata, s.flex]}>{week ? days[0] : date}</Text>
        <Button title={week ? "Day" : "Week"} onPress={() => onWeek(!week)} />
      </View>
      <ScrollView>
        {week ? <ScrollView horizontal>{grid}</ScrollView> : grid}
      </ScrollView>
    </View>
  );
}
const c = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "stretch", minHeight: 50 },
  hour: {
    width: 46,
    paddingTop: 9,
    fontSize: 10,
    color: "#60728d",
    textAlign: "center",
  },
  day: {
    padding: 10,
    fontSize: 12,
    color: "#17314d",
    textAlign: "center",
    backgroundColor: "white",
  },
  week: { width: 140 },
  cell: {
    borderBottomWidth: 1,
    borderLeftWidth: 1,
    borderColor: "#dce3ef",
    padding: 4,
  },
  card: {
    backgroundColor: "#eee9ff",
    borderLeftWidth: 3,
    borderLeftColor: "#9d7ce0",
    padding: 7,
    borderRadius: 5,
    marginBottom: 4,
  },
});
