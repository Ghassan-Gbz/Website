/* GBZ Admin — Listings tab: CRUD + direct upload from the admin's device storage
 * (file picker + drag & drop, SHA-256, image compression, progress, cancel / retry). */
import { db } from './firebase-config.js';
import { collection, doc, setDoc, updateDoc, deleteDoc, getDocs, writeBatch, serverTimestamp, Timestamp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
import {
  el, btn, svgIcon, safeImg, safeImgSrc, starsEl, fmtBytes, fmtNum, fmtDate, ratingOf, slugify, extOf, formatFromName, sha256File, confirmDialog, showToast,
  showErrorBanner, formatError, debounce, CATEGORIES, FILE_FORMATS, RELEASE_ACCEPT, DEFAULT_ICON, DEFAULT_BANNER, tsMillis
} from './utils.js';
import { FILE_BACKENDS, IMAGE_BACKENDS, uploadAsset, prepareImage, validateDirectUrl, probeUrl, INLINE_DOC_BUDGET } from './uploaders.js';

/* ------------------------------------------------------------ generic upload UI pieces */
export function dropZone({ accept, multiple = false, label, hint, onFiles }) {
  const input = el('input', { type: 'file', accept, multiple });
  const root = el('div', { class: 'drop', tabindex: '0', role: 'button', 'aria-label': label }, svgIcon('upload', 26), el('strong', { text: label }), el('span', { class: 'hint', text: hint || 'Tap to choose from device storage, or drag & drop here' }), input);
  const open = () => input.click();
  root.addEventListener('click', (e) => {
    if (e.target !== input) open();
  });
  root.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      open();
    }
  });
  ['dragenter', 'dragover'].forEach((t) =>
    root.addEventListener(t, (e) => {
      e.preventDefault();
      root.classList.add('over');
    })
  );
  ['dragleave', 'drop'].forEach((t) => root.addEventListener(t, () => root.classList.remove('over')));
  root.addEventListener('drop', (e) => {
    e.preventDefault();
    const files = Array.from(e.dataTransfer?.files || []);
    if (files.length) onFiles(multiple ? files : files.slice(0, 1));
  });
  input.addEventListener('change', () => {
    const files = Array.from(input.files || []);
    input.value = '';
    if (files.length) onFiles(files);
  });
  return { root };
}

export function uploadRow(name) {
  const bar = el('i');
  const msg = el('div', { class: 'small muted', text: 'Queued…' });
  const cancel = btn('Cancel', { cls: 'btn-sm btn-danger hidden' });
  const retry = btn('Retry', { cls: 'btn-sm hidden', icon: 'refresh' });
  const root = el('div', { class: 'upload-row' }, el('div', { class: 'row between gap' }, el('strong', { class: 'small', text: name }), el('div', { class: 'row gap' }, cancel, retry)), el('div', { class: 'progress' }, bar), msg);
  return {
    root,
    cancel,
    retry,
    progress(f) {
      bar.style.width = Math.round(Math.max(0, Math.min(1, f)) * 100) + '%';
      msg.textContent = `Uploading… ${Math.round(f * 100)}%`;
    },
    status(t, cls = '') {
      msg.textContent = t;
      msg.className = 'small ' + (cls === 'error' ? '' : 'muted');
      msg.style.color = cls === 'error' ? 'var(--danger)' : cls === 'ok' ? 'var(--accent)' : '';
    }
  };
}

/** Wraps an async upload job with Cancel / Retry wiring on an uploadRow. */
function makeTask(row, job, { autoRemove = false } = {}) {
  const run = async () => {
    const ctl = new AbortController();
    row.retry.classList.add('hidden');
    row.cancel.classList.remove('hidden');
    row.cancel.onclick = () => ctl.abort();
    row.progress(0);
    try {
      const r = await job(ctl.signal, (f) => row.progress(f), row);
      row.status('Done ✓', 'ok');
      row.cancel.classList.add('hidden');
      if (autoRemove) setTimeout(() => row.root.remove(), 2500);
      return r;
    } catch (e) {
      row.cancel.classList.add('hidden');
      row.retry.classList.remove('hidden');
      row.retry.onclick = run;
      row.status(e.code === 'aborted' ? 'Cancelled. Tap Retry to try again.' : e.message || String(e), e.code === 'aborted' ? '' : 'error');
      return null;
    }
  };
  return run;
}

