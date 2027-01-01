import {
  WEEKDAYS,
  addDays,
  formatLong,
  formatMonth,
  formatShort,
  todayISO,
  yearGrid,
  yearOf,
} from "./dates.js";

import {
  activePurposes,
  addPurpose,
  archivePurpose,
  archivedPurposes,
  dayScore,
  isDone,
  lastArchivedOn,
  movePurpose,
  purposesForDay,
  renamePurpose,
  restorePurpose,
  setMark,
} from "./model.js";
import {
  MOODS,
  datesWithNotes,
  emptyEntry,
  hasJournalContent,
  journalDirty,
  moodInfo,
  touchEntry,
} from "./journal.js";
import { clearToken, loadCache, loadJournal, loadSettings, repoSlug, saveCache, saveJournal, saveSettings } from "./storage.js";
import { pullJournalDay, syncNow } from "./sync.js";

const state = {
  settings: loadSettings(),
  cache: loadCache(),
  journal: loadJournal(),
  view: "today",
  day: todayISO(),
  year: yearOf(todayISO()),
  selectedDay: todayISO(),
  editingId: null,
  syncing: false,
  status: "local",
  message: "",
  noteDay: null,
  noteSaving: false,
};

const $ = (id) => document.getElementById(id);
const loadingDays = new Set();

function persist() {
  saveCache(state.cache);
  saveJournal(state.journal);
}

function entryFor(day) {
  if (!state.journal.entries[day]) state.journal.entries[day] = emptyEntry(day);
  return state.journal.entries[day];
}

function rememberNoteDate(day, present) {
  const dates = new Set(state.journal.index.dates);
  if (present) dates.add(day);
  else dates.delete(day);
  state.journal.index = { ...state.journal.index, dates: [...dates].sort() };
}

function setStatus(status, message) {
  state.status = status;
  state.message = message || "";
  const labels = {
    local: "Local",
    synced: "Al día",
    pending: "Pendiente",
    offline: "Sin red",
    syncing: "Sync…",
    error: "Error",
    empty: "Sin archivo",
  };
  $("sync-pill").dataset.state = status;
  $("sync-pill").textContent = labels[status] || status;
  $("sync-pill").title = state.message;
  const banner = $("banner");
  if (status === "error" || status === "offline") {
    banner.hidden = false;
    banner.classList.toggle("error", status === "error");
    banner.textContent = state.message;
  } else {
    banner.hidden = true;
  }
  $("settings-status").textContent = state.message;
}

function combinedDirty() {
  return Boolean(state.cache.dirty || journalDirty(state.journal));
}

function markDirty() {
  state.cache.dirty = true;
  persist();
  render();
  scheduleSync();
}

let syncTimer = 0;
function scheduleSync() {
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => {
    runSync();
  }, 600);
}

function visibleJournalDays() {
  if (state.view === "today") return [state.day];
  if (state.view === "calendar") return [state.selectedDay];
  return [];
}

async function runSync() {
  if (state.syncing) return;
  flushNote();
  if (!state.settings.token) {
    setStatus("local", "Sin token: los datos se quedan en este dispositivo.");
    renderNoteStatus();
    return;
  }
  state.syncing = true;
  setStatus("syncing", "Sincronizando…");
  renderNoteStatus();
  try {
    const result = await syncNow(state.settings, state.cache, state.journal, visibleJournalDays());
    state.cache = result.cache;
    if (result.journal) state.journal = result.journal;
    persist();
    setStatus(result.status, result.message);
    render();
  } catch (err) {
    const offline = err.status === 0 || navigator.onLine === false;
    setStatus(offline ? "offline" : "error", err.message || "No se pudo sincronizar.");
    renderNoteStatus();
  } finally {
    state.syncing = false;
  }
}

function showView(name) {
  flushNote();
  state.view = name;
  for (const view of document.querySelectorAll(".view")) {
    view.classList.toggle("active", view.dataset.view === name);
  }
  for (const button of document.querySelectorAll(".nav button")) {
    if (button.dataset.go === name) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  }
  render();
  if (name === "today") ensureJournalDay(state.day);
  if (name === "calendar") ensureJournalDay(state.selectedDay);
}

function autosizeNote() {
  const note = $("day-note");
  note.style.height = "auto";
  note.style.height = `${Math.max(148, note.scrollHeight)}px`;
}

