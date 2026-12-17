/* GBZ Store — shared helpers (XSS-safe DOM builders, hashing, image compression,
 * UA parsing, CSV, time/size formatting, visitor/session IDs, toasts, banners, modals,
 * truthful realtime connection monitor). No user-supplied text is ever passed to innerHTML. */
import { onSnapshot } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';

export const DEFAULT_ICON = 'assets/default-icon.svg';
export const DEFAULT_BANNER = 'assets/default-banner.svg';

export const CATEGORIES = ['Apps', 'Games', 'PC Software', 'Web Apps', 'Tools & Scripts', 'Documents / PDFs', 'Archives / Files', 'Other'];
export const FILE_FORMATS = ['APK', 'AAB', 'XAPK', 'EXE', 'MSI', 'DMG', 'DEB', 'ZIP', 'RAR', '7Z', 'PDF', 'HTML', 'MP4', 'MP3', 'TXT', 'SH', 'PY', 'JS', 'BAT', 'PS1', 'CMD', 'OTHER'];
export const RELEASE_ACCEPT = '.apk,.aab,.xapk,.exe,.msi,.dmg,.deb,.zip,.rar,.7z,.pdf,.html,.htm,.mp4,.mp3,.txt,.sh,.py,.js,.bat,.ps1,.cmd,*/*';

/* ---------------------------------------------------------------- DOM */
const ICONS = {
  search: 'M15.5 14h-.79l-.28-.27A6.47 6.47 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z',
  download: 'M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z',
  star: 'M12 17.27 18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z',
  close: 'M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z',
  share: 'M18 16.08c-.76 0-1.44.3-1.96.77L8.91 12.7c.05-.23.09-.46.09-.7s-.04-.47-.09-.7l7.05-4.11c.54.5 1.25.81 2.04.81 1.66 0 3-1.34 3-3s-1.34-3-3-3-3 1.34-3 3c0 .24.04.47.09.7L8.04 9.81C7.5 9.31 6.79 9 6 9c-1.66 0-3 1.34-3 3s1.34 3 3 3c.79 0 1.5-.31 2.04-.81l7.12 4.16c-.05.21-.08.43-.08.65 0 1.61 1.31 2.92 2.92 2.92s2.92-1.31 2.92-2.92-1.31-2.92-2.92-2.92z',
  flag: 'M14.4 6 14 4H5v17h2v-7h5.6l.4 2h7V6z',
  check: 'M9 16.17 4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z',
  copy: 'M16 1H4c-1.1 0-2 .9-2 2v14h2V3h12V1zm3 4H8c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h11c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-2zm0 16H8V7h11v14z',
  pin: 'M16 9V4h1c.55 0 1-.45 1-1s-.45-1-1-1H7c-.55 0-1 .45-1 1s.45 1 1 1h1v5c0 1.66-1.34 3-3 3v2h5.97v7l1 1 1-1v-7H19v-2c-1.66 0-3-1.34-3-3z',
  verified: 'M23 12l-2.44-2.79.34-3.69-3.61-.82-1.89-3.2L12 2.96 8.6 1.5 6.71 4.69 3.1 5.5l.34 3.7L1 12l2.44 2.79-.34 3.7 3.61.82L8.6 22.5l3.4-1.47 3.4 1.46 1.89-3.19 3.61-.82-.34-3.69L23 12zm-12.91 4.72l-3.8-3.81 1.48-1.48 2.32 2.33 5.85-5.87 1.48 1.48-7.33 7.35z',
  upload: 'M9 16h6v-6h4l-7-7-7 7h4zm-4 2h14v2H5z',
  trash: 'M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z',
  edit: 'M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04c.39-.39.39-1.02 0-1.41l-2.34-2.34a.996.996 0 0 0-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z',
  eye: 'M12 4.5C7 4.5 2.73 7.61 1 12c1.73 4.39 6 7.5 11 7.5s9.27-3.11 11-7.5c-1.73-4.39-6-7.5-11-7.5zM12 17c-2.76 0-5-2.24-5-5s2.24-5 5-5 5 2.24 5 5-2.24 5-5 5zm0-8c-1.66 0-3 1.34-3 3s1.34 3 3 3 3-1.34 3-3-1.34-3-3-3z',
  reply: 'M10 9V5l-7 7 7 7v-4.1c5 0 8.5 1.6 11 5.1-1-5-4-10-11-11z',
  refresh: 'M17.65 6.35A7.958 7.958 0 0 0 12 4c-4.42 0-7.99 3.58-7.99 8s3.57 8 7.99 8c3.73 0 6.84-2.55 7.73-6h-2.08A5.99 5.99 0 0 1 12 18c-3.31 0-6-2.69-6-6s2.69-6 6-6c1.66 0 3.14.69 4.22 1.78L13 11h7V4l-2.35 2.35z',
  user: 'M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z',
  plus: 'M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z',
  open: 'M19 19H5V5h7V3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14c1.1 0 2-.9 2-2v-7h-2v7zM14 3v2h3.59l-9.83 9.83 1.41 1.41L19 6.41V10h2V3h-7z'
};

