/** Pull, merge by day and retry on SHA conflicts so two devices keep both marks. */

import { GitHubError, readFile, writeFile } from "./github.js";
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

export async function syncNow(settings, cache) {
  if (!settings.token) {
    return { cache, status: "local", message: "Sin token: los datos se quedan en este dispositivo." };
  }
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return { cache, status: "offline", message: "Sin conexión. Se sincronizará al recuperarla." };
  }
  const pulled = await pullAndMerge(settings, cache);
  if (!pulled.cache.dirty && pulled.status !== "empty") return pulled;
  if (!pulled.cache.dirty && pulled.status === "empty" && !hasContent(pulled.cache.data)) {
    return { ...pulled, status: "synced", message: "Aún no hay datos remotos." };
  }
  return pushWithRetry(settings, pulled.cache);
}

function hasContent(data) {
  return Boolean(data?.purposes?.length || Object.keys(data?.days || {}).length);
}
