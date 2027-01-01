/** Daily journal entries: one Markdown file per day, YAML front matter, merge. */

import { nowStamp } from "./dates.js";

export const JOURNAL_DIR = "journal";
export const JOURNAL_KIND = "daily";
export const MOOD_MIN = 1;
export const MOOD_MAX = 5;

export const MOODS = [
  { value: 1, emoji: "😞", label: "Muy mal" },
  { value: 2, emoji: "😕", label: "Mal" },
  { value: 3, emoji: "😐", label: "Regular" },
  { value: 4, emoji: "🙂", label: "Bien" },
  { value: 5, emoji: "😄", label: "Muy bien" },
];

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const FILE_RE = /^(\d{4}-\d{2}-\d{2})\.md$/;
const KNOWN_KEYS = new Set(["date", "kind", "mood", "updatedAt"]);

export function isJournalDay(day) {
  return DAY_RE.test(day);
}

export function journalPath(day) {
  return `${JOURNAL_DIR}/${day}.md`;
}

export function journalDayFromName(name) {
  const match = FILE_RE.exec(String(name || ""));
  return match ? match[1] : null;
}

export function emptyEntry(day) {
  return {
    date: day,
    kind: JOURNAL_KIND,
    mood: null,
    body: "",
    extra: {},
    updatedAt: null,
    sha: null,
    dirty: false,
    loaded: false,
    conflict: false,
    base: null,
  };
}

export function emptyJournal() {
  return {
    entries: {},
    index: { dates: [], fetchedAt: null },
  };
}

export function cloneEntry(entry) {
  return JSON.parse(JSON.stringify(entry));
}

export function normalizeMood(value) {
  if (value == null || value === "") return null;
  const n = Number(value);
  if (!Number.isInteger(n) || n < MOOD_MIN || n > MOOD_MAX) return null;
  return n;
}

export function moodInfo(value) {
  const mood = normalizeMood(value);
  return MOODS.find((item) => item.value === mood) || null;
}

export function hasJournalContent(entry) {
  if (!entry) return false;
  return Boolean(String(entry.body || "").trim() || normalizeMood(entry.mood));
}

export function snapshot(entry) {
  return {
    mood: normalizeMood(entry?.mood),
    body: String(entry?.body || ""),
    extra: { ...(entry?.extra || {}) },
    updatedAt: entry?.updatedAt || null,
    sha: entry?.sha || null,
  };
}

function parseScalar(raw) {
  const value = String(raw ?? "").trim();
  if (value === "" || value === "null" || value === "~") return null;
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    return value.slice(1, -1);
  }
  if (/^-?\d+$/.test(value)) return Number(value);
  return value;
}

