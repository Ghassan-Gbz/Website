/* GBZ Store — public storefront (Play Store–inspired). 100% real Firestore data, zero demo content. */
import { auth, db, isFirebaseConfigured, renderSetupChecklist, OWNER_EMAIL, DEVELOPER_NAME } from './firebase-config.js';
import { collection, doc, query, where, writeBatch, increment, serverTimestamp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
import { GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import {
  $, el, btn, svgIcon, safeImg, avatarEl, starsEl, safeImgSrc, safeUrl, fmtBytes, fmtNum, fmtCompact, fmtDate, timeAgo, tsMillis,
  ratingOf, copyText, debounce, sleep, showToast, showErrorBanner, formatError, openModal, createConnectionMonitor, listen, local, session,
  getVisitorId, guestLabel, DEFAULT_ICON, DEFAULT_BANNER, CATEGORIES, truncate
} from './utils.js';
import { trackVisit, logDownload } from './tracking.js';

const state = {
  listings: [],
  listingsLoaded: false,
  listingsError: null,
  stats: { totalVisits: 0, uniqueVisitors: 0, totalDownloads: 0 },
  settings: {},
  user: null,
  category: 'All',
  sort: 'downloads',
  q: '',
  categories: CATEGORIES.slice()
};
let monitor = null;
let detail = null; // { id, modal, refs, unsub }

/* ------------------------------------------------------------ boot */
function boot() {
  $('#year').textContent = String(new Date().getFullYear());
  wireStatic();
  renderChips();
  renderHero();
  renderKpis();
  renderList();

  if (!isFirebaseConfigured()) {
    const pill = $('#conn');
    pill.className = 'pill pill-bad';
    pill.replaceChildren(el('span', { class: 'dot' }), document.createTextNode('Setup needed'));
    renderSetupChecklist($('#setup-slot'));
    $('#grid').replaceChildren();
    return;
  }

  monitor = createConnectionMonitor($('#conn'));
  let authReady;
  let settingsReady;
  let listingsReady;
  const authP = new Promise((r) => (authReady = r));
  const settingsP = new Promise((r) => (settingsReady = r));
  const listingsP = new Promise((r) => (listingsReady = r));

  onAuthStateChanged(
    auth,
    (u) => {
      state.user = u;
      renderAuth();
      if (detail) detail.refs.onAuth && detail.refs.onAuth();
      authReady();
    },
    (e) => {
      showErrorBanner({ key: 'auth', ...formatError(e, 'auth') });
      authReady();
    }
  );

  listen(monitor, 'listings', query(collection(db, 'listings'), where('isPublished', '==', true)), (snap) => {
    state.listings = snap.docs.map((d) => ({ id: d.id, ...d.data() })).filter((l) => l.title);
    state.listingsLoaded = true;
    state.listingsError = null;
    renderKpis();
    renderList();
    syncDetail();
    listingsReady();
  }, {
    onError: (e) => {
      state.listingsLoaded = true;
      state.listingsError = formatError(e, 'listings');
      renderList();
      listingsReady();
    }
  });

  listen(monitor, 'stats', doc(db, 'stats', 'store'), (snap) => {
    state.stats = { totalVisits: 0, uniqueVisitors: 0, totalDownloads: 0, ...(snap.exists() ? snap.data() : {}) };
    renderKpis();
  });

  listen(monitor, 'settings', doc(db, 'settings', 'site'), (snap) => {
    applySettings(snap.exists() ? snap.data() : {});
    settingsReady();
  }, { onError: () => settingsReady() });

  Promise.all([authP, Promise.race([settingsP, sleep(2500)]), Promise.race([listingsP, sleep(2500)])]).then(() => {
    const target = deepLinkListing();
    if (target) openDetail(target.id);
    trackVisit({ user: state.user, listing: target, settings: state.settings });
  });
}

/* ------------------------------------------------------------ static wiring */
function wireStatic() {
  const search = $('#search');
  search.addEventListener(
    'input',
    debounce(() => {
      state.q = search.value.trim().toLowerCase();
      renderList();
    }, 150)
  );
  document.addEventListener('keydown', (e) => {
    const t = e.target;
    const typing = t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable);
    if (e.key === '/' && !typing && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      search.focus();
    }
  });
  $('#sort').addEventListener('change', (e) => {
    state.sort = e.target.value;
    renderList();
  });
  $('#privacy-link').addEventListener('click', () => legalModal('privacy'));
  $('#dmca-link').addEventListener('click', () => legalModal('dmca'));
  window.addEventListener('popstate', () => {
    const t = deepLinkListing();
    if (t) openDetail(t.id, { silent: true });
    else if (detail) detail.modal.close();
  });
}

function deepLinkKey() {
  return new URLSearchParams(location.search).get('app') || (/[#&]app=([^&]+)/.exec(location.hash) || [])[1] || '';
}

function deepLinkListing() {
  const k = decodeURIComponent(deepLinkKey());
  return k ? state.listings.find((l) => l.slug === k || l.id === k) || null : null;
}

function applySettings(s) {
  state.settings = s || {};
  const title = s.storeTitle || 'GBZ Store';
  document.title = s.seoTitle || `${title} — Official Apps, Software and Files by ${DEVELOPER_NAME}`;
  const desc = s.seoDescription || s.tagline;
  if (desc) {
    const m = document.querySelector('meta[name="description"]');
    if (m) m.setAttribute('content', desc);
  }
  if (Array.isArray(s.categories) && s.categories.length) {
    const ok = CATEGORIES.filter((c) => s.categories.includes(c));
    state.categories = ok.length ? ok : CATEGORIES.slice();
  } else state.categories = CATEGORIES.slice();
  if (state.category !== 'All' && !state.categories.includes(state.category)) state.category = 'All';
  $('#brand-name').textContent = title;
  renderChips();
  renderHero();
  renderList();
}

/* ------------------------------------------------------------ hero / kpis / chips */
function renderHero() {
  const hero = $('#hero');
  const s = state.settings || {};
  const custom = safeImgSrc(s.bannerUrl);
  hero.classList.toggle('is-default', !custom);
  const img = el('img', { class: 'hero-img', alt: 'GBZ Store — Official Apps, Software and Files by Ghassan Bin Zia', decoding: 'async', referrerpolicy: 'no-referrer' });
  const chain = [custom, DEFAULT_BANNER].filter(Boolean);
  let i = 0;
  const next = () => {
    const u = chain[i++];
    if (u) img.src = u;
    else img.remove();
  };
  img.addEventListener('error', next);
  next();
  hero.replaceChildren(
    img,
    custom
      ? el('div', { class: 'hero-copy' }, el('h1', { text: s.storeTitle || 'GBZ Store' }), el('p', { text: s.tagline || `Official apps, software and files by ${DEVELOPER_NAME}` }))
      : null
  );
}

function renderKpis() {
  const total = state.listings.length;
  let sum = 0;
  let cnt = 0;
  state.listings.forEach((l) => {
    sum += Number(l.ratingSum) || 0;
    cnt += Number(l.ratingCount) || 0;
  });
  const live = isFirebaseConfigured();
  const num = (n) => (live ? fmtNum(n) : '—');
  const items = [
    ['Total Visitors', num(state.stats.totalVisits), 'sessions, counted once each'],
    ['Total Downloads', num(state.stats.totalDownloads), 'initiated downloads'],
    ['Published Releases', live && state.listingsLoaded ? fmtNum(total) : '—', 'live in the store'],
    ['Ratings Average', cnt > 0 ? (sum / cnt).toFixed(1) : '—', cnt > 0 ? `from ${fmtNum(cnt)} rating${cnt === 1 ? '' : 's'}` : 'no ratings yet']
  ];
  $('#kpis').replaceChildren(
    ...items.map(([label, value, sub]) => el('div', { class: 'kpi' }, el('div', { class: 'kpi-label', text: label }), el('div', { class: 'kpi-value', text: value }), el('div', { class: 'kpi-sub', text: sub })))
  );
  $('#live-line').textContent = live ? `${fmtNum(state.stats.totalVisits)} total visitors · ${fmtNum(state.stats.totalDownloads)} downloads (live)` : '';
}

function renderChips() {
  const wrap = $('#chips');
  const make = (label) =>
    el('button', {
      class: 'chip',
      type: 'button',
      'aria-pressed': String(state.category === label),
      text: label,
      onclick: () => {
        state.category = label;
        renderChips();
        renderList();
      }
    });
  wrap.replaceChildren(make('All'), ...state.categories.map(make));
}

/* ------------------------------------------------------------ listing grid */
const updatedMs = (l) => tsMillis(l.updatedAt) || tsMillis(l.createdAt);

function visibleListings() {
  let items = state.listings.filter((l) => state.category === 'All' || l.category === state.category);
  if (state.q) {
    const toks = state.q.split(/\s+/).filter(Boolean);
    items = items.filter((l) => {
      const hay = [l.title, l.category, l.description, l.version, l.fileFormat].join(' ').toLowerCase();
      return toks.every((t) => hay.includes(t));
    });
  }
  const by = {
    downloads: (a, b) => (b.downloads || 0) - (a.downloads || 0),
    updated: (a, b) => updatedMs(b) - updatedMs(a),
    rating: (a, b) => (ratingOf(b) ?? -1) - (ratingOf(a) ?? -1) || (b.ratingCount || 0) - (a.ratingCount || 0),
    az: (a, b) => String(a.title).localeCompare(String(b.title))
  }[state.sort];
  return items.sort(by);
}

function appCard(l) {
  const r = ratingOf(l);
  return el(
    'a',
    {
      class: 'app-card',
      href: `?app=${encodeURIComponent(l.slug || l.id)}`,
      onclick: (e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1) return;
        e.preventDefault();
        openDetail(l.id);
      }
    },
    safeImg(l.iconUrl, DEFAULT_ICON, '', 'app-icon'),
    el(
      'div',
      { class: 'app-info' },
      el('div', { class: 'app-title', text: l.title }),
      el(
        'div',
        { class: 'app-meta' },
        el('span', { class: 'cat-chip', text: l.category || 'Other' }),
        l.version ? el('span', { class: 'badge', text: 'v' + l.version }) : null,
        l.fileFormat ? el('span', { class: 'badge badge-blue', text: l.fileFormat }) : null,
        Number(l.fileSize) > 0 ? el('span', { text: fmtBytes(l.fileSize) }) : null
      ),
      el(
        'div',
        { class: 'app-stats' },
        r === null ? el('span', { text: 'No ratings yet' }) : el('span', {}, starsEl(r), ` ${r.toFixed(1)} (${fmtNum(l.ratingCount)})`),
        el('span', {}, svgIcon('download', 13), ' ' + fmtCompact(l.downloads))
      ),
      l.sha256 ? el('span', { class: 'badge badge-green', style: { alignSelf: 'flex-start' } }, svgIcon('verified', 12), 'Verified Release') : null
    )
  );
}

function renderList() {
  const grid = $('#grid');
  const feat = $('#featured');
  const title = $('#list-title');
  if (!isFirebaseConfigured()) return;
  if (state.listingsError) {
    feat.replaceChildren();
    grid.replaceChildren(
      el('div', { class: 'empty', style: { gridColumn: '1 / -1' } }, el('strong', { text: 'Could not load releases' }), state.listingsError.title + ' — ' + state.listingsError.message, el('div', { class: 'small' }, 'Details are in the red banner above (tap "Copy Details").'))
    );
    return;
  }
  if (!state.listingsLoaded) {
    grid.replaceChildren(...[1, 2, 3].map(() => el('div', { class: 'skeleton' })));
    return;
  }
  const items = visibleListings();
  const showFeatured = state.category === 'All' && !state.q;
  const featured = showFeatured ? items.filter((l) => l.isFeatured).slice(0, 10) : [];
  feat.replaceChildren(featured.length ? el('div', { class: 'section-title' }, el('h2', { text: 'Featured' })) : null, featured.length ? el('div', { class: 'featured-row' }, featured.map(appCard)) : null);
  title.textContent = state.q ? `Results for “${truncate(state.q, 40)}”` : state.category === 'All' ? 'All releases' : state.category;
  if (!items.length) {
    const none = !state.listings.length;
    grid.replaceChildren(
      el(
        'div',
        { class: 'empty', style: { gridColumn: '1 / -1' } },
        el('strong', { text: none ? 'No releases published yet' : 'Nothing matches your filters' }),
        none ? 'Published apps and files from Ghassan Bin Zia will appear here the moment they go live.' : 'Try another category or clear the search.'
      )
    );
    return;
  }
  grid.replaceChildren(...items.map(appCard));
}

/* ------------------------------------------------------------ auth */
async function doSignIn() {
  try {
    await signInWithPopup(auth, new GoogleAuthProvider());
    showToast('Signed in', 'success');
  } catch (e) {
    if (['auth/popup-closed-by-user', 'auth/cancelled-popup-request'].includes(e.code)) return;
    const info = formatError(e, 'google-sign-in');
    if (e.code === 'auth/unauthorized-domain') info.message = 'Add this domain (ghassan-gbz.github.io) to Firebase Authentication → Settings → Authorized domains.';
    showErrorBanner({ key: 'signin', ...info });
  }
}

function renderAuth() {
  const slot = $('#auth-slot');
  const u = state.user;
  if (!u) {
    slot.replaceChildren(btn('Sign in', { cls: 'btn-sm', icon: 'user', onClick: doSignIn, title: 'Sign in with Google to post verified reviews' }));
    return;
  }
  slot.replaceChildren(
    el('button', { class: 'btn btn-sm btn-ghost', type: 'button', title: 'Account', onclick: openAccount }, avatarEl(u.displayName || u.email, u.photoURL, 'sm'), el('span', { class: 'hide-xs', text: truncate((u.displayName || 'Account').split(' ')[0], 12) }))
  );
}

function openAccount() {
  const u = state.user;
  if (!u) return;
  const isOwner = (u.email || '').toLowerCase() === OWNER_EMAIL;
  const m = openModal({
    title: 'Your account',
    size: 'sm',
    content: el(
      'div',
      { class: 'stack' },
      el('div', { class: 'row gap' }, avatarEl(u.displayName || u.email, u.photoURL), el('div', {}, el('strong', { text: u.displayName || 'Google user' }), el('div', { class: 'muted small', text: u.email || '' }))),
      el('p', { class: 'muted small', text: 'Your email is never shown publicly. Reviews show your name and photo with a “Verified user” badge.' }),
      isOwner ? el('a', { class: 'btn btn-ghost', href: 'admin.html' }, 'Open GBZ Admin') : null,
      btn('Sign out', {
        cls: 'btn-danger',
        onClick: async () => {
          await signOut(auth);
          m.close();
          showToast('Signed out');
        }
      })
    )
  });
}

/* ------------------------------------------------------------ detail modal */
function fileOk(l) {
  return safeUrl(l.downloadUrl);
}

function openDetail(id, { silent = false } = {}) {
  const l = state.listings.find((x) => x.id === id);
  if (!l) return;
  if (detail) {
    const old = detail;
    detail = null;
    old.modal.close();
  }
  const refs = {};
  const ctx = { id, refs, unsub: null, comments: [] };
  const modal = openModal({
    size: 'lg',
    content: buildDetail(l, ctx),
    onClose: () => {
      if (ctx.unsub) ctx.unsub();
      if (detail === ctx) detail = null;
      if (deepLinkKey()) history.replaceState(null, '', location.pathname);
    }
  });
  ctx.modal = modal;
  detail = ctx;
  if (!silent) history.replaceState(null, '', `?app=${encodeURIComponent(l.slug || l.id)}`);
  ctx.unsub = listen(
    monitor,
    'comments',
    query(collection(db, 'listings', id, 'comments'), where('isHidden', '==', false)),
    (snap) => {
      ctx.comments = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      renderComments(ctx);
    }
  );
}

function syncDetail() {
  if (!detail) return;
  const l = state.listings.find((x) => x.id === detail.id);
  if (!l) {
    detail.modal.close();
    showToast('This release is no longer available.', 'info');
    return;
  }
  const r = detail.refs;
  const rt = ratingOf(l);
  if (r.rating) r.rating.textContent = rt === null ? '—' : rt.toFixed(1);
  if (r.ratingSub) r.ratingSub.textContent = rt === null ? 'No ratings yet' : `${fmtNum(l.ratingCount)} rating${l.ratingCount === 1 ? '' : 's'}`;
  if (r.downloads) r.downloads.textContent = fmtNum(l.downloads);
  renderComments(detail);
}

function buildDetail(l, ctx) {
  const refs = ctx.refs;
  const rt = ratingOf(l);
  const url = fileOk(l);
  const shots = [l.bannerUrl, ...(Array.isArray(l.screenshots) ? l.screenshots : [])].map(safeImgSrc).filter(Boolean);
  const fact = (label, value, key, sub) => {
    const b = el('b', { text: value });
    if (key) refs[key] = b;
    let s = el('span', { text: sub || label });
    if (key === 'rating') refs.ratingSub = s;
    return el('div', { class: 'fact' }, b, s);
  };

  refs.guest = el('input', { type: 'text', maxlength: '40', placeholder: 'Your name (optional) — shown in the owner’s download log', value: local.get('gbz_guest_name') || '', autocomplete: 'nickname' });
  refs.guestWrap = el('div', { class: 'field' }, el('label', { text: 'Your name (optional)' }), refs.guest);
  const syncGuest = () => refs.guestWrap.classList.toggle('hidden', !!state.user);
  refs.onAuth = () => {
    syncGuest();
    renderForm(ctx);
  };
  syncGuest();

  const dlBtn = el('button', { class: 'btn btn-primary btn-lg btn-block', type: 'button', disabled: !url, onclick: () => startDownload(l, refs) }, svgIcon('download', 20), el('span', { text: url ? `Download${Number(l.fileSize) > 0 ? ' · ' + fmtBytes(l.fileSize) : ''}` : 'File unavailable' }));

  refs.formWrap = el('div', { class: 'stack' });
  refs.list = el('div', {});
  refs.summary = el('div', { class: 'stack' });

  const root = el(
    'div',
    { class: 'stack-lg' },
    el(
      'div',
      { class: 'detail-head' },
      safeImg(l.iconUrl, DEFAULT_ICON, '', 'app-icon lg'),
      el(
        'div',
        { class: 'stack', style: { gap: '6px', paddingRight: '34px' } },
        el('h2', { text: l.title }),
        el('div', { style: { color: 'var(--accent)', fontWeight: '700', fontSize: '14px' }, text: DEVELOPER_NAME }),
        el('div', { class: 'app-meta' }, el('span', { class: 'badge', text: l.category || 'Other' }), l.version ? el('span', { class: 'badge', text: 'v' + l.version }) : null, l.sha256 ? el('span', { class: 'badge badge-green' }, svgIcon('verified', 12), 'Verified Release') : null, l.isFeatured ? el('span', { class: 'badge badge-warn', text: 'Featured' }) : null)
      )
    ),
    el(
      'div',
      { class: 'facts' },
      fact('Rating', rt === null ? '—' : rt.toFixed(1), 'rating', rt === null ? 'No ratings yet' : `${fmtNum(l.ratingCount)} ratings`),
      fact('Downloads', fmtNum(l.downloads), 'downloads', 'Downloads'),
      fact('Size', fmtBytes(l.fileSize), null, 'Size'),
      fact('Format', l.fileFormat || '—', null, 'Format')
    ),
    el(
      'div',
      { class: 'stack' },
      refs.guestWrap,
      dlBtn,
      el('p', { class: 'muted small', text: 'Downloads are counted when you tap Download (browser-side click tracking — hosts like GitHub do not report completed transfers).' }),
      l.sha256
        ? el(
            'div',
            { class: 'stack', style: { gap: '4px' } },
            el('span', { class: 'label', text: 'SHA-256 checksum' }),
            el('div', { class: 'hash' }, el('code', { text: l.sha256 }), btn('', { cls: 'btn-sm btn-icon', icon: 'copy', title: 'Copy checksum', onClick: async () => showToast((await copyText(l.sha256)) ? 'Checksum copied' : 'Copy failed') }))
          )
        : null,
      el('div', { class: 'row gap wrap' }, btn('Share', { cls: 'btn-sm', icon: 'share', onClick: () => shareListing(l) }), btn('Report broken link / issue', { cls: 'btn-sm btn-ghost', icon: 'flag', onClick: () => reportModal(l) }))
    ),
    shots.length
      ? el('div', { class: 'stack' }, el('h3', { text: 'Preview' }), el('div', { class: 'gallery' }, shots.map((s, i) => el('button', { type: 'button', 'aria-label': `Open screenshot ${i + 1}`, onclick: () => lightbox(s) }, safeImg(s, DEFAULT_BANNER, `Screenshot ${i + 1}`)))))
      : null,
    l.whatsNew ? el('div', { class: 'panel' }, el('h3', { text: 'What’s new' }), el('p', { class: 'prewrap', text: l.whatsNew })) : null,
    el('div', { class: 'panel' }, el('h3', { text: 'About this release' }), el('p', { class: 'prewrap', text: l.description || 'No description provided.' })),
    l.requirements ? el('div', { class: 'panel' }, el('h3', { text: 'Requirements' }), el('p', { class: 'prewrap', text: l.requirements })) : null,
    el(
      'div',
      { class: 'panel meta-grid' },
      el('div', {}, el('b', { text: 'Version' }), l.version || '—'),
      el('div', {}, el('b', { text: 'Released' }), fmtDate(l.releaseDate || l.createdAt)),
      el('div', {}, el('b', { text: 'Updated' }), fmtDate(l.updatedAt || l.createdAt)),
      el('div', {}, el('b', { text: 'Source host' }), url ? new URL(url).hostname : '—')
    ),
    el('div', { class: 'stack' }, el('h3', { text: 'Ratings & reviews' }), refs.summary, refs.formWrap, refs.list)
  );
  renderForm(ctx);
  renderComments(ctx);
  return root;
}

function lightbox(src) {
  openModal({ size: 'xl', className: 'lightbox', content: safeImg(src, DEFAULT_BANNER, 'Screenshot') });
}

async function shareListing(l) {
  const link = `${location.origin}${location.pathname}?app=${encodeURIComponent(l.slug || l.id)}`;
  if (navigator.share) {
    try {
      await navigator.share({ title: l.title, text: `${l.title} on GBZ Store`, url: link });
      return;
    } catch (e) {
      if (e.name === 'AbortError') return;
    }
  }
  showToast((await copyText(link)) ? 'Link copied to clipboard' : link, 'success');
}

function startDownload(l, refs) {
  const url = fileOk(l);
  if (!url) return showToast('This file link is not a valid HTTPS URL.', 'error');
  const guestName = refs.guest ? refs.guest.value.trim() : '';
  if (guestName) local.set('gbz_guest_name', guestName);
  // Start the browser download immediately (inside the user gesture), then log in the background.
  const a = el('a', { href: url, target: '_blank', rel: 'noopener noreferrer', download: l.fileName || '' });
  document.body.append(a);
  a.click();
  a.remove();
  logDownload({ listing: l, user: state.user, guestName, settings: state.settings }).then((r) => {
    if (r && r.logged) showToast('Download started — thank you!', 'success');
    else if (r && r.skipped === 'cooldown') showToast('Download started (already counted a moment ago).');
    else if (r && r.skipped) showToast('Download started.');
  });
}

/* ------------------------------------------------------------ comments & ratings */
const commentMs = (c) => tsMillis(c.createdAt) || Date.now();

function renderComments(ctx) {
  const l = state.listings.find((x) => x.id === ctx.id);
  if (!l || !ctx.refs.list) return;
  const list = ctx.comments.slice().sort((a, b) => (b.isPinned ? 1 : 0) - (a.isPinned ? 1 : 0) || commentMs(b) - commentMs(a));
  const rt = ratingOf(l);
  const dist = [5, 4, 3, 2, 1].map((n) => list.filter((c) => c.rating === n).length);
  const rated = dist.reduce((x, y) => x + y, 0) || 1;
  ctx.refs.summary.replaceChildren(
    el(
      'div',
      { class: 'row gap', style: { alignItems: 'flex-start' } },
      el('div', { class: 'center', style: { minWidth: '84px' } }, el('div', { style: { fontSize: '38px', fontWeight: '800', lineHeight: '1' }, text: rt === null ? '—' : rt.toFixed(1) }), starsEl(rt || 0, 'lg'), el('div', { class: 'muted small', text: rt === null ? 'No ratings yet' : `${fmtNum(l.ratingCount)} ratings` })),
      el('div', { class: 'stack', style: { flex: '1', gap: '4px' } }, [5, 4, 3, 2, 1].map((n, i) => el('div', { class: 'dist' }, el('span', { text: String(n) }), el('div', { class: 'bar' }, el('i', { style: { width: (dist[i] / rated) * 100 + '%' } })), el('span', { text: String(dist[i]) }))))
    )
  );
  if (!list.length) {
    ctx.refs.list.replaceChildren(el('div', { class: 'empty' }, el('strong', { text: 'No comments yet' }), 'Be the first to review this release.'));
    return;
  }
  ctx.refs.list.replaceChildren(
    ...list.map((c) =>
      el(
        'div',
        { class: 'comment' },
        avatarEl(c.authorName, c.authorPhoto),
        el(
          'div',
          { class: 'comment-main stack', style: { gap: '4px' } },
          el('div', { class: 'row wrap gap', style: { gap: '4px 8px' } }, el('strong', { text: c.authorName || 'Guest' }), c.isVerifiedUser ? el('span', { class: 'badge badge-blue' }, svgIcon('verified', 12), 'Verified user') : null, c.isPinned ? el('span', { class: 'badge badge-warn' }, svgIcon('pin', 12), 'Pinned') : null, el('span', { class: 'muted small', text: timeAgo(c.createdAt) })),
          c.rating ? starsEl(c.rating) : null,
          c.text ? el('p', { class: 'prewrap', text: c.text }) : null,
          c.developerReply
            ? el('div', { class: 'dev-reply' }, el('div', { class: 'row wrap gap', style: { gap: '4px 8px' } }, el('strong', { text: DEVELOPER_NAME }), el('span', { class: 'badge badge-green', text: 'Developer' }), el('span', { class: 'muted small', text: timeAgo(c.repliedAt) })), el('p', { class: 'prewrap', text: c.developerReply }))
            : null
        )
      )
    )
  );
}

function renderForm(ctx) {
  const l = state.listings.find((x) => x.id === ctx.id);
  if (!l) return;
  const ratedKey = 'gbz_rated_' + l.id;
  const prior = Number(local.get(ratedKey)) || 0;
  let rating = 0;
  const stars = el('div', { class: 'rate-pick', role: 'radiogroup', 'aria-label': 'Your rating' });
  const paint = () => Array.from(stars.children).forEach((b, i) => b.classList.toggle('on', i < rating));
  for (let i = 1; i <= 5; i++) {
    stars.append(
      el('button', {
        type: 'button',
        role: 'radio',
        'aria-label': `${i} star${i > 1 ? 's' : ''}`,
        text: '★',
        onclick: () => {
          rating = rating === i ? 0 : i;
          paint();
        }
      })
    );
  }
  const name = el('input', { type: 'text', maxlength: '40', placeholder: `Display name (default ${guestLabel(getVisitorId())})`, value: local.get('gbz_guest_name') || '' });
  const text = el('textarea', { maxlength: '1000', placeholder: 'Share your experience with this release…', rows: '3' });
  const counter = el('span', { class: 'hint', text: '0 / 1000' });
  text.addEventListener('input', () => (counter.textContent = `${text.value.length} / 1000`));
  const submit = el('button', { class: 'btn btn-primary', type: 'button' }, 'Post review');
  submit.addEventListener('click', async () => {
    const t = text.value.trim();
    if (!t && !rating) return showToast('Add a star rating or a comment first.', 'error');
    if (t && t.length < 2) return showToast('Comment is too short.', 'error');
    if (Date.now() - Number(session.get('gbz_cmt_last') || 0) < 30000) return showToast('Please wait a few seconds before posting again.', 'error');
    submit.disabled = true;
    try {
      await postComment(l, { rating: rating || null, text: t, guestName: name.value.trim() });
      session.set('gbz_cmt_last', String(Date.now()));
      if (rating) local.set(ratedKey, String(rating));
      if (name.value.trim()) local.set('gbz_guest_name', name.value.trim());
      showToast('Thanks! Your review is live.', 'success');
      renderForm(ctx);
    } catch (e) {
      showErrorBanner({ key: 'comment', ...formatError(e, 'postComment') });
      submit.disabled = false;
    }
  });
  ctx.refs.formWrap.replaceChildren(
    el(
      'div',
      { class: 'panel stack' },
      el('strong', { text: state.user ? `Posting as ${state.user.displayName || 'Google user'} (Verified)` : 'Write a review' }),
      prior ? el('div', { class: 'muted small', text: `You already rated this ${prior}★ on this device — further comments will not change the rating.` }) : el('div', {}, stars),
      state.user ? null : el('div', { class: 'field' }, name, el('span', { class: 'hint', text: 'Guests post under a display name. Sign in with Google for a Verified badge.' })),
      text,
      el('div', { class: 'row between gap wrap' }, counter, state.user ? submit : el('div', { class: 'row gap' }, btn('Sign in', { cls: 'btn-sm btn-ghost', icon: 'user', onClick: doSignIn }), submit))
    )
  );
  if (prior) rating = 0;
}

async function postComment(l, { rating, text, guestName }) {
  const u = state.user;
  const authorName = truncate(u ? u.displayName || 'Google user' : guestName || guestLabel(getVisitorId()), 40);
  const doc0 = {
    listingId: l.id,
    listingTitle: truncate(l.title, 160),
    authorName,
    authorPhoto: u && u.photoURL && u.photoURL.length <= 600 ? u.photoURL : undefined,
    authorUid: u ? u.uid : undefined,
    isVerifiedUser: !!u,
    rating: rating && !(Number(local.get('gbz_rated_' + l.id)) > 0) ? rating : null,
    text,
    isPinned: false,
    isHidden: false,
    developerReply: null,
    createdAt: serverTimestamp(),
    visitorId: getVisitorId()
  };
  const batch = writeBatch(db);
  batch.set(doc(collection(db, 'listings', l.id, 'comments')), doc0);
  const bump = { commentCount: increment(1) };
  if (doc0.rating) {
    bump.ratingCount = increment(1);
    bump.ratingSum = increment(doc0.rating);
  }
  batch.update(doc(db, 'listings', l.id), bump);
  await batch.commit();
}

/* ------------------------------------------------------------ reports */
function reportModal(l) {
  const reason = el('select', {}, ['Broken download link', 'File will not install / open', 'Wrong or misleading information', 'Suspected malware', 'Other'].map((r) => el('option', { value: r, text: r })));
  const msg = el('textarea', { maxlength: '1000', rows: '4', placeholder: 'Describe the problem (min 5 characters)…' });
  const send = el('button', { class: 'btn btn-primary', type: 'button' }, 'Send report');
  const m = openModal({
    title: `Report: ${truncate(l.title, 40)}`,
    size: 'sm',
    content: el('div', { class: 'stack' }, el('div', { class: 'field' }, el('label', { text: 'Reason' }), reason), el('div', { class: 'field' }, el('label', { text: 'Details' }), msg), el('p', { class: 'muted small', text: 'Only the store owner can read reports.' }), send)
  });
  send.addEventListener('click', async () => {
    const t = msg.value.trim();
    if (t.length < 5) return showToast('Please describe the issue (at least 5 characters).', 'error');
    const key = 'gbz_report_' + l.id;
    if (Date.now() - Number(session.get(key) || 0) < 60000) return showToast('You already reported this a moment ago.', 'error');
    send.disabled = true;
    try {
      const u = state.user;
      const batch = writeBatch(db);
      batch.set(doc(collection(db, 'reports')), {
        listingId: l.id,
        listingTitle: truncate(l.title, 160),
        reason: reason.value,
        message: t,
        reporterName: truncate(u ? u.displayName || u.email || 'Signed-in user' : local.get('gbz_guest_name') || guestLabel(getVisitorId()), 100),
        reporterUid: u ? u.uid : undefined,
        visitorId: getVisitorId(),
        status: 'open',
        createdAt: serverTimestamp()
      });
      await batch.commit();
      session.set(key, String(Date.now()));
      showToast('Report sent. Thank you!', 'success');
      m.close();
    } catch (e) {
      send.disabled = false;
      showErrorBanner({ key: 'report', ...formatError(e, 'report') });
    }
  });
}

/* ------------------------------------------------------------ legal */
function legalModal(kind) {
  const p = (t) => el('p', { text: t });
  const privacy = [
    p('GBZ Store is operated by Ghassan Bin Zia. This page explains, transparently, what is recorded when you use the store.'),
    el('h3', { text: 'Visits' }),
    p('Once per browser session we record: time, a random anonymous visitor code (shown to the owner as Guest-XXXX), whether you have visited before, device type, operating system, browser, screen size, the page you opened, and the referring website. If you signed in with Google, your name, email and profile photo are attached to the record.'),
    p('If the owner enabled approximate location, your IP address is sent to a free third-party geo service (ipwho.is) to look up country/city. The IP address itself is not stored by GBZ Store.'),
    el('h3', { text: 'Downloads' }),
    p('When you tap Download we record the app, version, format, size, time, your device details and your name (Google name, a guest name you typed, or Guest-XXXX). We can only see that a download was started — not whether it finished.'),
    el('h3', { text: 'Reviews and reports' }),
    p('Reviews are public and show your display name, photo (Google users only), rating and text. Your email is never displayed publicly. Reports are visible only to the owner.'),
    el('h3', { text: 'Storage on your device' }),
    p('We keep a random visitor ID in localStorage and a session ID in sessionStorage, plus a few preferences (guest name, cooldown timers). We use no advertising trackers.'),
    el('h3', { text: 'Who can see the data' }),
    p('Only the store owner (signed in to GBZ Admin) can read visitor, download and report logs. Public totals shown on the store are simple counters. To request deletion of your data, contact the owner.')
  ];
  const dmca = [
    p('GBZ Store respects intellectual property rights. If you believe a release infringes your copyright, send a notice to the store owner containing:'),
    el('ul', {}, ['Your name and contact details.', 'A description of the copyrighted work.', 'The GBZ Store link (?app=…) of the infringing release.', 'A statement that you act in good faith and that the information is accurate.', 'Your physical or electronic signature.'].map((t) => el('li', { text: t }))),
    p('Use the “Report broken link / issue” button on the release page and choose “Other”, or write to the owner. Valid notices result in prompt removal of the listing.')
  ];
  openModal({ title: kind === 'privacy' ? 'Privacy Policy' : 'DMCA / Copyright Notice', size: 'md', content: el('div', { class: 'stack' }, kind === 'privacy' ? privacy : dmca) });
}

boot();
