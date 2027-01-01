/** Device-only persistence. The GitHub token never leaves localStorage. */

import { emptyJournal, normalizeJournal } from "./journal.js";
import { emptyData, normalize } from "./model.js";

const PREFIX = "nyt.";

export const DEFAULT_SETTINGS = {
  owner: "jacagi",
  repo: "nyt-data",
  branch: "master",
  path: "nyt.json",
  token: "",
};

function read(key, fallback = null) {
  try {
    const value = localStorage.getItem(PREFIX + key);
    return value == null ? fallback : value;
  } catch {
    return fallback;
  }
}

function write(key, value) {
  try {
    localStorage.setItem(PREFIX + key, value);
  } catch {
    /* private mode or quota */
  }
}

function remove(key) {
  try {
    localStorage.removeItem(PREFIX + key);
  } catch {
    /* ignore */
  }
}

export function loadSettings() {
  let stored = {};
  try {
    stored = JSON.parse(read("settings", "{}")) || {};
  } catch {
    stored = {};
  }
  return {
    owner: String(stored.owner || DEFAULT_SETTINGS.owner).trim() || DEFAULT_SETTINGS.owner,
    repo: String(stored.repo || DEFAULT_SETTINGS.repo).trim() || DEFAULT_SETTINGS.repo,
    branch: String(stored.branch || DEFAULT_SETTINGS.branch).trim() || DEFAULT_SETTINGS.branch,
    path: String(stored.path || DEFAULT_SETTINGS.path).trim() || DEFAULT_SETTINGS.path,
    token: String(stored.token || ""),
  };
}

export function saveSettings(settings) {
  write(
    "settings",
    JSON.stringify({
      owner: settings.owner.trim(),
      repo: settings.repo.trim(),
      branch: settings.branch.trim(),
      path: settings.path.trim(),
      token: settings.token,
    }),
  );
}

export function clearToken() {
  const settings = loadSettings();
  settings.token = "";
  saveSettings(settings);
}

export function loadCache() {
  try {
    const raw = read("cache");
    if (!raw) {
      return { data: emptyData(), sha: null, dirty: false, syncedAt: null };
    }
    const parsed = JSON.parse(raw);
    return {
      data: normalize(parsed.data),
      sha: parsed.sha || null,
      dirty: Boolean(parsed.dirty),
      syncedAt: parsed.syncedAt || null,
    };
  } catch {
    return { data: emptyData(), sha: null, dirty: false, syncedAt: null };
  }
}

export function saveCache(cache) {
  write(
    "cache",
    JSON.stringify({
      data: cache.data,
      sha: cache.sha,
      dirty: Boolean(cache.dirty),
      syncedAt: cache.syncedAt,
    }),
  );
}

export function loadJournal() {
  try {
    const raw = read("journal");
    if (!raw) return emptyJournal();
    return normalizeJournal(JSON.parse(raw));
  } catch {
    return emptyJournal();
  }
}

export function saveJournal(journal) {
  const normalized = normalizeJournal(journal);
  write(
    "journal",
    JSON.stringify({
      entries: normalized.entries,
      index: normalized.index,
    }),
  );
}

export function repoSlug(settings) {
  return `${settings.owner}/${settings.repo}`;
}
