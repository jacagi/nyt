/** GitHub Contents API client. Talks only to api.github.com. */

const API = "https://api.github.com";

export class GitHubError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function encodePath(path) {
  return path
    .split("/")
    .filter(Boolean)
    .map(encodeURIComponent)
    .join("/");
}

function headers(token, extra = {}) {
  return {
    Accept: "application/vnd.github+json",
    Authorization: `Bearer ${token}`,
    "X-GitHub-Api-Version": "2022-11-28",
    ...extra,
  };
}

function fail(status, fallback) {
  if (status === 401) return new GitHubError(401, "GitHub no aceptó el token. Revisa que lo hayas pegado entero o crea uno nuevo.");
  if (status === 403) return new GitHubError(403, "Este token no puede acceder al repositorio de datos. Necesita Contents: lectura y escritura solo en ese repo.");
  if (status === 404) return new GitHubError(404, "No se encontró el repositorio, la rama o el archivo. Revisa Ajustes.");
  if (status === 409) return new GitHubError(409, "El archivo cambió en otro dispositivo.");
  if (status === 422) return new GitHubError(422, "GitHub rechazó el guardado. Revisa la rama y la ruta del archivo.");
  return new GitHubError(status, fallback || `GitHub respondió con un error (${status}).`);
}

async function parse(res) {
  const text = await res.text();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    return { message: text };
  }
}

export function decodeBase64(content) {
  const clean = String(content || "").replace(/\n/g, "");
  const binary = atob(clean);
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

export function encodeBase64(text) {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function contentsUrl(settings, path, query = "") {
  const suffix = query ? `?${query}` : "";
  return `${API}/repos/${encodeURIComponent(settings.owner)}/${encodeURIComponent(settings.repo)}/contents/${encodePath(path)}${suffix}`;
}

export async function readFile(settings, path = settings.path) {
  const url = contentsUrl(settings, path, `ref=${encodeURIComponent(settings.branch)}`);
  let res;
  try {
    res = await fetch(url, { headers: headers(settings.token), cache: "no-store" });
  } catch {
    throw new GitHubError(0, "No hay conexión con GitHub. Los cambios se quedan en este dispositivo.");
  }
  if (res.status === 404) {
    const body = await parse(res);
    const message = String(body.message || "");
    if (/not found/i.test(message) || !message) {
      return { missing: true, sha: null, text: null };
    }
    throw fail(404, message);
  }
  const body = await parse(res);
  if (!res.ok) throw fail(res.status, body.message);
  if (Array.isArray(body)) throw new GitHubError(422, "La ruta apunta a una carpeta, no a un archivo.");
  return {
    missing: false,
    sha: body.sha,
    text: decodeBase64(body.content || ""),
  };
}

export async function writeFile(settings, text, sha, message, path = settings.path) {
  const url = contentsUrl(settings, path);
  const payload = {
    message,
    content: encodeBase64(text),
    branch: settings.branch,
  };
  if (sha) payload.sha = sha;
  let res;
  try {
    res = await fetch(url, {
      method: "PUT",
      headers: headers(settings.token, { "Content-Type": "application/json" }),
      body: JSON.stringify(payload),
    });
  } catch {
    throw new GitHubError(0, "No hay conexión con GitHub. Los cambios se quedan en este dispositivo.");
  }
  const body = await parse(res);
  if (res.status === 409 || res.status === 422 && /sha/i.test(String(body.message || ""))) {
    throw new GitHubError(409, body.message || "conflicto");
  }
  if (!res.ok) throw fail(res.status, body.message);
  return { sha: body.content?.sha || body.sha || null };
}

export async function deleteFile(settings, sha, message, path = settings.path) {
  const url = contentsUrl(settings, path);
  let res;
  try {
    res = await fetch(url, {
      method: "DELETE",
      headers: headers(settings.token, { "Content-Type": "application/json" }),
      body: JSON.stringify({
        message,
        sha,
        branch: settings.branch,
      }),
    });
  } catch {
    throw new GitHubError(0, "No hay conexión con GitHub. Los cambios se quedan en este dispositivo.");
  }
  const body = await parse(res);
  if (res.status === 404) return { missing: true };
  if (res.status === 409 || (res.status === 422 && /sha/i.test(String(body.message || "")))) {
    throw new GitHubError(409, body.message || "conflicto");
  }
  if (!res.ok) throw fail(res.status, body.message);
  return { missing: false };
}

export async function listDir(settings, dir) {
  const files = [];
  for (let page = 1; page <= 20; page++) {
    const url = contentsUrl(
      settings,
      dir,
      `ref=${encodeURIComponent(settings.branch)}&per_page=100&page=${page}`,
    );
    let res;
    try {
      res = await fetch(url, { headers: headers(settings.token), cache: "no-store" });
    } catch {
      throw new GitHubError(0, "No hay conexión con GitHub. Los cambios se quedan en este dispositivo.");
    }
    if (res.status === 404) {
      const body = await parse(res);
      const message = String(body.message || "");
      if (/not found/i.test(message) || !message) return { missing: true, files: [] };
      throw fail(404, message);
    }
    const body = await parse(res);
    if (!res.ok) throw fail(res.status, body.message);
    if (!Array.isArray(body)) throw new GitHubError(422, "La ruta no es una carpeta.");
    files.push(...body);
    if (body.length < 100) break;
  }
  return { missing: false, files };
}

export async function pingRepo(settings) {
  const url = `${API}/repos/${encodeURIComponent(settings.owner)}/${encodeURIComponent(settings.repo)}`;
  let res;
  try {
    res = await fetch(url, { headers: headers(settings.token), cache: "no-store" });
  } catch {
    throw new GitHubError(0, "No hay conexión con GitHub.");
  }
  const body = await parse(res);
  if (!res.ok) throw fail(res.status, body.message);
  return { defaultBranch: body.default_branch, private: Boolean(body.private) };
}