export function svgIcon(name, size = 18, cls = '') {
  const ns = 'http://www.w3.org/2000/svg';
  const s = document.createElementNS(ns, 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('width', String(size));
  s.setAttribute('height', String(size));
  s.setAttribute('aria-hidden', 'true');
  s.setAttribute('focusable', 'false');
  s.setAttribute('class', 'icon ' + cls);
  const p = document.createElementNS(ns, 'path');
  p.setAttribute('d', ICONS[name] || ICONS.check);
  p.setAttribute('fill', 'currentColor');
  s.appendChild(p);
  return s;
}

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

/** Safe element builder. Strings become text nodes (never HTML). */
export function el(tag, attrs, ...kids) {
  const n = document.createElement(tag);
  if (attrs && (typeof attrs !== 'object' || attrs instanceof Node || Array.isArray(attrs))) {
    kids.unshift(attrs);
    attrs = null;
  }
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') n.className = v;
      else if (k === 'text') n.textContent = v;
      else if (k === 'style' && typeof v === 'object') Object.assign(n.style, v);
      else if (k === 'dataset') Object.assign(n.dataset, v);
      else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === 'value' || k === 'checked' || k === 'disabled' || k === 'selected' || k === 'indeterminate') n[k] = v;
      else if ((k === 'href' || k === 'src') && /^\s*(javascript|vbscript):/i.test(String(v))) continue;
      else if (v === true) n.setAttribute(k, '');
      else n.setAttribute(k, String(v));
    }
  }
  appendKids(n, kids);
  return n;
}

function appendKids(n, kids) {
  for (const k of kids) {
    if (k === null || k === undefined || k === false) continue;
    if (Array.isArray(k)) appendKids(n, k);
    else if (k instanceof Node) n.appendChild(k);
    else n.appendChild(document.createTextNode(String(k)));
  }
}

export function clear(node) {
  node.replaceChildren();
  return node;
}

export function btn(label, { cls = '', icon, onClick, title, type = 'button', disabled } = {}) {
  return el('button', { type, class: 'btn ' + cls, title, disabled, onclick: onClick }, icon ? svgIcon(icon, 16) : null, label ? el('span', { text: label }) : null);
}

