import assert from "node:assert/strict";
import { addDays, todayISO, weekdayMon0, yearGrid } from "../js/dates.js";
import {
  addPurpose,
  archivePurpose,
  dayScore,
  emptyData,
  merge,
  purposesForDay,
  restorePurpose,
  serialize,
  setMark,
} from "../js/model.js";
import { decodeBase64, encodeBase64 } from "../js/github.js";
import { DEFAULT_SETTINGS } from "../js/storage.js";

assert.equal(DEFAULT_SETTINGS.owner, "jacagi");
assert.equal(DEFAULT_SETTINGS.repo, "nyt-data");
assert.equal(DEFAULT_SETTINGS.path, "nyt.json");

const madridMorning = new Date("2027-01-01T00:30:00+01:00");
assert.equal(todayISO(madridMorning), "2027-01-01");
const utcStillPreviousEvening = new Date("2026-12-31T23:30:00Z");
assert.equal(todayISO(utcStillPreviousEvening), "2027-01-01");
assert.equal(addDays("2027-03-01", -1), "2027-02-28");
assert.equal(weekdayMon0("2027-01-01"), 4);

const weeks = yearGrid(2027);
assert.equal(weeks[0][0], "2026-12-28");
assert.ok(weeks.at(-1).includes("2027-12-31"));

let data = emptyData();
data = addPurpose(data, "Caminar", "2027-01-10");
const walk = data.purposes[0].id;
data = addPurpose(data, "Leer", "2027-01-01");
const read = data.purposes[1].id;
data = setMark(data, "2027-01-05", read, true);
data = setMark(data, "2027-01-10", read, true);
data = setMark(data, "2027-01-10", walk, true);

assert.deepEqual(
  purposesForDay(data, "2027-01-05").map((p) => p.title),
  ["Leer"],
);
assert.equal(dayScore(data, "2027-01-05").ratio, 1);
assert.equal(dayScore(data, "2027-01-09").applicable, 1);
assert.equal(dayScore(data, "2027-01-10").applicable, 2);
assert.equal(dayScore(data, "2026-12-31").applicable, 0);
assert.equal(dayScore(data, "2026-12-31").level, 0);

data = archivePurpose(data, read, "2027-01-12");
assert.equal(purposesForDay(data, "2027-01-11").some((p) => p.id === read), true);
assert.equal(purposesForDay(data, "2027-01-12").some((p) => p.id === read), false);
assert.equal(dayScore(data, "2027-01-11").applicable, 2);
assert.equal(dayScore(data, "2027-01-12").applicable, 1);

const sameDay = emptyData();
addPurpose(sameDay, "Temporal", "2027-01-12");
archivePurpose(sameDay, sameDay.purposes[0].id, "2027-01-12");
assert.equal(sameDay.purposes.length, 1);
assert.equal(purposesForDay(sameDay, "2027-01-12").length, 0);

data = restorePurpose(data, read, "2027-01-20");
assert.equal(purposesForDay(data, "2027-01-15").some((p) => p.id === read), false);
assert.equal(purposesForDay(data, "2027-01-20").some((p) => p.id === read), true);

const phone = emptyData();
phone.purposes = [
  {
    id: "p_a",
    title: "A",
    order: 0,
    periods: [{ from: "2027-01-01", until: null }],
    updatedAt: "2027-01-01T10:00:00.000Z",
  },
  {
    id: "p_b",
    title: "B",
    order: 1,
    periods: [{ from: "2027-01-01", until: null }],
    updatedAt: "2027-01-01T10:00:00.000Z",
  },
];
phone.days["2027-01-02"] = {
  updatedAt: "2027-01-02T08:00:00.000Z",
  marks: { p_a: { done: true, at: "2027-01-02T08:00:00.000Z" } },
};

const laptop = emptyData();
laptop.purposes = phone.purposes.map((p) => ({ ...p, periods: p.periods.map((r) => ({ ...r })) }));
laptop.days["2027-01-02"] = {
  updatedAt: "2027-01-02T09:00:00.000Z",
  marks: { p_b: { done: true, at: "2027-01-02T09:00:00.000Z" } },
};

const merged = merge(phone, laptop);
assert.equal(merged.days["2027-01-02"].marks.p_a.done, true);
assert.equal(merged.days["2027-01-02"].marks.p_b.done, true);

laptop.days["2027-01-02"].marks.p_a = { done: false, at: "2027-01-02T10:00:00.000Z" };
const mergedLater = merge(phone, laptop);
assert.equal(mergedLater.days["2027-01-02"].marks.p_a.done, false);
assert.equal(mergedLater.days["2027-01-02"].marks.p_b.done, true);

const json = serialize(merged);
assert.match(json, /"version": 1/);
assert.equal(decodeBase64(encodeBase64("Propósito ñ")), "Propósito ñ");

console.log("ok", JSON.parse(json).purposes.length, "purposes");