const backendSelect = (list, value) => {
  const s = el('select', {}, list.map((b) => el('option', { value: b.id, text: b.label })));
  s.value = list.some((b) => b.id === value) ? value : list[0].id;
  return s;
};

/** Image picker (compress → upload → onUrl). Used by listing editor and Settings banner. */
export function createImagePicker({ kind, multiple = false, S, getBackend, getSlug, getTitle, onUrl }) {
  const rows = el('div', { class: 'stack' });
  const handle = (file) => {
    const row = uploadRow(file.name);
    rows.append(row.root);
    const run = makeTask(
      row,
      async (signal, onProgress) => {
        const backend = getBackend();
        row.status('Compressing image…');
        const prep = await prepareImage(file, kind, backend);
        row.status(`Compressed ${fmtBytes(file.size)} → ${fmtBytes(prep.blob.size)} (${prep.width}×${prep.height}). Uploading…`);
        const ext = prep.mime === 'image/webp' ? 'webp' : prep.mime === 'image/png' ? 'png' : 'jpg';
        const res = await uploadAsset({ backend, blob: prep.blob, fileName: `${kind}.${ext}`, mime: prep.mime, kind, config: S.admin, slug: getSlug() || 'store', version: '', title: getTitle(), onProgress, signal });
        onUrl(res.url);
        return res;
      },
      { autoRemove: true }
    );
    run();
  };
  const zone = dropZone({ accept: 'image/*', multiple, label: `Choose ${kind === 'screenshot' ? 'screenshots' : kind + ' image'}`, hint: 'PNG / JPG / WebP — compressed in your browser before upload', onFiles: (fs) => fs.forEach(handle) });
  return el('div', { class: 'stack' }, zone.root, rows);
}

/* ------------------------------------------------------------ listings tab */
const emptyListing = () => ({
  title: '', slug: '', category: 'Apps', version: '1.0.0', status: 'draft', isFeatured: false, description: '', whatsNew: '', requirements: '',
  releaseDate: new Date().toISOString().slice(0, 10), downloadUrl: '', fileName: '', fileFormat: 'APK', fileSize: 0, mimeType: '', sha256: '',
  iconUrl: '', bannerUrl: '', screenshots: [], storageBackend: 'manual'
});