/** <img> that can never show a broken-image icon. */
export function safeImg(src, fallback, alt = '', cls = '') {
  const img = el('img', { class: cls, alt, loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer' });
  const good = safeImgSrc(src);
  let failed = false;
  img.addEventListener('error', () => {
    if (failed) return;
    failed = true;
    img.src = fallback;
  });
  img.src = good || fallback;
  return img;
}

export function avatarEl(name, photo, cls = '') {
  const wrap = el('span', { class: 'avatar ' + cls });
  const initial = (String(name || '?').trim()[0] || '?').toUpperCase();
  const fallback = () => {
    wrap.replaceChildren(document.createTextNode(initial));
  };
  const good = safeImgSrc(photo);
  if (good) {
    const img = el('img', { alt: '', referrerpolicy: 'no-referrer', loading: 'lazy' });
    img.addEventListener('error', fallback);
    img.src = good;
    wrap.append(img);
  } else fallback();
  return wrap;
}

export function starsEl(value, cls = '') {
  const pct = Math.max(0, Math.min(100, ((Number(value) || 0) / 5) * 100));
  const s = el('span', { class: 'stars ' + cls, role: 'img', 'aria-label': (Number(value) || 0).toFixed(1) + ' out of 5 stars' }, '★★★★★');
  s.style.setProperty('--pct', pct + '%');
  return s;
}

/* ------------------------------------------------------------ strings / urls */
export function slugify(s) {
  return String(s || '').toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s_]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
}

export function extOf(name) {
  const m = /\.([A-Za-z0-9]{1,8})$/.exec(String(name || '').split(/[?#]/)[0]);
  return m ? m[1].toLowerCase() : '';
}

export function formatFromName(name) {
  const e = extOf(name).toUpperCase();
  if (e === 'HTM') return 'HTML';
  return FILE_FORMATS.includes(e) ? e : e ? e.slice(0, 8) : 'OTHER';
}

/** Only https:// (or http:// on localhost). Returns normalised URL or ''. */
export function safeUrl(u) {
  try {
    const x = new URL(String(u || '').trim());
    if (x.protocol === 'https:') return x.href;
    if (x.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(x.hostname)) return x.href;
  } catch (e) {
    /* invalid */
  }
  return '';
}

export function safeImgSrc(u) {
  const s = String(u || '').trim();
  if (/^data:image\/(webp|jpeg|jpg|png|gif);base64,[A-Za-z0-9+/=]+$/.test(s)) return s;
  if (/^assets\/[\w./-]+$/.test(s)) return s;
  return safeUrl(s);
}

export function hostOf(u) {
  try {
    return new URL(u).hostname;
  } catch (e) {
    return '';
  }
}

export function truncate(s, n) {
  s = String(s || '');
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
}

export function debounce(fn, ms = 200) {
  let t;
  return (...a) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...a), ms);
  };
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (e) {
    const ta = el('textarea', { style: { position: 'fixed', opacity: '0' } });
    ta.value = text;
    document.body.append(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch (e2) {
      ok = false;
    }
    ta.remove();
    return ok;
  }
}

/* ------------------------------------------------------------ numbers / time */
export function fmtBytes(n) {
  n = Number(n);
  if (!isFinite(n) || n <= 0) return '—';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  while (n >= 1024 && i < u.length - 1) {
    n /= 1024;
    i++;
  }
  return (i === 0 ? n.toFixed(0) : n.toFixed(n >= 100 ? 0 : n >= 10 ? 1 : 2)) + ' ' + u[i];
}

export function fmtNum(n) {
  return (Number(n) || 0).toLocaleString('en-US');
}

export function fmtCompact(n) {
  n = Number(n) || 0;
  return n >= 10000 ? new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(n) : n.toLocaleString('en-US');
}

export function tsMillis(ts) {
  if (!ts) return 0;
  if (typeof ts.toMillis === 'function') return ts.toMillis();
  if (ts instanceof Date) return ts.getTime();
  if (typeof ts === 'number') return ts;
  if (typeof ts === 'string') {
    const d = Date.parse(ts);
    return isNaN(d) ? 0 : d;
  }
  return 0;
}

export function fmtDateTime(ts) {
  const ms = tsMillis(ts);
  return ms ? new Date(ms).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : 'Just now';
}

export function fmtDate(ts) {
  const ms = tsMillis(ts);
  return ms ? new Date(ms).toLocaleDateString(undefined, { dateStyle: 'medium' }) : '—';
}

export function timeAgo(ts) {
  const ms = tsMillis(ts);
  if (!ms) return 'just now';
  const s = Math.max(0, (Date.now() - ms) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return Math.floor(s / 60) + ' min ago';
  if (s < 86400) return Math.floor(s / 3600) + ' h ago';
  if (s < 86400 * 30) return Math.floor(s / 86400) + ' d ago';
  return fmtDate(ms);
}

export function startOfToday() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function ratingOf(l) {
  const c = Number(l?.ratingCount) || 0;
  return c > 0 ? (Number(l.ratingSum) || 0) / c : null;
}

/* ------------------------------------------------------------ storage / IDs */
const memory = {};
function makeStore(kind) {
  return {
    get(k) {
      try {
        return window[kind].getItem(k);
      } catch (e) {
        return memory[kind + k] ?? null;
      }
    },
    set(k, v) {
      try {
        window[kind].setItem(k, v);
      } catch (e) {
        memory[kind + k] = v;
      }
    },
    del(k) {
      try {
        window[kind].removeItem(k);
      } catch (e) {
        delete memory[kind + k];
      }
    }
  };
}
export const local = makeStore('localStorage');
export const session = makeStore('sessionStorage');

export function randomHex(bytes = 16) {
  const a = new Uint8Array(bytes);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function getVisitorId() {
  let v = local.get('gbz_vid');
  if (!v || !/^[a-f0-9]{16,64}$/.test(v)) {
    v = randomHex(16);
    local.set('gbz_vid', v);
  }
  return v;
}

export function getSessionId() {
  let v = session.get('gbz_sid');
  if (!v) {
    v = randomHex(12);
    session.set('gbz_sid', v);
  }
  return v;
}

export const guestLabel = (visitorId) => 'Guest-' + String(visitorId || '0000').slice(0, 4).toUpperCase();

/** Device-level switch (shared by admin.html and index.html: same origin). */
export const isAdminDeviceExcluded = () => local.get('gbz_exclude_admin') === '1';
export const setAdminDeviceExcluded = (on) => (on ? local.set('gbz_exclude_admin', '1') : local.del('gbz_exclude_admin'));

/* ------------------------------------------------------------ UA parsing */
export function parseUA(ua = navigator.userAgent || '') {
  const tablet = /iPad|Tablet|PlayBook|Silk/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua)) || (navigator.maxTouchPoints > 1 && /Macintosh/i.test(ua));
  const mobile = /Mobi|iPhone|iPod|Android.*Mobile|Windows Phone/i.test(ua);
  const deviceType = tablet ? 'Tablet' : mobile ? 'Mobile' : 'Desktop';
  let os = 'Unknown';
  let m;
  if ((m = /Android\s([\d.]+)/i.exec(ua))) os = 'Android ' + m[1];
  else if (/Android/i.test(ua)) os = 'Android';
  else if ((m = /(iPhone|CPU) OS ([\d_]+)/i.exec(ua)) && /iPhone|iPad|iPod/i.test(ua)) os = 'iOS ' + m[2].replace(/_/g, '.');
  else if (/iPad|iPhone|iPod/i.test(ua)) os = 'iOS';
  else if (/Windows NT 10/i.test(ua)) os = 'Windows 10/11';
  else if (/Windows/i.test(ua)) os = 'Windows';
  else if (/CrOS/i.test(ua)) os = 'ChromeOS';
  else if (/Mac OS X/i.test(ua)) os = 'macOS';
  else if (/Linux/i.test(ua)) os = 'Linux';
  let browser = 'Unknown';
  if ((m = /EdgA?\/([\d]+)/.exec(ua))) browser = 'Edge ' + m[1];
  else if ((m = /OPR\/([\d]+)/.exec(ua))) browser = 'Opera ' + m[1];
  else if ((m = /SamsungBrowser\/([\d]+)/.exec(ua))) browser = 'Samsung Internet ' + m[1];
  else if ((m = /(Firefox|FxiOS)\/([\d]+)/.exec(ua))) browser = 'Firefox ' + m[2];
  else if ((m = /(Chrome|CriOS)\/([\d]+)/.exec(ua))) browser = 'Chrome ' + m[2];
  else if ((m = /Version\/([\d]+).*Safari/.exec(ua))) browser = 'Safari ' + m[1];
  return { deviceType, os, browser };
}

export function referrerLabel() {
  try {
    if (!document.referrer) return 'Direct';
    const h = new URL(document.referrer).hostname;
    return h === location.hostname ? 'Direct' : h || 'Direct';
  } catch (e) {
    return 'Direct';
  }
}

export const screenSize = () => `${window.screen?.width || 0}x${window.screen?.height || 0}`;

/* ------------------------------------------------------------ hashing / images */
const hex = (buf) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');

/** Real SHA-256 via Web Crypto. Skips (gracefully) for very large files to protect low-RAM phones. */
export async function sha256File(file, { maxBytes = 100 * 1024 * 1024 } = {}) {
  if (!window.crypto?.subtle) return { skipped: true, reason: 'Web Crypto is unavailable (open the admin over HTTPS).' };
  if (file.size > maxBytes) {
    return { skipped: true, reason: `File is ${fmtBytes(file.size)} — checksum skipped above ${fmtBytes(maxBytes)} so low-RAM phones do not crash. Paste a SHA-256 manually if you have one.` };
  }
  const buf = await file.arrayBuffer();
  return { hash: hex(await crypto.subtle.digest('SHA-256', buf)) };
}

async function loadBitmap(file) {
  if (window.createImageBitmap) {
    try {
      return await createImageBitmap(file);
    } catch (e) {
      /* fall through to <img> */
    }
  }
  const url = URL.createObjectURL(file);
  try {
    return await new Promise((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = () => rej(new Error('This file is not a readable image.'));
      i.src = url;
    });
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }
}

export async function compressImage(file, { maxW = 1280, maxH = 1280, quality = 0.82, mime = 'image/webp' } = {}) {
  const bmp = await loadBitmap(file);
  const bw = bmp.width || 512;
  const bh = bmp.height || 512;
  const scale = Math.min(1, maxW / bw, maxH / bh);
  const w = Math.max(1, Math.round(bw * scale));
  const h = Math.max(1, Math.round(bh * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (mime === 'image/jpeg') {
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, w, h);
  }
  ctx.drawImage(bmp, 0, 0, w, h);
  if (bmp.close) bmp.close();
  const blob = await new Promise((r) => canvas.toBlob(r, mime, quality));
  if (!blob) throw new Error('Image compression failed in this browser.');
  return { blob, width: w, height: h, mime: blob.type || mime };
}

/** Repeatedly shrinks quality/size until the result fits in `maxBytes`. */
export async function compressToBudget(file, { maxW, maxH, maxBytes, mime = 'image/webp' }) {
  let q = 0.85;
  let s = 1;
  for (let i = 0; i < 9; i++) {
    const r = await compressImage(file, { maxW: Math.round(maxW * s), maxH: Math.round(maxH * s), quality: q, mime });
    if (r.blob.size <= maxBytes) return r;
    q = Math.max(0.4, q - 0.1);
    if (q <= 0.55) s *= 0.8;
  }
  throw new Error(`Image is too detailed to fit ${fmtBytes(maxBytes)}. Choose a smaller image or configure Supabase/GitHub image hosting.`);
}

export const blobToDataURL = (blob) =>
  new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result));
    r.onerror = () => rej(new Error('Could not read image data.'));
    r.readAsDataURL(blob);
  });

