/* GBZ Store — pluggable upload backends (runs in the admin's browser only).
 *  File backends : github (Releases) | supabase | firebase (Blaze plan only) | manual (paste HTTPS link)
 *  Image backends: inline (compressed Firestore data URL) | supabase | github | firebase
 * The GitHub token lives ONLY in this browser (sessionStorage by default, localStorage if "remember" is ticked). */
import { app } from './firebase-config.js';
import { local, session, safeUrl, slugify, extOf, compressToBudget, compressImage, blobToDataURL, fmtBytes } from './utils.js';

export const FILE_BACKENDS = [
  { id: 'github', label: 'GitHub Releases (recommended for APK / EXE / ZIP)' },
  { id: 'supabase', label: 'Supabase Storage (small/medium files, free limits)' },
  { id: 'firebase', label: 'Firebase Storage — Requires Firebase Blaze billing plan' },
  { id: 'manual', label: 'Manual direct HTTPS link (no upload)' }
];

export const IMAGE_BACKENDS = [
  { id: 'inline', label: 'Compressed Firestore data URL (tiny images only, no setup)' },
  { id: 'supabase', label: 'Supabase Storage (public bucket)' },
  { id: 'github', label: 'GitHub Releases (media release)' },
  { id: 'firebase', label: 'Firebase Storage — Requires Firebase Blaze billing plan' }
];

export const INLINE_BUDGET = { icon: 60 * 1024, banner: 200 * 1024, screenshot: 140 * 1024 };
export const INLINE_DOC_BUDGET = 700 * 1024; // all inline images in one listing document

/* ------------------------------------------------------------ GitHub token (browser only) */
const TOKEN_KEY = 'gbz_gh_token';
export function getGithubToken() {
  return session.get(TOKEN_KEY) || local.get(TOKEN_KEY) || '';
}
export function tokenStorageKind() {
  return local.get(TOKEN_KEY) ? 'localStorage' : session.get(TOKEN_KEY) ? 'sessionStorage' : '';
}
export function setGithubToken(token, remember) {
  clearGithubToken();
  token = String(token || '').trim();
  if (!token) return;
  (remember ? local : session).set(TOKEN_KEY, token);
}
export function clearGithubToken() {
  local.del(TOKEN_KEY);
  session.del(TOKEN_KEY);
}

/* ------------------------------------------------------------ helpers */
function err(message, code) {
  return Object.assign(new Error(message), { code });
}

function xhrSend({ method = 'POST', url, headers = {}, body, onProgress, signal }) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(err('Upload cancelled', 'aborted'));
    const x = new XMLHttpRequest();
    x.open(method, url, true);
    Object.entries(headers).forEach(([k, v]) => x.setRequestHeader(k, v));
    x.upload.onprogress = (e) => {
      if (e.lengthComputable && onProgress) onProgress(e.loaded / e.total);
    };
    x.onload = () => {
      if (x.status >= 200 && x.status < 300) return resolve({ status: x.status, text: x.responseText });
      let msg = x.responseText || '';
      try {
        const j = JSON.parse(msg);
        msg = j.message || j.error || msg;
        if (j.errors && j.errors[0]?.code) msg += ` (${j.errors[0].code})`;
      } catch (e) {
        /* plain text */
      }
      reject(err(`Upload failed (HTTP ${x.status}): ${String(msg).slice(0, 220)}`, 'http-' + x.status));
    };
    x.onerror = () => reject(err('Network error — the browser blocked the request (likely CORS) or you are offline. For GitHub, set the Cloudflare Worker proxy URL in Settings.', 'network'));
    x.onabort = () => reject(err('Upload cancelled', 'aborted'));
    signal?.addEventListener('abort', () => x.abort(), { once: true });
    x.send(body);
  });
}

/* ------------------------------------------------------------ GitHub Releases */
async function gh(path, token, { method = 'GET', body, signal, allow404 = false } = {}) {
  let res;
  try {
    res = await fetch('https://api.github.com' + path, {
      method,
      signal,
      headers: {
        Authorization: 'Bearer ' + token,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        ...(body ? { 'Content-Type': 'application/json' } : {})
      },
      body: body ? JSON.stringify(body) : undefined
    });
  } catch (e) {
    if (e.name === 'AbortError') throw err('Upload cancelled', 'aborted');
    throw err('Could not reach api.github.com — check your connection.', 'network');
  }
  if (res.status === 404 && allow404) return null;
  if (res.status === 204) return {};
  const j = await res.json().catch(() => ({}));
  if (!res.ok) {
    const hint = res.status === 401 ? ' Token is invalid/expired.' : res.status === 403 ? ' Token lacks "Contents: Read and write" permission on this repo.' : res.status === 404 ? ' Repo not found or token has no access.' : '';
    throw err(`GitHub: ${j.message || res.status}.${hint}`, 'http-' + res.status);
  }
  return j;
}