function dumpScalar(value) {
  if (value == null) return "null";
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  const text = String(value);
  if (text === "" || /[:#\n"'{}[\],&*?]|^\s|\s$/.test(text)) {
    return JSON.stringify(text);
  }
  return text;
}

export function parseJournal(text, day) {
  const entry = emptyEntry(day);
  entry.loaded = true;
  const raw = String(text || "").replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
  const lines = raw.split("\n");
  if (lines[0] !== "---") {
    entry.body = raw.replace(/\n$/, "");
    return entry;
  }
  let close = -1;
  for (let i = 1; i < lines.length; i++) {
    if (lines[i] === "---") {
      close = i;
      break;
    }
  }
  if (close < 0) {
    entry.body = raw.replace(/\n$/, "");
    return entry;
  }
  const yaml = lines.slice(1, close).join("\n");
  let body = lines.slice(close + 1).join("\n");
  body = body.replace(/^\n+/, "");
  entry.body = body.replace(/\n$/, "");
  const extra = {};
  for (const line of yaml.split("\n")) {
    if (!line.trim() || line.trim().startsWith("#")) continue;
    const cut = line.indexOf(":");
    if (cut < 1) continue;
    const key = line.slice(0, cut).trim();
    const value = parseScalar(line.slice(cut + 1));
    if (key === "date" && typeof value === "string" && isJournalDay(value)) entry.date = value;
    else if (key === "kind" && typeof value === "string" && value.trim()) entry.kind = value.trim();
    else if (key === "mood") entry.mood = normalizeMood(value);
    else if (key === "updatedAt" && typeof value === "string") entry.updatedAt = value;
    else extra[key] = value;
  }
  entry.extra = extra;
  if (!isJournalDay(entry.date)) entry.date = day;
  return entry;
}

export function serializeJournal(entry) {
  const day = isJournalDay(entry?.date) ? entry.date : "";
  const lines = ["---", `date: ${day}`, `kind: ${entry?.kind || JOURNAL_KIND}`];
  const mood = normalizeMood(entry?.mood);
  if (mood) lines.push(`mood: ${mood}`);
  if (entry?.updatedAt) lines.push(`updatedAt: ${dumpScalar(entry.updatedAt)}`);
  const extra = entry?.extra && typeof entry.extra === "object" ? entry.extra : {};
  for (const key of Object.keys(extra).sort()) {
    if (KNOWN_KEYS.has(key)) continue;
    lines.push(`${key}: ${dumpScalar(extra[key])}`);
  }
  lines.push("---", "");
  const body = String(entry?.body || "").replace(/\s+$/, "");
  return body ? `${lines.join("\n")}\n${body}\n` : `${lines.join("\n")}\n`;
}

export function sameJournal(a, b) {
  return serializeJournal(a) === serializeJournal(b);
}

function containedMerge(a, b) {
  const left = String(a || "");
  const right = String(b || "");
  if (left === right) return left;
  if (!left.trim()) return right;
  if (!right.trim()) return left;
  if (left.includes(right)) return left;
  if (right.includes(left)) return right;
  return null;
}

export function conflictBody(localBody, remoteBody) {
  const local = String(localBody || "").replace(/\s+$/, "");
  const remote = String(remoteBody || "").replace(/\s+$/, "");
  return [
    local,
    "",
    "-----",
    "Otra versión (otro dispositivo). Revisa y deja un solo texto.",
    "-----",
    "",
    remote,
  ].join("\n");
}

function mergeExtra(localExtra, remoteExtra, baseExtra) {
  const keys = new Set([
    ...Object.keys(localExtra || {}),
    ...Object.keys(remoteExtra || {}),
    ...Object.keys(baseExtra || {}),
  ]);
  const extra = {};
  for (const key of keys) {
    const local = localExtra?.[key];
    const remote = remoteExtra?.[key];
    const base = baseExtra?.[key];
    if (local === remote) {
      if (local !== undefined) extra[key] = local;
    } else if (base !== undefined && local === base) extra[key] = remote;
    else if (base !== undefined && remote === base) extra[key] = local;
    else if (local !== undefined) extra[key] = local;
    else if (remote !== undefined) extra[key] = remote;
  }
  return extra;
}

function pickMood(local, remote, base) {
  const a = normalizeMood(local);
  const b = normalizeMood(remote);
  const prev = normalizeMood(base);
  if (a === b) return { mood: a, conflict: false };
  if (base && a === prev) return { mood: b, conflict: false };
  if (base && b === prev) return { mood: a, conflict: false };
  if (a && !b) return { mood: a, conflict: false };
  if (b && !a) return { mood: b, conflict: false };
  return { mood: a || b, conflict: Boolean(a && b && a !== b) };
}

export function mergeJournal(localRaw, remoteRaw, baseRaw = null) {
  const local = localRaw || emptyEntry(remoteRaw?.date);
  const remote = remoteRaw || emptyEntry(local.date);
  const base = baseRaw || null;
  const day = local.date || remote.date;
  const merged = emptyEntry(day);
  merged.kind = local.kind || remote.kind || JOURNAL_KIND;
  merged.loaded = true;
  merged.sha = remote.sha || local.sha || null;

  const localBody = String(local.body || "");
  const remoteBody = String(remote.body || "");
  const baseBody = base ? String(base.body || "") : null;
  let body = localBody;
  let conflict = false;

  if (localBody === remoteBody) body = localBody;
  else if (base && localBody === baseBody) body = remoteBody;
  else if (base && remoteBody === baseBody) body = localBody;
  else {
    const contained = containedMerge(localBody, remoteBody);
    if (contained != null) body = contained;
    else {
      body = conflictBody(localBody, remoteBody);
      conflict = true;
    }
  }

  const moodPick = pickMood(local.mood, remote.mood, base?.mood);
  if (moodPick.conflict) conflict = true;
  merged.mood = moodPick.mood;
  merged.body = body;
  merged.extra = mergeExtra(local.extra, remote.extra, base?.extra);
  merged.updatedAt = later(local.updatedAt, remote.updatedAt) || nowStamp();
  merged.conflict = conflict;
  merged.dirty = !sameJournal(merged, remote);
  merged.base = snapshot({ ...remote, sha: remote.sha });
  return merged;
}

function later(a, b) {
  if (!a) return b;
  if (!b) return a;
  return a >= b ? a : b;
}

export function touchEntry(entry, patch = {}) {
  const next = { ...entry, ...patch };
  next.mood = normalizeMood(next.mood);
  next.body = String(next.body || "");
  next.updatedAt = nowStamp();
  next.dirty = true;
  next.loaded = true;
  return next;
}

export function datesWithNotes(journal) {
  const dates = new Set(journal?.index?.dates || []);
  for (const [day, entry] of Object.entries(journal?.entries || {})) {
    if (!isJournalDay(day)) continue;
    if (entry?.loaded) {
      if (hasJournalContent(entry)) dates.add(day);
      else dates.delete(day);
    } else if (hasJournalContent(entry)) {
      dates.add(day);
    }
  }
  return dates;
}

export function journalDirty(journal) {
  return Object.values(journal?.entries || {}).some((entry) => entry?.dirty);
}

export function pendingDays(journal) {
  return Object.keys(journal?.entries || {})
    .filter((day) => journal.entries[day]?.dirty)
    .sort();
}

export function normalizeJournal(raw) {
  const journal = emptyJournal();
  if (!raw || typeof raw !== "object") return journal;
  const dates = Array.isArray(raw.index?.dates)
    ? raw.index.dates.filter((day) => isJournalDay(day)).sort()
    : [];
  journal.index = {
    dates: [...new Set(dates)],
    fetchedAt: typeof raw.index?.fetchedAt === "string" ? raw.index.fetchedAt : null,
  };
  if (raw.entries && typeof raw.entries === "object") {
    for (const [day, value] of Object.entries(raw.entries)) {
      if (!isJournalDay(day) || !value || typeof value !== "object") continue;
      const entry = emptyEntry(day);
      entry.kind = typeof value.kind === "string" && value.kind.trim() ? value.kind.trim() : JOURNAL_KIND;
      entry.mood = normalizeMood(value.mood);
      entry.body = typeof value.body === "string" ? value.body : "";
      entry.extra = value.extra && typeof value.extra === "object" ? { ...value.extra } : {};
      entry.updatedAt = typeof value.updatedAt === "string" ? value.updatedAt : null;
      entry.sha = typeof value.sha === "string" ? value.sha : null;
      entry.dirty = Boolean(value.dirty);
      entry.loaded = Boolean(value.loaded);
      entry.conflict = Boolean(value.conflict);
      entry.base = value.base && typeof value.base === "object" ? snapshot(value.base) : null;
      journal.entries[day] = entry;
    }
  }
  return journal;
}