function renderNoteStatus() {
  const el = $("note-status");
  if (!el) return;
  const entry = entryFor(state.day);
  let status = "saved";
  let label = "Guardado";
  if (state.noteSaving) {
    status = "saving";
    label = "Guardando…";
  } else if (entry.conflict) {
    status = "conflict";
    label = "Revisar fusión";
  } else if (!entry.loaded && state.settings.token && navigator.onLine !== false) {
    status = "saving";
    label = "Cargando…";
  } else if (state.syncing && entry.dirty) {
    status = "saving";
    label = "Sincronizando…";
  } else if (entry.dirty && state.settings.token) {
    status = "pending";
    label = navigator.onLine === false ? "Pendiente · sin red" : "Pendiente";
  } else if (entry.dirty) {
    status = "saved";
    label = "Guardado en este dispositivo";
  } else if (state.settings.token && entry.sha) {
    status = "synced";
    label = "Sincronizado";
  } else if (!hasJournalContent(entry)) {
    label = "Vacío";
  }
  el.dataset.state = status;
  el.textContent = label;
}

function renderMood(day) {
  const root = $("mood-picker");
  const current = entryFor(day).mood;
  if (!root.childElementCount) {
    for (const mood of MOODS) {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.mood = String(mood.value);
      button.textContent = mood.emoji;
      button.title = mood.label;
      button.setAttribute("aria-label", mood.label);
      button.addEventListener("click", () => setMood(Number(button.dataset.mood)));
      root.append(button);
    }
  }
  for (const button of root.querySelectorAll("button")) {
    button.setAttribute("aria-pressed", String(Number(button.dataset.mood) === current));
  }
}

function renderJournal() {
  const day = state.day;
  const entry = entryFor(day);
  const note = $("day-note");
  const focused = document.activeElement === note;
  if (state.noteDay !== day) {
    note.value = entry.body || "";
    state.noteDay = day;
    autosizeNote();
  } else if (!focused && note.value !== (entry.body || "")) {
    note.value = entry.body || "";
    autosizeNote();
  }
  renderMood(day);
  $("note-conflict").hidden = !entry.conflict;
  const loading = !entry.loaded && Boolean(state.settings.token) && navigator.onLine !== false;
  $("day-note").disabled = day > todayISO() || loading;
  for (const button of $("mood-picker").querySelectorAll("button")) {
    button.disabled = day > todayISO() || loading;
  }
  renderNoteStatus();
  if (!entry.loaded) ensureJournalDay(day);
}

function setMood(value) {
  const day = state.day;
  if (day > todayISO()) return;
  flushNote();
  const entry = entryFor(day);
  const next = entry.mood === value ? null : value;
  state.journal.entries[day] = touchEntry(entry, { mood: next, conflict: false });
  rememberNoteDate(day, hasJournalContent(state.journal.entries[day]));
  persist();
  renderMood(day);
  renderNoteStatus();
  scheduleSync();
}

let noteTimer = 0;
function scheduleNoteSave() {
  state.noteSaving = true;
  renderNoteStatus();
  clearTimeout(noteTimer);
  noteTimer = setTimeout(() => flushNote(), 500);
}

function flushNote() {
  clearTimeout(noteTimer);
  const day = state.noteDay || state.day;
  const note = $("day-note");
  if (!note || day > todayISO()) {
    state.noteSaving = false;
    return;
  }
  const body = note.value;
  const entry = entryFor(day);
  state.noteSaving = false;
  if ((entry.body || "") === body) {
    renderNoteStatus();
    return;
  }
  if (!entry.loaded && !String(body).trim() && !entry.dirty) {
    renderNoteStatus();
    return;
  }
  state.journal.entries[day] = touchEntry(entry, { body, conflict: false });
  rememberNoteDate(day, hasJournalContent(state.journal.entries[day]));
  persist();
  renderNoteStatus();
  scheduleSync();
}

async function ensureJournalDay(day) {
  if (!day || day > todayISO()) return;
  const entry = entryFor(day);
  if (!state.settings.token || navigator.onLine === false) {
    if (!entry.loaded) {
      state.journal.entries[day] = { ...entry, loaded: true };
      persist();
      if (state.view === "today" && state.day === day) renderJournal();
      if (state.view === "calendar" && state.selectedDay === day) renderDetail();
    }
    return;
  }
  if (entry.loaded || entry.dirty) return;
  if (loadingDays.has(day)) return;
  loadingDays.add(day);
  try {
    state.journal = await pullJournalDay(state.settings, state.journal, day);
    persist();
    if (state.view === "today" && state.day === day) renderJournal();
    if (state.view === "calendar") renderCalendar();
  } catch (err) {
    const current = entryFor(day);
    if (!current.loaded) {
      state.journal.entries[day] = { ...current, loaded: true };
      persist();
    }
    if (err.status !== 0) setStatus("error", err.message || "No se pudo cargar la nota.");
    if (state.view === "today" && state.day === day) renderJournal();
  } finally {
    loadingDays.delete(day);
  }
}