export function parseRepo(input) {
  const m = /^\s*(?:https?:\/\/github\.com\/)?([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?\s*$/.exec(String(input || ''));
  return m ? `${m[1]}/${m[2]}` : '';
}

export async function testGithub(config) {
  const repo = parseRepo(config.githubRepo);
  if (!repo) throw err('Enter the repo as Ghassan-Gbz/<repo>.', 'config');
  const token = getGithubToken();
  if (!token) throw err('No GitHub token saved in this browser.', 'config');
  const r = await gh(`/repos/${repo}`, token);
  const canPush = r.permissions ? !!r.permissions.push : null;
  return `Connected to ${r.full_name} (${r.private ? 'PRIVATE — downloads will not be public!' : 'public'}). ${canPush === false ? 'Token has read-only access.' : 'Write access OK.'}`;
}

async function githubUpload({ blob, fileName, mime, kind, config, slug, version, title, onProgress, signal }) {
  const repo = parseRepo(config.githubRepo);
  if (!repo) throw err('GitHub repo is not configured (Settings & SEO → Upload Manager).', 'config');
  const token = getGithubToken();
  if (!token) throw err('No GitHub token in this browser. Add one in Settings & SEO → Upload Manager.', 'config');
  const cleanVer = String(version || '1.0.0').replace(/[^\w.+-]/g, '-');
  const tag = kind === 'file' ? `v${cleanVer}-${slug}` : `media-${slug}`;
  let rel = await gh(`/repos/${repo}/releases/tags/${encodeURIComponent(tag)}`, token, { signal, allow404: true });
  if (!rel) {
    rel = await gh(`/repos/${repo}/releases`, token, {
      method: 'POST',
      signal,
      body: { tag_name: tag, name: kind === 'file' ? `${title || slug} ${version || ''}`.trim() : `${title || slug} media`, body: 'Uploaded from GBZ Admin.', draft: false, prerelease: false }
    });
  }
  const assetName = fileName.replace(/[^\w.+-]/g, '_');
  const dup = (rel.assets || []).find((a) => a.name === assetName);
  if (dup) await gh(`/repos/${repo}/releases/assets/${dup.id}`, token, { method: 'DELETE', signal });
  const base = config.workerUrl ? config.workerUrl.replace(/\/+$/, '') : 'https://uploads.github.com';
  const res = await xhrSend({
    url: `${base}/repos/${repo}/releases/${rel.id}/assets?name=${encodeURIComponent(assetName)}`,
    headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json', 'Content-Type': mime || 'application/octet-stream' },
    body: blob,
    onProgress,
    signal
  });
  let j = {};
  try {
    j = JSON.parse(res.text);
  } catch (e) {
    /* handled below */
  }
  if (!j.browser_download_url) throw err('GitHub accepted the upload but returned no download URL.', 'bad-response');
  return { url: j.browser_download_url, backend: 'github' };
}

/* ------------------------------------------------------------ Supabase */
async function supabaseUpload({ blob, fileName, mime, kind, config, slug, onProgress, signal }) {
  const base = String(config.supabaseUrl || '').replace(/\/+$/, '');
  const key = String(config.supabaseKey || '').trim();
  const bucket = String(config.supabaseBucket || '').trim();
  if (!safeUrl(base) || !key || !bucket) throw err('Supabase URL, anon key and bucket name are required (Settings & SEO → Upload Manager).', 'config');
  const path = [slug, `${kind}-${Date.now()}-${fileName.replace(/[^\w.+-]/g, '_')}`].map(encodeURIComponent).join('/');
  await xhrSend({
    url: `${base}/storage/v1/object/${encodeURIComponent(bucket)}/${path}`,
    headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': mime || 'application/octet-stream', 'x-upsert': 'true', 'cache-control': 'max-age=31536000' },
    body: blob,
    onProgress,
    signal
  });
  return { url: `${base}/storage/v1/object/public/${encodeURIComponent(bucket)}/${path}`, backend: 'supabase' };
}

/* ------------------------------------------------------------ Firebase Storage (optional, Blaze) */
async function firebaseUpload({ blob, fileName, mime, kind, slug, onProgress, signal }) {
  if (!app) throw err('Firebase is not configured.', 'config');
  const { getStorage, ref, uploadBytesResumable, getDownloadURL } = await import('https://www.gstatic.com/firebasejs/10.12.2/firebase-storage.js');
  const r = ref(getStorage(app), `uploads/${slug}/${kind}-${Date.now()}-${fileName.replace(/[^\w.+-]/g, '_')}`);
  const task = uploadBytesResumable(r, blob, { contentType: mime || 'application/octet-stream' });
  return new Promise((resolve, reject) => {
    signal?.addEventListener('abort', () => task.cancel(), { once: true });
    task.on(
      'state_changed',
      (s) => onProgress && onProgress(s.bytesTransferred / s.totalBytes),
      (e) => {
        if (e.code === 'storage/canceled') reject(err('Upload cancelled', 'aborted'));
        else if (/unauthorized|billing|403|quota/i.test(e.code + e.message)) reject(err('Firebase Storage refused the upload. It requires the Blaze billing plan — choose GitHub/Supabase instead.', 'billing'));
        else reject(err('Firebase Storage error: ' + e.message, e.code));
      },
      async () => resolve({ url: await getDownloadURL(task.snapshot.ref), backend: 'firebase' })
    );
  });
}

/* ------------------------------------------------------------ public API */
/** Compress an image according to its role and the chosen backend. */
export async function prepareImage(file, kind, backend) {
  if (!/^image\//.test(file.type) && !/\.(png|jpe?g|webp|gif|bmp|svg|avif)$/i.test(file.name)) throw err('Please choose an image file (PNG, JPG, WebP…).', 'type');
  const inline = backend === 'inline';
  const dims = {
    icon: inline ? { maxW: 192, maxH: 192 } : { maxW: 512, maxH: 512 },
    banner: inline ? { maxW: 960, maxH: 540 } : { maxW: 1600, maxH: 900 },
    screenshot: inline ? { maxW: 720, maxH: 720 } : { maxW: 1280, maxH: 1280 }
  }[kind];
  const res = inline ? await compressToBudget(file, { ...dims, maxBytes: INLINE_BUDGET[kind] }) : await compressImage(file, { ...dims, quality: 0.82 });
  return { ...res, originalSize: file.size };
}

/**
 * @param {{backend:string, blob:Blob, fileName:string, mime?:string, kind:'file'|'icon'|'banner'|'screenshot',
 *          config:object, slug:string, version?:string, title?:string, onProgress?:(f:number)=>void, signal?:AbortSignal}} o
 * @returns {Promise<{url:string, backend:string}>}
 */
export async function uploadAsset(o) {
  const slug = slugify(o.slug) || 'untitled';
  const args = { ...o, slug };
  switch (o.backend) {
    case 'github':
      return githubUpload(args);
    case 'supabase':
      return supabaseUpload(args);
    case 'firebase':
      return firebaseUpload(args);
    case 'inline': {
      if (o.kind === 'file') throw err('Release files cannot be stored in Firestore. Choose GitHub Releases or paste a link.', 'type');
      if (o.blob.size > INLINE_BUDGET[o.kind]) throw err(`Image is ${fmtBytes(o.blob.size)} — over the ${fmtBytes(INLINE_BUDGET[o.kind])} Firestore limit.`, 'size');
      o.onProgress && o.onProgress(1);
      return { url: await blobToDataURL(o.blob), backend: 'inline' };
    }
    case 'manual':
      throw err('No upload backend selected for release files. Choose one in Settings & SEO, or paste a direct HTTPS link below.', 'config');
    default:
      throw err('Unknown upload backend: ' + o.backend, 'config');
  }
}

export function validateDirectUrl(input) {
  const url = safeUrl(input);
  if (!url) return { ok: false, error: 'Only https:// links are allowed (http:// only for localhost).' };
  try {
    const u = new URL(url);
    if (u.username || u.password) return { ok: false, error: 'Links containing credentials are not allowed.' };
  } catch (e) {
    return { ok: false, error: 'Invalid URL.' };
  }
  return { ok: true, url };
}

/** Best-effort metadata for a pasted link (never throws). */
export async function probeUrl(input) {
  const v = validateDirectUrl(input);
  if (!v.ok) return { error: v.error };
  const u = new URL(v.url);
  const fileName = decodeURIComponent(u.pathname.split('/').filter(Boolean).pop() || '');
  const out = { url: v.url, fileName, ext: extOf(fileName), host: u.hostname };
  const m = /^\/([^/]+)\/([^/]+)\/releases\/download\/([^/]+)\/([^/]+)$/.exec(u.pathname);
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 6000);
    if (u.hostname === 'github.com' && m) {
      const r = await fetch(`https://api.github.com/repos/${m[1]}/${m[2]}/releases/tags/${m[3]}`, { signal: ctl.signal, headers: { Accept: 'application/vnd.github+json' } });
      if (r.ok) {
        const rel = await r.json();
        const a = (rel.assets || []).find((x) => x.name === decodeURIComponent(m[4]));
        if (a) Object.assign(out, { size: a.size, mime: a.content_type, releaseName: rel.name });
      }
    } else {
      const r = await fetch(v.url, { method: 'HEAD', signal: ctl.signal });
      if (r.ok) {
        const len = Number(r.headers.get('content-length'));
        if (len > 0) out.size = len;
        out.mime = r.headers.get('content-type') || undefined;
      }
    }
    clearTimeout(t);
  } catch (e) {
    /* CORS or offline: metadata stays partial, which is fine */
  }
  return out;
}
