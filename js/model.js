/** Tracker document: purposes, daily marks, merge and day scores. */

import { compareISO, nowStamp, todayISO } from "./dates.js";

export const DATA_VERSION = 1;

export function emptyData() {
  return {
    version: DATA_VERSION,
    updatedAt: nowStamp(),
    purposes: [],
    days: {},
  };
}

export function newId() {
  if (globalThis.crypto?.randomUUID) return "p_" + crypto.randomUUID();
  return "p_" + Math.random().toString(36).slice(2) + Date.now().toString(36);
}

export function clone(data) {
  return JSON.parse(JSON.stringify(data));
}

export function normalize(raw) {
  const data = emptyData();
  if (!raw || typeof raw !== "object") return data;
  data.version = DATA_VERSION;
  data.updatedAt = typeof raw.updatedAt === "string" ? raw.updatedAt : data.updatedAt;
  data.purposes = Array.isArray(raw.purposes) ? raw.purposes.map(normalizePurpose).filter(Boolean) : [];
  data.days = {};
  if (raw.days && typeof raw.days === "object") {
    for (const [day, value] of Object.entries(raw.days)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) continue;
      data.days[day] = normalizeDay(value);
    }
  }
  return data;
}

function normalizePurpose(p) {
  if (!p || typeof p !== "object" || typeof p.id !== "string" || typeof p.title !== "string") return null;
  const periods = Array.isArray(p.periods)
    ? p.periods
        .filter((r) => r && typeof r.from === "string")
        .map((r) => ({
          from: r.from,
          until: typeof r.until === "string" ? r.until : null,
        }))
    : [];
  if (!periods.length && typeof p.createdOn === "string") {
    periods.push({
      from: p.createdOn,
      until: typeof p.archivedOn === "string" ? p.archivedOn : null,
    });
  }
  if (!periods.length) return null;
  return {
    id: p.id,
    title: p.title.trim() || "Sin título",
    order: Number.isFinite(p.order) ? p.order : 0,
    periods,
    updatedAt: typeof p.updatedAt === "string" ? p.updatedAt : nowStamp(),
  };
}

function normalizeDay(value) {
  const marks = {};
  const src = value?.marks && typeof value.marks === "object" ? value.marks : {};
  for (const [id, mark] of Object.entries(src)) {
    if (!mark || typeof mark !== "object") continue;
    marks[id] = {
      done: Boolean(mark.done),
      at: typeof mark.at === "string" ? mark.at : nowStamp(),
    };
  }
  return {
    updatedAt: typeof value?.updatedAt === "string" ? value.updatedAt : nowStamp(),
    marks,
  };
}

export function isActiveOn(purpose, day) {
  return purpose.periods.some((period) => period.from <= day && (period.until == null || period.until > day));
}

export function isArchived(purpose) {
  return purpose.periods.every((period) => period.until != null);
}

export function purposesForDay(data, day) {
  return data.purposes
    .filter((p) => isActiveOn(p, day))
    .slice()
    .sort((a, b) => a.order - b.order || a.title.localeCompare(b.title, "es") || a.id.localeCompare(b.id));
}

export function activePurposes(data) {
  return data.purposes
    .filter((p) => !isArchived(p))
    .slice()
    .sort((a, b) => a.order - b.order || a.title.localeCompare(b.title, "es") || a.id.localeCompare(b.id));
}

export function archivedPurposes(data) {
  return data.purposes
    .filter((p) => isArchived(p))
    .slice()
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.title.localeCompare(b.title, "es"));
}

export function isDone(data, day, purposeId) {
  return Boolean(data.days[day]?.marks?.[purposeId]?.done);
}

export function dayScore(data, day) {
  const list = purposesForDay(data, day);
  if (!list.length) return { applicable: 0, done: 0, ratio: null, level: 0 };
  const done = list.filter((p) => isDone(data, day, p.id)).length;
  const ratio = done / list.length;
  return { applicable: list.length, done, ratio, level: intensity(ratio, list.length) };
}

export function intensity(ratio, applicable) {
  if (!applicable || ratio == null || ratio <= 0) return 0;
  if (ratio < 0.25) return 1;
  if (ratio < 0.5) return 2;
  if (ratio < 0.75) return 3;
  if (ratio < 1) return 4;
  return 5;
}

function touch(data) {
  data.updatedAt = nowStamp();
  return data;
}

function nextOrder(data) {
  return data.purposes.reduce((max, p) => Math.max(max, p.order), -1) + 1;
}