export function makeListingsTab(S, api) {
  const filters = { q: '', category: 'All', status: 'All' };
  let editing = false;
  const listHost = el('div', { class: 'stack' });
  const toolbar = el('div', { class: 'row wrap gap' });
  const itemsHost = el('div', { class: 'stack' });
  const editorHost = el('div', { class: 'hidden' });
  const root = el('div', { class: 'stack-lg' }, listHost, editorHost);

  const q = el('input', { type: 'search', placeholder: 'Search listings…', style: { flex: '1 1 160px' } });
  q.addEventListener('input', debounce(() => ((filters.q = q.value.trim().toLowerCase()), renderItems()), 150));
  const cat = el('select', { style: { width: 'auto', flex: '0 1 170px' } }, ['All', ...CATEGORIES].map((c) => el('option', { value: c, text: c })));
  cat.addEventListener('change', () => ((filters.category = cat.value), renderItems()));
  const st = el('select', { style: { width: 'auto', flex: '0 1 130px' } }, ['All', 'Published', 'Draft'].map((c) => el('option', { value: c, text: c })));
  st.addEventListener('change', () => ((filters.status = st.value), renderItems()));
  toolbar.append(q, cat, st, btn('Add listing', { cls: 'btn-primary', icon: 'plus', onClick: () => openEditor(null) }));
  listHost.append(toolbar, itemsHost);

  function renderItems() {
    if (editing) return;
    let items = S.listings.slice().sort((a, b) => (tsMillis(b.updatedAt) || tsMillis(b.createdAt)) - (tsMillis(a.updatedAt) || tsMillis(a.createdAt)));
    if (filters.category !== 'All') items = items.filter((l) => l.category === filters.category);
    if (filters.status !== 'All') items = items.filter((l) => l.status === filters.status.toLowerCase());
    if (filters.q) items = items.filter((l) => [l.title, l.slug, l.category, l.version].join(' ').toLowerCase().includes(filters.q));
    if (!items.length) {
      itemsHost.replaceChildren(el('div', { class: 'empty' }, el('strong', { text: S.listings.length ? 'No listings match your filters' : 'No listings yet' }), S.listings.length ? 'Clear the search or filters.' : 'Tap “Add listing” to publish your first real release.'));
      return;
    }
    itemsHost.replaceChildren(...items.map(itemRow));
  }

  function itemRow(l) {
    const r = ratingOf(l);
    const pub = l.status === 'published' && l.isPublished;
    return el(
      'div',
      { class: 'admin-listing' },
      safeImg(l.iconUrl, DEFAULT_ICON, '', 'app-icon'),
      el(
        'div',
        { class: 'stack', style: { gap: '4px' } },
        el('strong', { text: l.title }),
        el('div', { class: 'app-meta' }, el('span', { class: 'badge ' + (pub ? 'badge-green' : 'badge-warn'), text: pub ? 'Published' : 'Draft' }), l.isFeatured ? el('span', { class: 'badge badge-blue', text: 'Featured' }) : null, el('span', { text: l.category }), l.version ? el('span', { text: 'v' + l.version }) : null, l.fileFormat ? el('span', { class: 'badge', text: l.fileFormat }) : null, Number(l.fileSize) ? el('span', { text: fmtBytes(l.fileSize) }) : null),
        el('div', { class: 'app-stats' }, el('span', { text: `${fmtNum(l.downloads)} downloads` }), r === null ? el('span', { text: 'No ratings' }) : el('span', {}, starsEl(r), ` ${r.toFixed(1)} (${l.ratingCount})`), el('span', { text: `${fmtNum(l.commentCount)} comments` }), el('span', { text: 'Updated ' + fmtDate(l.updatedAt || l.createdAt) }))
      ),
      el(
        'div',
        { class: 'actions' },
        btn('Edit', { cls: 'btn-sm', icon: 'edit', onClick: () => openEditor(l) }),
        btn('New version', { cls: 'btn-sm', icon: 'upload', onClick: () => openEditor(l, { newVersion: true }) }),
        btn(pub ? 'Unpublish' : 'Publish', { cls: 'btn-sm', icon: pub ? 'eye' : 'check', onClick: () => patch(l, { status: pub ? 'draft' : 'published', isPublished: !pub }, pub ? 'Moved to drafts' : 'Published to the store') }),
        btn(l.isFeatured ? 'Unfeature' : 'Feature', { cls: 'btn-sm', icon: 'pin', onClick: () => patch(l, { isFeatured: !l.isFeatured }, l.isFeatured ? 'Removed from featured' : 'Pinned as featured') }),
        el('a', { class: 'btn btn-sm btn-ghost', href: `index.html?app=${encodeURIComponent(l.slug || l.id)}`, target: '_blank', rel: 'noopener' }, svgIcon('open', 14), 'View'),
        btn('Delete', { cls: 'btn-sm btn-danger', icon: 'trash', onClick: () => remove(l) })
      )
    );
  }

  async function patch(l, data, okMsg) {
    try {
      await updateDoc(doc(db, 'listings', l.id), { ...data, updatedAt: serverTimestamp() });
      showToast(okMsg, 'success');
    } catch (e) {
      showErrorBanner({ key: 'listing-write', ...formatError(e, 'listing update') });
    }
  }

  async function remove(l) {
    if (!(await confirmDialog(`Delete “${l.title}” permanently? Its comments are deleted too. This cannot be undone.`, { confirmText: 'Delete listing', danger: true, title: 'Delete listing' }))) return;
    try {
      const comments = await getDocs(collection(db, 'listings', l.id, 'comments'));
      for (let i = 0; i < comments.docs.length; i += 400) {
        const b = writeBatch(db);
        comments.docs.slice(i, i + 400).forEach((d) => b.delete(d.ref));
        await b.commit();
      }
      await deleteDoc(doc(db, 'listings', l.id));
      showToast('Listing deleted', 'success');
    } catch (e) {
      showErrorBanner({ key: 'listing-write', ...formatError(e, 'delete listing') });
    }
  }

  /* ---------------------------------------------------------- editor */
  function openEditor(existing, { newVersion = false } = {}) {
    editing = true;
    listHost.classList.add('hidden');
    editorHost.classList.remove('hidden');
    const E = existing
      ? { ...emptyListing(), ...existing, screenshots: Array.isArray(existing.screenshots) ? existing.screenshots.slice() : [], releaseDate: existing.releaseDate ? new Date(tsMillis(existing.releaseDate)).toISOString().slice(0, 10) : emptyListing().releaseDate }
      : emptyListing();
    const oldVersion = existing ? existing.version : '';
    if (newVersion) {
      E.version = '';
      E.whatsNew = '';
      E.releaseDate = new Date().toISOString().slice(0, 10);
    }
    let slugTouched = !!existing;
    const inputs = {};
    const bind = (key, node) => {
      inputs[key] = node;
      node.addEventListener('input', () => {
        E[key] = node.type === 'number' ? Number(node.value) || 0 : node.value;
        if (key === 'title' && !slugTouched) setField('slug', slugify(E.title));
        if (key === 'slug') slugTouched = true;
        if (['iconUrl', 'bannerUrl'].includes(key)) renderMedia();
      });
      return node;
    };
    const setField = (key, val) => {
      E[key] = val;
      if (inputs[key]) inputs[key].value = typeof val === 'string' && val.startsWith('data:') ? '' : (val ?? '');
      if (['iconUrl', 'bannerUrl', 'screenshots'].includes(key)) renderMedia();
    };
    const field = (label, node, hint, cls = '') => el('div', { class: 'field ' + cls }, el('label', { text: label }), node, hint ? el('span', { class: 'hint', text: hint }) : null);
    const text = (key, attrs = {}) => bind(key, el('input', { type: 'text', value: E[key] ?? '', ...attrs }));
    const area = (key, rows, attrs = {}) => bind(key, el('textarea', { rows: String(rows), value: E[key] ?? '', ...attrs }));

    const fileBackend = backendSelect(FILE_BACKENDS, S.admin.fileBackend || 'manual');
    const imageBackend = backendSelect(IMAGE_BACKENDS, S.admin.imageBackend || 'inline');
    const getSlug = () => slugify(E.slug || E.title);

    /* release file */
    const fileInfo = el('div', { class: 'meta-grid hidden' });
    const shaStatus = el('div', { class: 'small muted' });
    let pending = null;
    const showInfo = () => {
      fileInfo.classList.toggle('hidden', !E.fileName);
      fileInfo.replaceChildren(
        el('div', {}, el('b', { text: 'Filename' }), E.fileName || '—'),
        el('div', {}, el('b', { text: 'Format' }), E.fileFormat || '—'),
        el('div', {}, el('b', { text: 'MIME type' }), E.mimeType || '—'),
        el('div', {}, el('b', { text: 'Size' }), E.fileSize ? `${fmtBytes(E.fileSize)} (${fmtNum(E.fileSize)} bytes)` : '—')
      );
    };
    const fileRow = uploadRow('Release file');
    fileRow.root.classList.add('hidden');
    const runUpload = makeTask(fileRow, async (signal, onProgress) => {
      if (!pending) throw new Error('Choose a file first.');
      const backend = fileBackend.value;
      if (backend === 'manual') throw new Error('Metadata and SHA-256 detected. No upload backend is selected — pick GitHub / Supabase above, or paste a direct link below.');
      if (!E.title.trim()) throw new Error('Enter the listing title first (used for the release tag), then tap Retry.');
      const res = await uploadAsset({ backend, blob: pending, fileName: pending.name, mime: E.mimeType || pending.type, kind: 'file', config: S.admin, slug: getSlug(), version: E.version, title: E.title, onProgress, signal });
      setField('downloadUrl', res.url);
      E.storageBackend = res.backend;
      showToast('File uploaded — public link filled in', 'success');
      return res;
    });
    const handleRelease = async (file) => {
      pending = file;
      const fmt = formatFromName(file.name);
      setField('fileName', file.name);
      setField('fileFormat', FILE_FORMATS.includes(fmt) ? fmt : 'OTHER');
      setField('fileSize', file.size);
      setField('mimeType', file.type || 'application/octet-stream');
      showInfo();
      fileRow.root.classList.remove('hidden');
      shaStatus.textContent = 'Computing SHA-256 checksum…';
      try {
        const r = await sha256File(file);
        if (r.hash) {
          setField('sha256', r.hash);
          shaStatus.textContent = 'SHA-256 computed in your browser ✓';
        } else {
          setField('sha256', '');
          shaStatus.textContent = '⚠ ' + r.reason;
        }
      } catch (e) {
        shaStatus.textContent = '⚠ Could not compute checksum: ' + (e.message || e);
      }
      runUpload();
    };
    const releaseZone = dropZone({ accept: RELEASE_ACCEPT, label: 'Choose release file from device', hint: 'APK, AAB, XAPK, EXE, MSI, DMG, DEB, ZIP, RAR, 7Z, PDF, HTML, MP4, MP3, TXT, scripts…', onFiles: (fs) => handleRelease(fs[0]) });

    const urlInput = bind('downloadUrl', el('input', { type: 'url', inputmode: 'url', placeholder: 'https://github.com/Ghassan-Gbz/repo/releases/download/v1.0.0/app.apk', value: E.downloadUrl }));
    const autofill = btn('Auto-fill from link', {
      cls: 'btn-sm',
      icon: 'refresh',
      onClick: async () => {
        const p = await probeUrl(urlInput.value);
        if (p.error) return showToast(p.error, 'error');
        E.downloadUrl = p.url;
        if (p.fileName) {
          setField('fileName', p.fileName);
          const fmt = formatFromName(p.fileName);
          if (extOf(p.fileName)) setField('fileFormat', FILE_FORMATS.includes(fmt) ? fmt : 'OTHER');
        }
        if (p.size) setField('fileSize', p.size);
        if (p.mime) setField('mimeType', p.mime);
        E.storageBackend = 'manual';
        showInfo();
        showToast(p.size ? 'Metadata filled from the link' : `Filename/format filled. Size unavailable from ${p.host} (CORS) — enter it manually.`, p.size ? 'success' : 'info');
      }
    });

    const fmtSel = bind('fileFormat', el('select', {}, FILE_FORMATS.map((f) => el('option', { value: f, text: f }))));
    fmtSel.value = FILE_FORMATS.includes(E.fileFormat) ? E.fileFormat : 'OTHER';
    const sizeIn = bind('fileSize', el('input', { type: 'number', min: '0', value: E.fileSize || '' }));
    const shaIn = bind('sha256', el('input', { type: 'text', placeholder: '64 hex characters (auto-filled for device files)', value: E.sha256, class: 'mono' }));
    const mimeIn = bind('mimeType', el('input', { type: 'text', value: E.mimeType }));
    const nameIn = bind('fileName', el('input', { type: 'text', value: E.fileName }));
    [fmtSel, sizeIn, shaIn, mimeIn, nameIn].forEach((n) => n.addEventListener('input', showInfo));

    /* media */
    const iconPrev = el('div', { class: 'thumbs' });
    const bannerPrev = el('div', { class: 'thumbs' });
    const shotsPrev = el('div', { class: 'thumbs' });
    function renderMedia() {
      iconPrev.replaceChildren(E.iconUrl ? el('div', { class: 'thumb' }, safeImg(E.iconUrl, DEFAULT_ICON, 'Icon preview'), el('button', { class: 'btn-icon', type: 'button', 'aria-label': 'Remove icon', onclick: () => setField('iconUrl', '') }, svgIcon('close', 14))) : null);
      bannerPrev.replaceChildren(E.bannerUrl ? el('div', { class: 'thumb wide' }, safeImg(E.bannerUrl, DEFAULT_BANNER, 'Banner preview'), el('button', { class: 'btn-icon', type: 'button', 'aria-label': 'Remove banner', onclick: () => setField('bannerUrl', '') }, svgIcon('close', 14))) : null);
      shotsPrev.replaceChildren(
        ...E.screenshots.map((s, i) => el('div', { class: 'thumb' }, safeImg(s, DEFAULT_BANNER, 'Screenshot ' + (i + 1)), el('button', { class: 'btn-icon', type: 'button', 'aria-label': 'Remove screenshot', onclick: () => ((E.screenshots = E.screenshots.filter((_, j) => j !== i)), renderMedia()) }, svgIcon('close', 14))))
      );
    }
    const picker = (kind, multiple, onUrl) => createImagePicker({ kind, multiple, S, getBackend: () => imageBackend.value, getSlug, getTitle: () => E.title, onUrl });
    const iconPick = picker('icon', false, (u) => setField('iconUrl', u));
    const bannerPick = picker('banner', false, (u) => setField('bannerUrl', u));
    const shotPick = picker('screenshot', true, (u) => ((E.screenshots = [...E.screenshots, u]), renderMedia()));
    const iconUrlIn = bind('iconUrl', el('input', { type: 'url', placeholder: 'or paste https:// image link', value: E.iconUrl.startsWith('data:') ? '' : E.iconUrl }));
    const bannerUrlIn = bind('bannerUrl', el('input', { type: 'url', placeholder: 'or paste https:// image link', value: E.bannerUrl.startsWith('data:') ? '' : E.bannerUrl }));
    const shotUrlIn = el('input', { type: 'url', placeholder: 'or paste https:// screenshot link' });
    const addShot = btn('Add', {
      cls: 'btn-sm',
      onClick: () => {
        const u = safeImgSrc(shotUrlIn.value);
        if (!u) return showToast('Enter a valid https:// image link.', 'error');
        E.screenshots = [...E.screenshots, u];
        shotUrlIn.value = '';
        renderMedia();
      }
    });
    renderMedia();
    showInfo();
    if (E.fileName) fileInfo.classList.remove('hidden');

    /* save */
    const saveBtn = btn(existing ? 'Save changes' : 'Create listing', { cls: 'btn-primary btn-lg', icon: 'check' });
    saveBtn.addEventListener('click', async () => {
      const title = E.title.trim();
      if (!title) return showToast('Title is required.', 'error');
      if (!CATEGORIES.includes(E.category)) return showToast('Choose a category.', 'error');
      let slug = slugify(E.slug || title) || 'listing';
      const taken = (s) => S.listings.some((x) => x.slug === s && (!existing || x.id !== existing.id));
      let n = 2;
      const base = slug;
      while (taken(slug)) slug = `${base}-${n++}`;
      const published = E.status === 'published';
      let url = '';
      if (E.downloadUrl.trim()) {
        const v = validateDirectUrl(E.downloadUrl);
        if (!v.ok) return showToast('Download link: ' + v.error, 'error');
        url = v.url;
      } else if (published) return showToast('A published listing needs a download link — upload a file or paste a direct HTTPS link.', 'error');
      if (published && !E.version.trim()) return showToast('Version is required for published listings.', 'error');
      if (newVersion && E.version.trim() === oldVersion) return showToast(`Enter a new version number (current is ${oldVersion}).`, 'error');
      const sha = E.sha256.trim().toLowerCase();
      if (sha && !/^[a-f0-9]{64}$/.test(sha)) return showToast('SHA-256 must be exactly 64 hex characters (or leave empty).', 'error');
      const icon = safeImgSrc(E.iconUrl);
      const banner = safeImgSrc(E.bannerUrl);
      const shots = E.screenshots.map(safeImgSrc).filter(Boolean).slice(0, 8);
      const inlineChars = [icon, banner, ...shots].filter((s) => s && s.startsWith('data:')).reduce((a, s) => a + s.length, 0);
      if (inlineChars > INLINE_DOC_BUDGET * 1.37) return showToast('Inline (Firestore) images are too large together. Use Supabase/GitHub image hosting or fewer screenshots.', 'error');
      const date = E.releaseDate ? new Date(E.releaseDate + 'T12:00:00') : new Date();
      const payload = {
        title: title.slice(0, 120), slug, category: E.category, version: E.version.trim().slice(0, 40), status: published ? 'published' : 'draft', isPublished: published, isFeatured: !!E.isFeatured,
        description: E.description.trim().slice(0, 8000), whatsNew: E.whatsNew.trim().slice(0, 4000), requirements: E.requirements.trim().slice(0, 2000),
        releaseDate: Timestamp.fromDate(isNaN(date) ? new Date() : date), downloadUrl: url, fileName: E.fileName.slice(0, 200), fileFormat: (E.fileFormat || 'OTHER').toUpperCase().slice(0, 16),
        fileSize: Number(E.fileSize) || 0, mimeType: E.mimeType.slice(0, 120), sha256: sha, iconUrl: icon, bannerUrl: banner, screenshots: shots, storageBackend: E.storageBackend || 'manual', updatedAt: serverTimestamp()
      };
      saveBtn.disabled = true;
      try {
        if (existing) await updateDoc(doc(db, 'listings', existing.id), payload);
        else await setDoc(doc(collection(db, 'listings')), { ...payload, downloads: 0, ratingSum: 0, ratingCount: 0, ratingAverage: 0, commentCount: 0, createdAt: serverTimestamp() });
        showToast(existing ? 'Listing saved' : 'Listing created', 'success');
        closeEditor();
      } catch (e) {
        saveBtn.disabled = false;
        showErrorBanner({ key: 'listing-write', ...formatError(e, 'save listing') });
      }
    });

    const statusSel = bind('status', el('select', {}, el('option', { value: 'draft', text: 'Draft (hidden from store)' }), el('option', { value: 'published', text: 'Published (visible to everyone)' })));
    statusSel.value = E.status;
    const catSel = bind('category', el('select', {}, CATEGORIES.map((c) => el('option', { value: c, text: c }))));
    catSel.value = E.category;
    const feat = el('input', { type: 'checkbox', checked: !!E.isFeatured });
    feat.addEventListener('change', () => (E.isFeatured = feat.checked));

    editorHost.replaceChildren(
      el('div', { class: 'row between gap wrap' }, el('h2', { text: newVersion ? `Upload new version — ${existing.title}` : existing ? `Edit listing — ${existing.title}` : 'Add new listing' }), btn('Back to listings', { cls: 'btn-ghost', onClick: closeEditor })),
      newVersion ? el('div', { class: 'info-box', text: `Current version is ${oldVersion}. Enter the new version number, write the changelog under “What’s new”, then replace the release file below.` }) : null,
      el(
        'div',
        { class: 'card form-grid' },
        field('Title *', text('title', { maxlength: '120', placeholder: 'App or file name' })),
        field('Slug (URL id)', text('slug', { maxlength: '60' }), 'Used in share links: ?app=slug'),
        field('Category', catSel),
        field('Version', text('version', { maxlength: '40', placeholder: '1.0.0' })),
        field('Status', statusSel),
        field('Release date', bind('releaseDate', el('input', { type: 'date', value: E.releaseDate }))),
        el('label', { class: 'check full' }, feat, 'Feature / pin on the store home'),
        field('Description', area('description', 5, { maxlength: '8000' }), null, 'full'),
        field('What’s new (changelog)', area('whatsNew', 4, { maxlength: '4000' }), null, 'full'),
        field('System / platform requirements', area('requirements', 3, { maxlength: '2000', placeholder: 'e.g. Android 8.0+ · 120 MB free space' }), null, 'full')
      ),
      el(
        'div',
        { class: 'card stack' },
        el('h3', { text: 'Release file' }),
        field('Upload target for the release file', fileBackend, 'Configured in Settings & SEO → Upload Manager. Tokens never leave this browser.'),
        releaseZone.root,
        fileInfo,
        shaStatus,
        fileRow.root,
        field('Direct download URL (https) *', urlInput, 'Filled automatically after upload — or paste any verified direct HTTPS link (GitHub Releases, Cloudflare R2, …).'),
        el('div', {}, autofill),
        el('div', { class: 'form-grid' }, field('File name', nameIn), field('Format', fmtSel), field('Size (bytes)', sizeIn), field('MIME type', mimeIn), field('SHA-256 checksum', shaIn, 'Shown as “Verified Release” on the store when present.', 'full'))
      ),
      el(
        'div',
        { class: 'card stack' },
        el('h3', { text: 'Images' }),
        field('Upload target for images', imageBackend, 'Inline = tiny compressed WebP saved inside the listing (capped for Firestore). Use Supabase/GitHub for bigger images.'),
        el('div', { class: 'form-grid' }, el('div', { class: 'stack' }, el('span', { class: 'label', text: 'App icon' }), iconPick, iconUrlIn, iconPrev), el('div', { class: 'stack' }, el('span', { class: 'label', text: 'Banner' }), bannerPick, bannerUrlIn, bannerPrev)),
        el('div', { class: 'stack' }, el('span', { class: 'label', text: 'Screenshots' }), shotPick, el('div', { class: 'row gap' }, shotUrlIn, addShot), shotsPrev)
      ),
      el('div', { class: 'row gap wrap end' }, btn('Cancel', { cls: 'btn-ghost', onClick: closeEditor }), saveBtn)
    );
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function closeEditor() {
    editing = false;
    editorHost.classList.add('hidden');
    editorHost.replaceChildren();
    listHost.classList.remove('hidden');
    renderItems();
  }

  return { root, update: renderItems };
}