function renderToday() {
  const today = todayISO();
  if (state.day > today) state.day = today;
  $("today-title").textContent = state.day === today ? "Hoy" : formatLong(state.day);
  $("today-date").textContent = formatLong(state.day);
  $("next-day").disabled = state.day >= today;
  $("go-today").hidden = state.day === today;
  $("go-today").parentElement.hidden = state.day === today;
  const score = dayScore(state.cache.data, state.day);
  $("today-count").textContent = `${score.done} / ${score.applicable}`;
  $("today-caption").textContent = score.applicable
    ? `${Math.round((score.ratio || 0) * 100)} % cumplido`
    : state.day === today
      ? "Añade propósitos para empezar a marcar el día."
      : "No había propósitos activos este día.";
  $("today-bar").style.width = `${Math.round((score.ratio || 0) * 100)}%`;
  renderDayList($("today-list"), state.day);
  renderJournal();
}

function renderDayList(root, day) {
  const list = purposesForDay(state.cache.data, day);
  root.replaceChildren();
  if (!list.length) {
    const empty = document.createElement("p");
    empty.className = "empty";
    empty.textContent = day === todayISO()
      ? "Aún no hay propósitos. Añádelos en la pestaña Propósitos."
      : "Ese día no había propósitos activos.";
    root.append(empty);
    return;
  }
  for (const purpose of list) {
    const done = isDone(state.cache.data, day, purpose.id);
    const button = document.createElement("button");
    button.type = "button";
    button.className = "item";
    button.setAttribute("aria-pressed", String(done));
    button.innerHTML = `<span class="check" aria-hidden="true">✓</span><span class="title"></span>`;
    button.querySelector(".title").textContent = purpose.title;
    button.addEventListener("click", () => {
      setMark(state.cache.data, day, purpose.id, !done);
      markDirty();
    });
    root.append(button);
  }
}

function monthLabelForWeek(week, weekIndex, year) {
  const firstOfMonth = week.find((day) => yearOf(day) === year && day.endsWith("-01"));
  if (firstOfMonth) return formatMonth(year, Number(firstOfMonth.slice(5, 7)) - 1);
  if (weekIndex === 0) {
    const firstInYear = week.find((day) => yearOf(day) === year);
    if (firstInYear) return formatMonth(year, Number(firstInYear.slice(5, 7)) - 1);
  }
  return "";
}

function renderCalendar() {
  $("year-title").textContent = String(state.year);
  if (yearOf(state.selectedDay) !== state.year) {
    const today = todayISO();
    state.selectedDay = yearOf(today) === state.year ? today : `${state.year}-12-31`;
    if (state.selectedDay > today) state.selectedDay = today;
  }
  const weekdays = document.querySelector(".cal-weekdays");
  if (weekdays && !weekdays.childElementCount) {
    weekdays.append(document.createElement("span"));
    for (const name of WEEKDAYS) {
      const label = document.createElement("span");
      label.textContent = name;
      weekdays.append(label);
    }
  }
  const noted = datesWithNotes(state.journal);
  const cal = $("calendar");
  cal.replaceChildren();
  const weeks = yearGrid(state.year);
  const today = todayISO();
  weeks.forEach((week, weekIndex) => {
    const label = document.createElement("div");
    label.className = "month";
    label.textContent = monthLabelForWeek(week, weekIndex, state.year);
    cal.append(label);
    week.forEach((day) => {
      const cell = document.createElement("button");
      cell.type = "button";
      cell.className = "cell";
      if (yearOf(day) !== state.year) {
        cell.classList.add("out");
        cell.tabIndex = -1;
        cal.append(cell);
        return;
      }
      const score = dayScore(state.cache.data, day);
      cell.dataset.level = String(score.level);
      cell.dataset.day = day;
      const noteBit = noted.has(day) ? " · con nota" : "";
      cell.title = `${formatLong(day)} · ${score.applicable ? `${score.done}/${score.applicable}` : "sin datos"}${noteBit}`;
      cell.setAttribute("aria-label", cell.title);
      if (day === today) cell.classList.add("today");
      if (day === state.selectedDay) cell.classList.add("selected");
      if (noted.has(day)) cell.classList.add("has-note");
      if (day > today) cell.disabled = true;
      cell.addEventListener("click", () => {
        state.selectedDay = day;
        renderCalendar();
        ensureJournalDay(day);
      });
      cal.append(cell);
    });
  });
  renderDetail();
  ensureJournalDay(state.selectedDay);
}