export function addPurpose(data, title, day = todayISO()) {
  const purpose = {
    id: newId(),
    title: title.trim(),
    order: nextOrder(data),
    periods: [{ from: day, until: null }],
    updatedAt: nowStamp(),
  };
  data.purposes.push(purpose);
  return touch(data);
}

export function renamePurpose(data, id, title) {
  const purpose = data.purposes.find((p) => p.id === id);
  if (!purpose) return data;
  purpose.title = title.trim() || purpose.title;
  purpose.updatedAt = nowStamp();
  return touch(data);
}

export function archivePurpose(data, id, day = todayISO()) {
  const purpose = data.purposes.find((p) => p.id === id);
  if (!purpose) return data;
  const open = purpose.periods.find((period) => period.until == null);
  if (!open) return data;
  open.until = day;
  purpose.updatedAt = nowStamp();
  return touch(data);
}

export function restorePurpose(data, id, day = todayISO()) {
  const purpose = data.purposes.find((p) => p.id === id);
  if (!purpose || !isArchived(purpose)) return data;
  purpose.periods.push({ from: day, until: null });
  purpose.order = nextOrder(data);
  purpose.updatedAt = nowStamp();
  return touch(data);
}

export function movePurpose(data, id, direction) {
  const list = activePurposes(data);
  const index = list.findIndex((p) => p.id === id);
  const swapWith = index + direction;
  if (index < 0 || swapWith < 0 || swapWith >= list.length) return data;
  const a = list[index];
  const b = list[swapWith];
  const order = a.order;
  a.order = b.order;
  b.order = order;
  const stamp = nowStamp();
  a.updatedAt = stamp;
  b.updatedAt = stamp;
  return touch(data);
}

export function setMark(data, day, purposeId, done) {
  if (!data.days[day]) data.days[day] = { updatedAt: nowStamp(), marks: {} };
  const stamp = nowStamp();
  data.days[day].marks[purposeId] = { done: Boolean(done), at: stamp };
  data.days[day].updatedAt = stamp;
  return touch(data);
}

function later(a, b) {
  if (!a) return b;
  if (!b) return a;
  return a >= b ? a : b;
}

export function merge(localRaw, remoteRaw) {
  const local = normalize(localRaw);
  const remote = normalize(remoteRaw);
  const purposes = new Map();
  for (const purpose of [...remote.purposes, ...local.purposes]) {
    const prev = purposes.get(purpose.id);
    if (!prev || purpose.updatedAt >= prev.updatedAt) purposes.set(purpose.id, clone(purpose));
  }
  const days = {};
  const dayKeys = new Set([...Object.keys(local.days), ...Object.keys(remote.days)]);
  for (const day of dayKeys) {
    const a = local.days[day];
    const b = remote.days[day];
    const marks = {};
    const ids = new Set([...Object.keys(a?.marks || {}), ...Object.keys(b?.marks || {})]);
    for (const id of ids) {
      const left = a?.marks?.[id];
      const right = b?.marks?.[id];
      if (!left) marks[id] = clone(right);
      else if (!right) marks[id] = clone(left);
      else marks[id] = clone(left.at >= right.at ? left : right);
    }
    days[day] = {
      updatedAt: later(a?.updatedAt, b?.updatedAt) || nowStamp(),
      marks,
    };
  }
  return {
    version: DATA_VERSION,
    updatedAt: later(local.updatedAt, remote.updatedAt) || nowStamp(),
    purposes: [...purposes.values()],
    days,
  };
}

export function serialize(data) {
  const normalized = normalize(data);
  const purposes = normalized.purposes
    .slice()
    .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))
    .map((p) => ({
      id: p.id,
      title: p.title,
      order: p.order,
      periods: p.periods.map((period) => ({ from: period.from, until: period.until })),
      updatedAt: p.updatedAt,
    }));
  const days = {};
  for (const day of Object.keys(normalized.days).sort()) {
    const marks = {};
    for (const id of Object.keys(normalized.days[day].marks).sort()) {
      marks[id] = normalized.days[day].marks[id];
    }
    days[day] = { updatedAt: normalized.days[day].updatedAt, marks };
  }
  return JSON.stringify(
    {
      version: DATA_VERSION,
      updatedAt: normalized.updatedAt,
      purposes,
      days,
    },
    null,
    2,
  ) + "\n";
}

export function sameContent(a, b) {
  return serialize(a) === serialize(b);
}

export function lastArchivedOn(purpose) {
  const closed = purpose.periods.filter((period) => period.until).map((period) => period.until);
  return closed.sort(compareISO).at(-1) || null;
}
