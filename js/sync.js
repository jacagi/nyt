/** Pull, merge by day and retry on SHA conflicts so two devices keep both marks and notes. */

import { GitHubError, deleteFile, listDir, readFile, writeFile } from "./github.js";
import {
  JOURNAL_DIR,
  datesWithNotes,
  emptyEntry,
  hasJournalContent,
  journalDayFromName,
  journalDirty,
  journalPath,
  mergeJournal,
  parseJournal,
  pendingDays,
  sameJournal,
  serializeJournal,
  snapshot,
} from "./journal.js";
import { merge, normalize, sameContent, serialize } from "./model.js";

const MAX_ATTEMPTS = 6;

export async function pullAndMerge(settings, cache) {
  if (!settings.token) {
    return { cache, status: "local", message: "Sin token: los datos se quedan en este dispositivo." };
  }
  const remote = await readFile(settings);
  if (remote.missing) {
    return {
      cache: { ...cache, sha: null, dirty: true },
      status: cache.dirty || hasContent(cache.data) ? "pending" : "empty",
      message: "El archivo de datos aún no existe. Se creará al sincronizar.",
    };
  }
  let remoteData;
  try {
    remoteData = normalize(JSON.parse(remote.text || "{}"));
  } catch {
    throw new GitHubError(422, "El archivo remoto no es un JSON válido.");
  }
  const merged = merge(cache.data, remoteData);
  const dirty = cache.dirty || !sameContent(merged, remoteData);
  return {
    cache: {
      data: merged,
      sha: remote.sha,
      dirty,
      syncedAt: dirty ? cache.syncedAt : new Date().toISOString(),
    },
    status: dirty ? "pending" : "synced",
    message: dirty ? "Hay cambios locales por subir." : "Sincronizado.",
  };
}

export async function pushWithRetry(settings, cache) {
  if (!settings.token) {
    return { cache, status: "local", message: "Sin token: los datos se quedan en este dispositivo." };
  }
  let current = { ...cache, data: normalize(cache.data) };
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const remote = await readFile(settings);
    if (!remote.missing) {
      let remoteData;
      try {
        remoteData = normalize(JSON.parse(remote.text || "{}"));
      } catch {
        throw new GitHubError(422, "El archivo remoto no es un JSON válido.");
      }
      current = {
        ...current,
        data: merge(current.data, remoteData),
        sha: remote.sha,
      };
      if (sameContent(current.data, remoteData)) {
        return {
          cache: { ...current, dirty: false, syncedAt: new Date().toISOString() },
          status: "synced",
          message: "Sincronizado.",
        };
      }
    } else {
      current = { ...current, sha: null };
    }
    try {
      const written = await writeFile(
        settings,
        serialize(current.data),
        current.sha,
        current.sha ? "Actualiza el seguimiento de propósitos" : "Crea el seguimiento de propósitos",
      );
      return {
        cache: {
          data: current.data,
          sha: written.sha,
          dirty: false,
          syncedAt: new Date().toISOString(),
        },
        status: "synced",
        message: "Sincronizado.",
      };
    } catch (err) {
      if (err instanceof GitHubError && err.status === 409 && attempt < MAX_ATTEMPTS) continue;
      throw err;
    }
  }
  throw new GitHubError(409, "No se pudo guardar tras varios intentos. Vuelve a sincronizar.");
}

export async function refreshJournalIndex(settings, journal) {
  const listed = await listDir(settings, JOURNAL_DIR);
  const dates = listed.files
    .filter((file) => file && file.type === "file")
    .map((file) => journalDayFromName(file.name))
    .filter(Boolean)
    .sort();
  const next = {
    ...journal,
    index: { dates, fetchedAt: new Date().toISOString() },
    entries: { ...journal.entries },
  };
  for (const day of dates) {
    if (!next.entries[day]) next.entries[day] = emptyEntry(day);
  }
  return next;
}

export async function pullJournalDay(settings, journal, day) {
  const current = journal.entries[day] ? { ...journal.entries[day] } : emptyEntry(day);
  const remote = await readFile(settings, journalPath(day));
  const next = { ...journal, entries: { ...journal.entries } };
  if (remote.missing) {
    if (current.dirty && hasJournalContent(current)) {
      next.entries[day] = { ...current, sha: null, loaded: true };
      return next;
    }
    if (current.dirty && !hasJournalContent(current)) {
      next.entries[day] = { ...emptyEntry(day), loaded: true };
      next.index = {
        ...next.index,
        dates: next.index.dates.filter((item) => item !== day),
      };
      return next;
    }
    next.entries[day] = { ...emptyEntry(day), loaded: true };
    next.index = {
      ...next.index,
      dates: next.index.dates.filter((item) => item !== day),
    };
    return next;
  }
  const remoteEntry = parseJournal(remote.text, day);
  remoteEntry.sha = remote.sha;
  remoteEntry.loaded = true;
  remoteEntry.base = snapshot(remoteEntry);
  if (!current.dirty) {
    next.entries[day] = {
      ...remoteEntry,
      dirty: false,
      conflict: false,
    };
    if (hasJournalContent(remoteEntry) && !next.index.dates.includes(day)) {
      next.index = { ...next.index, dates: [...next.index.dates, day].sort() };
    }
    return next;
  }
  if (current.sha && current.sha === remote.sha) {
    next.entries[day] = { ...current, loaded: true };
    return next;
  }
  const merged = mergeJournal(current, remoteEntry, current.base);
  merged.sha = remote.sha;
  merged.dirty = !sameJournal(merged, remoteEntry);
  merged.loaded = true;
  next.entries[day] = merged;
  return next;
}