function renderDetail() {
  const root = $("day-detail");
  const day = state.selectedDay;
  const today = todayISO();
  root.replaceChildren();
  const title = document.createElement("h3");
  title.className = "detail-title";
  title.textContent = formatLong(day);
  root.append(title);
  if (day > today) {
    const p = document.createElement("p");
    p.className = "hint";
    p.textContent = "Ese día aún no ha llegado.";
    root.append(p);
    return;
  }
  const score = dayScore(state.cache.data, day);
  const summary = document.createElement("p");
  summary.className = "hint";
  summary.textContent = score.applicable
    ? `${score.done} de ${score.applicable} · ${Math.round(score.ratio * 100)} %`
    : "Sin propósitos activos ese día.";
  root.append(summary);
  const list = document.createElement("div");
  list.className = "list detail-list";
  renderDayList(list, day);
  root.append(list);
  root.append(detailJournal(day));
  const open = document.createElement("button");
  open.type = "button";
  open.className = "btn detail-open";
  open.textContent = "Abrir este día";
  open.addEventListener("click", () => {
    state.day = day;
    showView("today");
  });
  root.append(open);
}

function detailJournal(day) {
  const wrap = document.createElement("div");
  wrap.className = "detail-journal";
  const entry = entryFor(day);
  if (!entry.loaded && state.settings.token && navigator.onLine !== false) {
    const loading = document.createElement("p");
    loading.className = "hint";
    loading.textContent = "Cargando nota…";
    wrap.append(loading);
    return wrap;
  }
  const mood = moodInfo(entry.mood);
  if (mood) {
    const line = document.createElement("p");
    line.className = "detail-mood";
    line.textContent = `${mood.emoji} ${mood.label}`;
    wrap.append(line);
  }
  if (entry.conflict) {
    const warn = document.createElement("p");
    warn.className = "conflict-banner";
    warn.textContent = "Esta nota se fusionó con otra versión. Ábrela para revisarla.";
    wrap.append(warn);
  }
  const note = document.createElement("p");
  note.className = entry.body?.trim() ? "detail-note" : "hint";
  note.textContent = entry.body?.trim()
    ? entry.body
    : mood
      ? "Sin texto en la nota."
      : "Sin nota este día.";
  wrap.append(note);
  return wrap;
}

function renderPurposes() {
  const active = $("purpose-list");
  const archived = $("archived-list");
  active.replaceChildren();
  archived.replaceChildren();
  const live = activePurposes(state.cache.data);
  if (!live.length) {
    const empty = document.createElement("p");
    empty.className = "empty";
    empty.textContent = "No hay propósitos activos.";
    active.append(empty);
  }
  live.forEach((purpose, index) => {
    active.append(purposeRow(purpose, index, live.length, false));
  });
  const old = archivedPurposes(state.cache.data);
  if (!old.length) {
    const empty = document.createElement("p");
    empty.className = "empty";
    empty.textContent = "No hay propósitos archivados.";
    archived.append(empty);
  }
  old.forEach((purpose) => archived.append(purposeRow(purpose, 0, 0, true)));
}

function purposeRow(purpose, index, total, archived) {
  const row = document.createElement("div");
  row.className = "purpose";
  const text = document.createElement("div");
  const title = document.createElement("div");
  title.textContent = purpose.title;
  const meta = document.createElement("div");
  meta.className = "meta";
  meta.textContent = archived
    ? `Archivado el ${formatShort(lastArchivedOn(purpose) || purpose.periods[0].from)}`
    : `Desde ${formatShort(purpose.periods.find((p) => p.until == null)?.from || purpose.periods[0].from)}`;
  text.append(title, meta);
  const actions = document.createElement("div");
  actions.className = "actions";
  if (!archived) {
    actions.append(
      iconAction("↑", "Subir", index === 0, () => {
        movePurpose(state.cache.data, purpose.id, -1);
        markDirty();
      }),
      iconAction("↓", "Bajar", index === total - 1, () => {
        movePurpose(state.cache.data, purpose.id, 1);
        markDirty();
      }),
      iconAction("✎", "Editar", false, () => openEdit(purpose)),
      iconAction("Archivar", "Archivar", false, () => {
        archivePurpose(state.cache.data, purpose.id, todayISO());
        markDirty();
      }),
    );
  } else {
    actions.append(
      iconAction("Restaurar", "Restaurar", false, () => {
        restorePurpose(state.cache.data, purpose.id, todayISO());
        markDirty();
      }),
    );
  }
  row.append(text, actions);
  return row;
}