/* ------------------------------------------------------------ CSV */
export function toCSV(rows, cols) {
  const esc = (v) => {
    let s = v === null || v === undefined ? '' : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // neutralise spreadsheet formulas
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  const head = cols.map((c) => esc(c.label)).join(',');
  return [head, ...rows.map((r) => cols.map((c) => esc(c.get ? c.get(r) : r[c.key])).join(','))].join('\n');
}

export function downloadText(filename, text, mime = 'text/csv;charset=utf-8') {
  const url = URL.createObjectURL(new Blob(['\ufeff' + text], { type: mime }));
  const a = el('a', { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/* ------------------------------------------------------------ toasts & banners */
function layer(id) {
  let n = document.getElementById(id);
  if (!n) {
    n = el('div', { id, class: id });
    document.body.append(n);
  }
  return n;
}

export function showToast(message, type = 'info', ms = 3600) {
  const t = el('div', { class: 'toast toast-' + type, role: 'status' }, message);
  layer('toasts').append(t);
  setTimeout(() => {
    t.classList.add('toast-out');
    setTimeout(() => t.remove(), 300);
  }, ms);
}

export function formatError(err, context = '') {
  const code = err?.code || '';
  const raw = String(err?.message || err || 'Unknown error');
  const link = (raw.match(/https:\/\/console\.firebase\.google\.com[^\s"')]+/) || [])[0] || '';
  let title = 'Something went wrong';
  let message = raw;
  if (code.includes('permission-denied')) {
    title = 'Permission denied by Firestore rules';
    message = 'Publish firestore.rules in Firebase Console. For admin screens, sign in with the verified owner account.';
  } else if (code.includes('failed-precondition')) {
    title = 'Firestore index missing or still building';
    message = 'Add the single-field exemption comments → createdAt (Collection group, Descending) — see README.md. The panel keeps working with a client-side sorted fallback.';
  } else if (code.includes('unavailable') || code.includes('network')) {
    title = 'Cannot reach Firebase';
    message = 'Check your internet connection. The page will reconnect automatically.';
  } else if (code.includes('unauthenticated')) {
    title = 'Sign-in required';
  }
  return { title, message: truncate(message, 400), details: `[${context}] ${code} ${raw}`.trim(), link };
}

export function showErrorBanner({ key = 'general', title, message, details, link }) {
  const host = layer('banners');
  host.querySelector(`[data-key="${CSS.escape(key)}"]`)?.remove();
  const actions = el('div', { class: 'banner-actions' });
  actions.append(
    btn('Copy Details', {
      cls: 'btn-sm btn-ghost',
      icon: 'copy',
      onClick: async () => showToast((await copyText(details || message || title)) ? 'Error details copied' : 'Copy failed', 'info')
    })
  );
  const safe = link && /^https:\/\/console\.firebase\.google\.com\//.test(link) ? link : '';
  if (safe) actions.append(el('a', { class: 'btn btn-sm btn-primary', href: safe, target: '_blank', rel: 'noopener noreferrer' }, svgIcon('open', 16), el('span', { text: 'Open Index Link' })));
  const b = el(
    'div',
    { class: 'banner', role: 'alert', dataset: { key } },
    el('div', { class: 'banner-text' }, el('strong', { text: title || 'Error' }), el('span', { text: message || '' })),
    actions,
    el('button', { class: 'btn-icon banner-x', 'aria-label': 'Dismiss', type: 'button', onclick: () => b.remove() }, svgIcon('close', 18))
  );
  host.append(b);
  return b;
}

/* ------------------------------------------------------------ modals */
const modalStack = [];
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && modalStack.length) modalStack[modalStack.length - 1].close();
});

export function openModal({ title, content, size = 'md', onClose, className = '' }) {
  const backdrop = el('div', { class: 'modal-backdrop' });
  const closeBtn = el('button', { class: 'btn-icon', type: 'button', 'aria-label': 'Close' }, svgIcon('close', 22));
  const body = el('div', { class: 'modal-body' }, content);
  const box = el(
    'div',
    { class: `modal modal-${size} ${className}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': title || 'Dialog' },
    title ? el('div', { class: 'modal-head' }, el('h2', { text: title }), closeBtn) : el('div', { class: 'modal-floating-close' }, closeBtn),
    body
  );
  backdrop.append(box);
  let closed = false;
  const api = {
    body,
    close() {
      if (closed) return;
      closed = true;
      backdrop.remove();
      const i = modalStack.indexOf(api);
      if (i >= 0) modalStack.splice(i, 1);
      if (!modalStack.length) document.body.classList.remove('modal-open');
      if (onClose) onClose();
    }
  };
  closeBtn.addEventListener('click', api.close);
  backdrop.addEventListener('mousedown', (e) => {
    if (e.target === backdrop) api.close();
  });
  modalStack.push(api);
  document.body.classList.add('modal-open');
  document.body.append(backdrop);
  closeBtn.focus({ preventScroll: true });
  return api;
}

export function confirmDialog(message, { confirmText = 'Confirm', danger = false, title = 'Please confirm' } = {}) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => {
      if (!done) {
        done = true;
        resolve(v);
      }
    };
    const m = openModal({
      title,
      size: 'sm',
      onClose: () => finish(false),
      content: el(
        'div',
        { class: 'stack' },
        el('p', { text: message }),
        el(
          'div',
          { class: 'row end gap' },
          btn('Cancel', { cls: 'btn-ghost', onClick: () => m.close() }),
          btn(confirmText, {
            cls: danger ? 'btn-danger' : 'btn-primary',
            onClick: () => {
              finish(true);
              m.close();
            }
          })
        )
      )
    });
  });
}

/* ------------------------------------------------------------ truthful realtime pill */
export function createConnectionMonitor(pill) {
  const states = new Map();
  const render = () => {
    const vals = [...states.values()];
    let level = 'ok';
    let label = 'Realtime';
    if (!navigator.onLine || vals.includes('error')) {
      level = 'bad';
      label = 'Offline / Error';
    } else if (!vals.length || vals.some((v) => v === 'connecting' || v === 'fallback')) {
      level = 'warn';
      label = vals.includes('fallback') ? 'Reconnecting / Fallback' : 'Connecting…';
    }
    if (!pill) return;
    pill.className = 'pill pill-' + level;
    pill.replaceChildren(el('span', { class: 'dot' }), document.createTextNode(label));
    pill.title = [...states.entries()].map(([k, v]) => `${k}: ${v}`).join('\n') || 'No live listeners yet';
  };
  window.addEventListener('online', render);
  window.addEventListener('offline', render);
  render();
  return {
    set(key, state) {
      states.set(key, state);
      render();
    },
    remove(key) {
      states.delete(key);
      render();
    }
  };
}

/** onSnapshot wrapper: reports truthful status, surfaces errors, supports a fallback query
 *  (used when an ordered query throws failed-precondition because an index is missing/building). */
export function listen(monitor, key, query, onData, { fallbackQuery = null, onError = null } = {}) {
  let unsub = null;
  let stopped = false;
  let retryTimer = null;
  const start = (q, isFallback) => {
    monitor.set(key, isFallback ? 'fallback' : 'connecting');
    unsub = onSnapshot(
      q,
      (snap) => {
        if (stopped) return;
        monitor.set(key, isFallback ? 'fallback' : snap.metadata.fromCache && !navigator.onLine ? 'error' : 'ok');
        onData(snap, isFallback);
      },
      (err) => {
        if (stopped) return;
        const info = formatError(err, key);
        if (!isFallback && fallbackQuery && String(err.code).includes('failed-precondition')) {
          showErrorBanner({ key, ...info });
          start(fallbackQuery, true);
          retryTimer = setTimeout(() => {
            if (unsub) unsub();
            start(q, false);
          }, 90000);
          return;
        }
        monitor.set(key, 'error');
        showErrorBanner({ key, ...info });
        if (onError) onError(err);
      }
    );
  };
  start(query, false);
  return () => {
    stopped = true;
    clearTimeout(retryTimer);
    if (unsub) unsub();
    monitor.remove(key);
  };
}