export async function pushJournalDay(settings, journal, day) {
  let current = journal.entries[day] ? { ...journal.entries[day] } : emptyEntry(day);
  const next = { ...journal, entries: { ...journal.entries }, index: { ...journal.index, dates: [...journal.index.dates] } };
  if (!current.dirty) {
    next.entries[day] = current;
    return next;
  }
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const remote = await readFile(settings, journalPath(day));
    if (!remote.missing) {
      const remoteEntry = parseJournal(remote.text, day);
      remoteEntry.sha = remote.sha;
      remoteEntry.base = snapshot(remoteEntry);
      if (current.sha && current.sha !== remote.sha) {
        current = mergeJournal(current, remoteEntry, current.base);
        current.sha = remote.sha;
      } else if (!current.sha) {
        current = mergeJournal(current, remoteEntry, current.base);
        current.sha = remote.sha;
      } else if (sameJournal(current, remoteEntry) && !current.conflict) {
        current = {
          ...remoteEntry,
          dirty: false,
          conflict: false,
          loaded: true,
          sha: remote.sha,
          base: snapshot(remoteEntry),
        };
        next.entries[day] = current;
        rememberDate(next, day, hasJournalContent(current));
        return next;
      } else {
        current = { ...current, sha: remote.sha };
      }
      if (sameJournal(current, remoteEntry) && hasJournalContent(current)) {
        current = {
          ...current,
          dirty: false,
          sha: remote.sha,
          loaded: true,
          base: snapshot({ ...current, sha: remote.sha }),
        };
        next.entries[day] = current;
        rememberDate(next, day, true);
        return next;
      }
    } else {
      current = { ...current, sha: null };
    }

    try {
      if (!hasJournalContent(current)) {
        if (current.sha) {
          await deleteFile(
            settings,
            current.sha,
            `Borra la nota del ${day}`,
            journalPath(day),
          );
        }
        current = { ...emptyEntry(day), loaded: true };
        next.entries[day] = current;
        rememberDate(next, day, false);
        return next;
      }
      const written = await writeFile(
        settings,
        serializeJournal(current),
        current.sha,
        current.sha ? `Actualiza la nota del ${day}` : `Crea la nota del ${day}`,
        journalPath(day),
      );
      current = {
        ...current,
        sha: written.sha,
        dirty: false,
        loaded: true,
        base: snapshot({ ...current, sha: written.sha }),
      };
      next.entries[day] = current;
      rememberDate(next, day, true);
      return next;
    } catch (err) {
      if (err instanceof GitHubError && err.status === 409 && attempt < MAX_ATTEMPTS) {
        current = { ...current, sha: null, dirty: true };
        continue;
      }
      throw err;
    }
  }
  throw new GitHubError(409, "No se pudo guardar la nota tras varios intentos. Vuelve a sincronizar.");
}

function rememberDate(journal, day, present) {
  const dates = new Set(journal.index.dates);
  if (present) dates.add(day);
  else dates.delete(day);
  journal.index = { ...journal.index, dates: [...dates].sort() };
}

export async function syncJournal(settings, journal, visibleDays = []) {
  if (!settings.token) return journal;
  let next = await refreshJournalIndex(settings, journal);
  const days = new Set([...pendingDays(next), ...visibleDays.filter(Boolean)]);
  for (const day of [...days].sort()) {
    if (next.entries[day]?.dirty) next = await pushJournalDay(settings, next, day);
    else next = await pullJournalDay(settings, next, day);
  }
  next.index = {
    ...next.index,
    dates: [...datesWithNotes(next)].sort(),
  };
  return next;
}

export async function syncNow(settings, cache, journal = null, visibleDays = []) {
  if (!settings.token) {
    return {
      cache,
      journal,
      status: "local",
      message: "Sin token: los datos se quedan en este dispositivo.",
    };
  }
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return {
      cache,
      journal,
      status: "offline",
      message: "Sin conexión. Se sincronizará al recuperarla.",
    };
  }
  const pulled = await pullAndMerge(settings, cache);
  let nextCache = pulled.cache;
  let status = pulled.status;
  let message = pulled.message;
  if (pulled.cache.dirty || pulled.status === "empty") {
    if (!pulled.cache.dirty && pulled.status === "empty" && !hasContent(pulled.cache.data)) {
      status = "synced";
      message = "Aún no hay datos remotos.";
    } else {
      const pushed = await pushWithRetry(settings, pulled.cache);
      nextCache = pushed.cache;
      status = pushed.status;
      message = pushed.message;
    }
  }
  let nextJournal = journal;
  if (journal) {
    nextJournal = await syncJournal(settings, journal, visibleDays);
    if (journalDirty(nextJournal) || nextCache.dirty) {
      status = "pending";
      message = "Hay cambios locales por subir.";
    } else if (status !== "error") {
      status = "synced";
      message = "Sincronizado.";
    }
  }
  return { cache: nextCache, journal: nextJournal, status, message };
}

function hasContent(data) {
  return Boolean(data?.purposes?.length || Object.keys(data?.days || {}).length);
}