function iconAction(label, aria, disabled, onClick) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "btn";
  button.textContent = label;
  button.setAttribute("aria-label", aria);
  button.disabled = disabled;
  button.addEventListener("click", onClick);
  return button;
}

function openEdit(purpose) {
  state.editingId = purpose.id;
  $("edit-title").value = purpose.title;
  $("edit-dialog").showModal();
  $("edit-title").focus();
}

function fillSettings() {
  $("token").value = state.settings.token;
  $("repo").value = repoSlug(state.settings);
  $("branch").value = state.settings.branch;
  $("path").value = state.settings.path;
}

function parseRepo(value) {
  const [owner, repo] = value.split("/").map((part) => part.trim());
  return { owner: owner || "jacagi", repo: repo || "nyt-data" };
}

function render() {
  if (state.view === "today") renderToday();
  if (state.view === "calendar") renderCalendar();
  if (state.view === "purposes") renderPurposes();
}

function goDay(day) {
  flushNote();
  state.day = day;
  state.noteDay = null;
  renderToday();
}

function bind() {
  document.querySelector(".nav").addEventListener("click", (event) => {
    const button = event.target.closest("button[data-go]");
    if (button) showView(button.dataset.go);
  });
  $("prev-day").addEventListener("click", () => {
    goDay(addDays(state.day, -1));
  });
  $("next-day").addEventListener("click", () => {
    const next = addDays(state.day, 1);
    if (next <= todayISO()) goDay(next);
  });
  $("go-today").addEventListener("click", () => {
    goDay(todayISO());
  });
  $("prev-year").addEventListener("click", () => {
    state.year -= 1;
    renderCalendar();
  });
  $("next-year").addEventListener("click", () => {
    state.year += 1;
    renderCalendar();
  });
  $("day-note").addEventListener("input", () => {
    autosizeNote();
    scheduleNoteSave();
  });
  $("day-note").addEventListener("blur", () => flushNote());
  window.addEventListener("keydown", (event) => {
    if (state.view !== "today") return;
    if (event.target.matches("input, textarea")) return;
    if (event.key === "ArrowLeft") {
      goDay(addDays(state.day, -1));
    } else if (event.key === "ArrowRight") {
      const next = addDays(state.day, 1);
      if (next <= todayISO()) goDay(next);
    }
  });
  $("sync-pill").addEventListener("click", () => runSync());
  $("sync-now").addEventListener("click", () => runSync());
  $("add-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const title = $("new-title").value.trim();
    if (!title) return;
    addPurpose(state.cache.data, title, todayISO());
    $("new-title").value = "";
    markDirty();
  });
  $("edit-form").addEventListener("submit", (event) => {
    const submitter = event.submitter;
    if (submitter?.value === "save" && state.editingId) {
      renamePurpose(state.cache.data, state.editingId, $("edit-title").value);
      markDirty();
    }
    state.editingId = null;
  });
  $("settings-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const parsed = parseRepo($("repo").value);
    state.settings = {
      owner: parsed.owner,
      repo: parsed.repo,
      branch: $("branch").value.trim() || "master",
      path: $("path").value.trim() || "nyt.json",
      token: $("token").value.trim(),
    };
    saveSettings(state.settings);
    fillSettings();
    runSync();
  });
  $("forget-token").addEventListener("click", () => {
    clearToken();
    state.settings = loadSettings();
    fillSettings();
    setStatus("local", "Token olvidado. Los datos locales se conservan.");
  });
  window.addEventListener("online", () => runSync());
  window.addEventListener("pagehide", () => flushNote());
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flushNote();
    if (document.visibilityState === "visible") {
      const today = todayISO();
      if (state.day > today) state.day = today;
      runSync();
      render();
    }
  });
}

async function registerWorker() {
  if (!("serviceWorker" in navigator)) return;
  try {
    await navigator.serviceWorker.register("./sw.js");
  } catch {
    /* GitHub Pages or localhost both work; ignore failures in insecure contexts */
  }
}

function boot() {
  bind();
  fillSettings();
  if (!state.settings.token) setStatus("local", "Sin token: los datos se quedan en este dispositivo.");
  else setStatus(combinedDirty() ? "pending" : "synced", "");
  render();
  registerWorker();
  runSync();
}

boot();
