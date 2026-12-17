/* GBZ Admin — Owner Console (Ghassan Bin Zia only).
 * Auth guard (UI + Firestore rules), Dashboard, Listings, Analytics & Logs, Community moderation
 * (with index-error fallback), Reports, Settings & SEO + multi-backend Upload Manager. */
import { auth, db, isFirebaseConfigured, renderSetupChecklist, OWNER_EMAIL, DEVELOPER_NAME, GITHUB_OWNER } from './firebase-config.js';
import { collection, collectionGroup, doc, query, orderBy, limit, updateDoc, deleteDoc, setDoc, getDocs, serverTimestamp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
import {
  GoogleAuthProvider, signInWithPopup, signInWithEmailAndPassword, createUserWithEmailAndPassword, sendPasswordResetEmail, sendEmailVerification, onAuthStateChanged, signOut
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import {
  $, el, btn, svgIcon, avatarEl, starsEl, safeImgSrc, safeUrl, fmtNum, fmtDateTime, timeAgo, tsMillis, startOfToday, toCSV, downloadText, debounce, showToast,
  showErrorBanner, formatError, confirmDialog, openModal, createConnectionMonitor, listen, guestLabel, isAdminDeviceExcluded, setAdminDeviceExcluded, CATEGORIES
} from './utils.js';
import { FILE_BACKENDS, IMAGE_BACKENDS, setGithubToken, clearGithubToken, tokenStorageKind, testGithub, parseRepo } from './uploaders.js';
import { makeListingsTab, createImagePicker } from './admin-listings.js';

const S = { listings: [], stats: {}, visits: [], downloads: [], comments: [], commentsFallback: false, reports: [], site: {}, admin: {} };
const gateEl = $('#gate');
const consoleEl = $('#console');
let monitor = null;
let unsubs = [];
let tabs = null;
let current = 'dashboard';
let gateNote = null;

/* ------------------------------------------------------------ auth gate */
const AUTH_MSG = {
  'auth/invalid-credential': 'Wrong email or password.',
  'auth/wrong-password': 'Wrong password.',
  'auth/user-not-found': 'No account with this email. Use “Create owner account” the first time.',
  'auth/too-many-requests': 'Too many attempts. Wait a few minutes or reset your password.',
  'auth/unauthorized-domain': 'This domain is not authorised. Add ghassan-gbz.github.io in Firebase → Authentication → Settings → Authorized domains.',
  'auth/operation-not-allowed': 'This sign-in method is disabled. Enable it in Firebase → Authentication → Sign-in method.',
  'auth/email-already-in-use': 'This email already has an account — sign in instead.',
  'auth/weak-password': 'Password must be at least 6 characters.'
};

function showGate(note, type) {
  stopConsole();
  consoleEl.classList.add('hidden');
  gateEl.classList.remove('hidden');
  $('#userbox').replaceChildren();
  if (!note && gateNote) {
    note = gateNote.text;
    type = gateNote.type;
  }
  gateNote = null;
  const email = el('input', { type: 'email', placeholder: OWNER_EMAIL, autocomplete: 'username', inputmode: 'email' });
  const pass = el('input', { type: 'password', placeholder: 'Password', autocomplete: 'current-password' });
  const msg = el('div', { class: type === 'error' ? 'warning-box' : 'info-box', style: note ? {} : { display: 'none' }, text: note || '' });
  const say = (t, ty) => {
    msg.style.display = '';
    msg.className = ty === 'error' ? 'warning-box' : 'info-box';
    msg.textContent = t;
  };
  const ownerEmail = () => {
    const v = email.value.trim().toLowerCase();
    if (v !== OWNER_EMAIL) {
      say('Only the owner email can use this console.', 'error');
      return '';
    }
    return v;
  };
  const wrap = (fn) => async () => {
    try {
      await fn();
    } catch (e) {
      say(AUTH_MSG[e.code] || e.message || 'Sign-in failed.', 'error');
    }
  };
  gateEl.replaceChildren(
    el(
      'div',
      { class: 'card stack' },
      el('div', { class: 'center stack' }, el('img', { src: 'assets/default-icon.svg', alt: '', width: '56', height: '56', style: { margin: '0 auto', borderRadius: '14px' } }), el('h1', { style: { fontSize: '22px' }, text: 'GBZ Admin' }), el('p', { class: 'muted', text: 'Owner Console — Ghassan Bin Zia only' })),
      msg,
      btn('Sign in with Google', { cls: 'btn-primary btn-block', icon: 'user', onClick: wrap(async () => {
        const p = new GoogleAuthProvider();
        p.setCustomParameters({ login_hint: OWNER_EMAIL });
        await signInWithPopup(auth, p);
      }) }),
      el('div', { class: 'center muted small', text: 'or use email & password' }),
      el('div', { class: 'field' }, el('label', { text: 'Email' }), email),
      el('div', { class: 'field' }, el('label', { text: 'Password' }), pass),
      btn('Sign in', { cls: 'btn-block', onClick: wrap(async () => {
        const v = ownerEmail();
        if (v) await signInWithEmailAndPassword(auth, v, pass.value);
      }) }),
      el('div', { class: 'row between wrap gap' },
        btn('Forgot password?', { cls: 'btn-sm btn-ghost', onClick: wrap(async () => {
          const v = ownerEmail();
          if (!v) return;
          await sendPasswordResetEmail(auth, v);
          say('Password reset email sent to ' + v + '. Check your inbox (and spam).', 'info');
        }) }),
        btn('Create owner account', { cls: 'btn-sm btn-ghost', onClick: wrap(async () => {
          const v = ownerEmail();
          if (!v) return;
          const cred = await createUserWithEmailAndPassword(auth, v, pass.value);
          await sendEmailVerification(cred.user);
        }) })
      ),
      el('a', { class: 'center small', href: 'index.html', text: '← Back to GBZ Store' })
    )
  );
}

function showVerifyGate(user) {
  stopConsole();
  consoleEl.classList.add('hidden');
  gateEl.classList.remove('hidden');
  gateEl.replaceChildren(
    el('div', { class: 'card stack' },
      el('h2', { text: 'Verify your email' }),
      el('p', { text: `${user.email} must be a verified email before the console unlocks (Firestore rules require email_verified = true).` }),
      btn('Send verification email', { cls: 'btn-primary', onClick: async () => {
        try {
          await sendEmailVerification(user);
          showToast('Verification email sent', 'success');
        } catch (e) {
          showToast(AUTH_MSG[e.code] || e.message, 'error');
        }
      } }),
      btn('I verified — continue', { onClick: async () => {
        await user.reload();
        await user.getIdToken(true);
        handleUser(auth.currentUser);
      } }),
      btn('Sign out', { cls: 'btn-ghost', onClick: () => signOut(auth) })
    )
  );
}

function handleUser(user) {
  if (!user) return showGate();
  const email = (user.email || '').toLowerCase();
  if (email !== OWNER_EMAIL) {
    gateNote = { text: `${user.email || 'This account'} is not authorised. Only ${OWNER_EMAIL} can use GBZ Admin.`, type: 'error' };
    signOut(auth);
    return;
  }
  if (!user.emailVerified) return showVerifyGate(user);
  startConsole(user);
}

/* ------------------------------------------------------------ console shell */
const TAB_DEFS = [
  ['dashboard', 'Dashboard'],
  ['listings', 'Listings'],
  ['analytics', 'Analytics & Logs'],
  ['community', 'Community'],
  ['reports', 'Reports'],
  ['settings', 'Settings & SEO']
];

function stopConsole() {
  unsubs.forEach((u) => u());
  unsubs = [];
  tabs = null;
}

function startConsole(user) {
  gateEl.classList.add('hidden');
  consoleEl.classList.remove('hidden');
  $('#userbox').replaceChildren(el('span', { class: 'muted small hide-xs', text: user.email }), btn('Sign out', { cls: 'btn-sm btn-ghost', onClick: () => signOut(auth) }));
  monitor = createConnectionMonitor($('#conn'));

  const api = {};
  tabs = { dashboard: makeDashboard(), listings: makeListingsTab(S, api), analytics: makeAnalytics(), community: makeCommunity(), reports: makeReports(), settings: makeSettings() };
  const nav = $('#tabs');
  const panels = $('#panels');
  nav.replaceChildren(...TAB_DEFS.map(([id, label]) => el('button', { class: 'tab', role: 'tab', id: 'tab-' + id, type: 'button', 'aria-selected': 'false', onclick: () => select(id) }, el('span', { text: label }), el('span', { class: 'badge badge-red hidden', id: 'badge-' + id }))));
  panels.replaceChildren(...TAB_DEFS.map(([id]) => el('section', { class: 'hidden', role: 'tabpanel', id: 'panel-' + id }, tabs[id].root)));

  function select(id) {
    current = id;
    TAB_DEFS.forEach(([t]) => {
      $('#tab-' + t).setAttribute('aria-selected', String(t === id));
      $('#panel-' + t).classList.toggle('hidden', t !== id);
    });
    if (location.hash !== '#' + id) history.replaceState(null, '', '#' + id);
    tabs[id].update();
  }
  const refresh = debounce(() => {
    if (!tabs) return;
    tabs[current].update();
    badge('reports', S.reports.filter((r) => r.status !== 'resolved').length);
    badge('community', S.comments.filter(unanswered).length);
  }, 60);
  api.refresh = refresh;
  const badge = (id, n) => {
    const b = $('#badge-' + id);
    if (!b) return;
    b.textContent = String(n);
    b.classList.toggle('hidden', !n);
  };

  const sub = (key, q, apply, opts) => unsubs.push(listen(monitor, key, q, (snap, fb) => (apply(snap, fb), refresh()), opts));
  sub('listings', collection(db, 'listings'), (s) => (S.listings = s.docs.map((d) => ({ id: d.id, ...d.data() }))));
  sub('stats', doc(db, 'stats', 'store'), (s) => (S.stats = s.exists() ? s.data() : {}));
  sub('settings/site', doc(db, 'settings', 'site'), (s) => (S.site = s.exists() ? s.data() : {}));
  sub('settings/admin', doc(db, 'settings', 'admin'), (s) => (S.admin = s.exists() ? s.data() : {}));
  sub('visits', query(collection(db, 'visits'), orderBy('timestamp', 'desc'), limit(1000)), (s) => (S.visits = s.docs.map((d) => ({ id: d.id, ...d.data() }))));
  sub('downloadLogs', query(collection(db, 'downloadLogs'), orderBy('timestamp', 'desc'), limit(1000)), (s) => (S.downloads = s.docs.map((d) => ({ id: d.id, ...d.data() }))));
  sub('reports', query(collection(db, 'reports'), orderBy('createdAt', 'desc'), limit(500)), (s) => (S.reports = s.docs.map((d) => ({ id: d.id, ...d.data() }))));
  // Community Moderation: ordered collection-group query, with automatic unordered fallback + client-side sort.
  sub(
    'comments',
    query(collectionGroup(db, 'comments'), orderBy('createdAt', 'desc')),
    (s, fb) => {
      S.commentsFallback = !!fb;
      S.comments = s.docs.map((d) => ({ id: d.id, ref: d.ref, listingId: d.ref.parent.parent ? d.ref.parent.parent.id : d.data().listingId, ...d.data() })).sort((a, b) => (tsMillis(b.createdAt) || Date.now()) - (tsMillis(a.createdAt) || Date.now()));
    },
    { fallbackQuery: collectionGroup(db, 'comments') }
  );

  const first = TAB_DEFS.some(([t]) => '#' + t === location.hash) ? location.hash.slice(1) : 'dashboard';
  select(first);
}

/* ------------------------------------------------------------ shared UI helpers */
const card = (title, ...kids) => el('div', { class: 'card' }, title ? el('h3', { text: title }) : null, ...kids);
const kpi = (label, value, sub, cls = '') => el('div', { class: 'kpi ' + cls }, el('div', { class: 'kpi-label', text: label }), el('div', { class: 'kpi-value', text: String(value) }), sub ? el('div', { class: 'kpi-sub', text: sub }) : null);
const who = (v) => (v.displayName ? `${v.displayName}${v.email ? ' · ' + v.email : ''}` : guestLabel(v.visitorId));
const emptyBox = (title, text) => el('div', { class: 'empty' }, el('strong', { text: title }), text || '');
const unanswered = (c) => !c.isHidden && !c.developerReply;
const publicLink = (l, text) => el('a', { href: `index.html?app=${encodeURIComponent(l.slug || l.id)}`, target: '_blank', rel: 'noopener', text });
const listingOf = (id) => S.listings.find((l) => l.id === id);

function dataTable(cols, rows, max = 300) {
  const shown = rows.slice(0, max);
  return el('div', { class: 'stack' }, el('div', { class: 'table-wrap' }, el('table', {}, el('thead', {}, el('tr', {}, cols.map((c) => el('th', { class: c.nowrap ? 'nowrap' : '', text: c.label })))), el('tbody', {}, shown.map((r) => el('tr', {}, cols.map((c) => el('td', { class: c.nowrap ? 'nowrap' : '' }, c.render(r)))))))), rows.length > max ? el('div', { class: 'muted small', text: `Showing the latest ${max} of ${fmtNum(rows.length)} rows. Export CSV for all loaded rows.` }) : null);
}

const bars = (items, valueKey = 'downloads') => {
  const max = Math.max(1, ...items.map((i) => Number(i[valueKey]) || 0));
  return el('div', {}, items.map((l) => el('div', { class: 'hbar' }, el('span', { text: l.title }), el('b', { class: 'center', text: fmtNum(l[valueKey]) }), el('div', { class: 'bar' }, el('i', { style: { width: ((Number(l[valueKey]) || 0) / max) * 100 + '%' } })))));
};

/* ------------------------------------------------------------ dashboard */
function makeDashboard() {
  const kpis = el('div', { class: 'kpis kpis-8' });
  const top = el('div');
  const feed = el('div');
  const root = el('div', { class: 'stack-lg' }, el('div', { class: 'info-box', text: 'Every number here is read live from Firestore. A brand-new database shows zeros — nothing is seeded or simulated.' }), kpis, el('div', { class: 'form-grid' }, card('Top downloaded apps', top), card('Recent activity', feed)));
  function update() {
    const pub = S.listings.filter((l) => l.status === 'published' && l.isPublished).length;
    kpis.replaceChildren(
      kpi('Total visitors', fmtNum(S.stats.totalVisits), 'sessions'),
      kpi('Unique visitors', fmtNum(S.stats.uniqueVisitors), 'distinct devices'),
      kpi('Total downloads', fmtNum(S.stats.totalDownloads), 'initiated clicks', 'accent'),
      kpi('Published listings', pub, 'visible on store', 'accent'),
      kpi('Draft listings', S.listings.length - pub),
      kpi('Total comments', S.comments.length),
      kpi('Unanswered comments', S.comments.filter(unanswered).length),
      kpi('Open reports', S.reports.filter((r) => r.status !== 'resolved').length)
    );
    const ranked = S.listings.filter((l) => Number(l.downloads) > 0).sort((a, b) => b.downloads - a.downloads).slice(0, 6);
    top.replaceChildren(ranked.length ? bars(ranked) : emptyBox('No downloads yet'));
    const items = [];
    S.visits.slice(0, 5).forEach((v) => items.push({ t: tsMillis(v.timestamp), icon: 'user', text: `${who(v)} visited ${v.page || 'Store Home'}` }));
    S.downloads.slice(0, 5).forEach((d) => items.push({ t: tsMillis(d.timestamp), icon: 'download', text: `${d.downloaderName} downloaded ${d.listingTitle || 'a file'} ${d.version ? 'v' + d.version : ''}` }));
    S.comments.slice(0, 5).forEach((c) => items.push({ t: tsMillis(c.createdAt), icon: 'reply', text: `${c.authorName} commented on ${c.listingTitle || 'a listing'}` }));
    S.reports.slice(0, 5).forEach((r) => items.push({ t: tsMillis(r.createdAt), icon: 'flag', text: `${r.reporterName} reported ${r.listingTitle || 'a listing'}` }));
    items.sort((a, b) => b.t - a.t);
    feed.replaceChildren(items.length ? el('div', {}, items.slice(0, 12).map((i) => el('div', { class: 'list-item' }, svgIcon(i.icon, 18), el('div', { style: { flex: '1', minWidth: '0' } }, el('div', { text: i.text }), el('div', { class: 'muted small', text: timeAgo(i.t) }))))) : emptyBox('No activity yet', 'The first real visit, download, comment or report will appear here.'));
  }
  return { root, update };
}

/* ------------------------------------------------------------ analytics & logs */
function makeAnalytics() {
  const modes = { visitors: makeVisitors(), downloaders: makeDownloaders() };
  let mode = 'visitors';
  const subtabs = el('div', { class: 'subtabs' });
  const body = el('div', {});
  const draw = () => {
    subtabs.replaceChildren(...[['visitors', 'Visitors'], ['downloaders', 'Downloaders']].map(([id, label]) => el('button', { class: 'tab', type: 'button', 'aria-selected': String(mode === id), onclick: () => ((mode = id), draw(), modes[id].update()) }, label)));
    body.replaceChildren(modes[mode].root);
  };
  draw();
  return { root: el('div', { class: 'stack-lg' }, subtabs, body), update: () => modes[mode].update() };
}

function makeVisitors() {
  const f = { q: '', kind: 'all' };
  const kp = el('div', { class: 'kpis kpis-8' });
  const table = el('div');
  const q = el('input', { type: 'search', placeholder: 'Search name, email, Guest ID, device, page, country…', style: { flex: '1 1 220px' } });
  const kind = el('select', { style: { width: 'auto' } }, [['all', 'All visits'], ['new', 'New visitors'], ['returning', 'Returning'], ['signed', 'Signed-in only']].map(([v, t]) => el('option', { value: v, text: t })));
  q.addEventListener('input', debounce(() => ((f.q = q.value.trim().toLowerCase()), update()), 150));
  kind.addEventListener('change', () => ((f.kind = kind.value), update()));
  const rowsNow = () =>
    S.visits.filter((v) => {
      if (f.kind === 'new' && v.isReturning) return false;
      if (f.kind === 'returning' && !v.isReturning) return false;
      if (f.kind === 'signed' && !v.uid) return false;
      return !f.q || [who(v), v.visitorId, v.deviceType, v.os, v.browser, v.page, v.country, v.city, v.referrer].join(' ').toLowerCase().includes(f.q);
    });
  const exportBtn = btn('Export CSV', { cls: 'btn-sm', icon: 'download', onClick: () => {
    const rows = rowsNow();
    if (!rows.length) return showToast('No visits to export yet.', 'error');
    downloadText(`gbz-visitors-${new Date().toISOString().slice(0, 10)}.csv`, toCSV(rows, [
      { label: 'Time', get: (r) => new Date(tsMillis(r.timestamp)).toISOString() }, { label: 'Who', get: who }, { label: 'Email', key: 'email' }, { label: 'UID', key: 'uid' }, { label: 'Visitor ID', key: 'visitorId' },
      { label: 'Returning', get: (r) => (r.isReturning ? 'yes' : 'no') }, { label: 'Device', key: 'deviceType' }, { label: 'OS', key: 'os' }, { label: 'Browser', key: 'browser' }, { label: 'Screen', key: 'screenSize' },
      { label: 'Page', key: 'page' }, { label: 'Country', key: 'country' }, { label: 'City', key: 'city' }, { label: 'Referrer', key: 'referrer' }
    ]));
  } });
  const root = el('div', { class: 'stack' }, kp, el('div', { class: 'info-box', text: 'One visit = one browser session. Refreshing does not add visits. Country appears only if “approximate location” is enabled in Settings; otherwise it stays blank — never guessed.' }), el('div', { class: 'row wrap gap' }, q, kind, exportBtn), table);
  function update() {
    const today = startOfToday();
    const returning = new Set(S.visits.filter((v) => v.isReturning).map((v) => v.visitorId));
    const signed = new Set(S.visits.filter((v) => v.uid).map((v) => v.uid));
    kp.replaceChildren(
      kpi('Total visits', fmtNum(S.stats.totalVisits), 'counter'),
      kpi('Unique visitors', fmtNum(S.stats.uniqueVisitors), 'counter'),
      kpi('Returning visitors', fmtNum(returning.size), `in latest ${fmtNum(S.visits.length)} logs`),
      kpi("Today's visits", fmtNum(S.visits.filter((v) => tsMillis(v.timestamp) >= today).length)),
      kpi('Signed-in visitors', fmtNum(signed.size), 'Google accounts')
    );
    const rows = rowsNow();
    table.replaceChildren(
      S.visits.length === 0
        ? emptyBox('No visits yet', 'The first real visit to the public store will appear here.')
        : rows.length === 0
          ? emptyBox('No visits match your filters')
          : dataTable(
              [
                { label: 'When', nowrap: true, render: (r) => fmtDateTime(r.timestamp) },
                { label: 'Who', render: (r) => el('div', {}, el('strong', { text: who(r) }), r.uid ? el('span', { class: 'badge badge-blue', style: { marginLeft: '6px' }, text: 'Google' }) : null) },
                { label: 'Type', render: (r) => el('span', { class: 'badge ' + (r.isReturning ? 'badge-warn' : 'badge-green'), text: r.isReturning ? 'Returning' : 'New' }) },
                { label: 'Device', render: (r) => `${r.deviceType || '—'} · ${r.os || '—'} · ${r.browser || '—'}` },
                { label: 'Page', render: (r) => r.page || '—' },
                { label: 'Country', render: (r) => [r.country, r.city].filter(Boolean).join(', ') || '—' },
                { label: 'Referrer', render: (r) => r.referrer || 'Direct' }
              ],
              rows
            )
    );
  }
  return { root, update };
}

function makeDownloaders() {
  const f = { q: '', listing: 'all', range: 'all' };
  const topHost = el('div');
  const table = el('div');
  const sum = el('div', { class: 'muted small' });
  const q = el('input', { type: 'search', placeholder: 'Search name, email, Guest ID, device…', style: { flex: '1 1 200px' } });
  const listingSel = el('select', { style: { width: 'auto', maxWidth: '100%' } });
  const range = el('select', { style: { width: 'auto' } }, [['all', 'All time'], ['today', 'Today'], ['7', 'Last 7 days'], ['30', 'Last 30 days']].map(([v, t]) => el('option', { value: v, text: t })));
  q.addEventListener('input', debounce(() => ((f.q = q.value.trim().toLowerCase()), update()), 150));
  listingSel.addEventListener('change', () => ((f.listing = listingSel.value), update()));
  range.addEventListener('change', () => ((f.range = range.value), update()));
  const rowsNow = () => {
    const since = f.range === 'all' ? 0 : f.range === 'today' ? startOfToday() : Date.now() - Number(f.range) * 86400000;
    return S.downloads.filter((d) => (f.listing === 'all' || d.listingId === f.listing) && tsMillis(d.timestamp) >= since && (!f.q || [d.downloaderName, d.downloaderEmail, d.visitorId, d.deviceType, d.os, d.browser, d.listingTitle, d.country].join(' ').toLowerCase().includes(f.q)));
  };
  const exportBtn = btn('Export CSV', { cls: 'btn-sm', icon: 'download', onClick: () => {
    const rows = rowsNow();
    if (!rows.length) return showToast('No downloads to export yet.', 'error');
    downloadText(`gbz-downloads-${new Date().toISOString().slice(0, 10)}.csv`, toCSV(rows, [
      { label: 'Time', get: (r) => new Date(tsMillis(r.timestamp)).toISOString() }, { label: 'Downloader', key: 'downloaderName' }, { label: 'Email', key: 'downloaderEmail' }, { label: 'UID', key: 'downloaderUid' },
      { label: 'Visitor ID', key: 'visitorId' }, { label: 'App', key: 'listingTitle' }, { label: 'Version', key: 'version' }, { label: 'Format', key: 'fileFormat' }, { label: 'Size (bytes)', key: 'fileSize' },
      { label: 'Device', key: 'deviceType' }, { label: 'OS', key: 'os' }, { label: 'Browser', key: 'browser' }, { label: 'Country', key: 'country' }, { label: 'City', key: 'city' }, { label: 'Referrer', key: 'referrer' }, { label: 'Source host', key: 'sourceUrl' }
    ]));
  } });
  const root = el('div', { class: 'stack' },
    el('div', { class: 'info-box', title: 'Hosts such as GitHub Releases do not send completion callbacks to static pages.', text: 'Honesty note: these are real initiated download clicks recorded in the browser. Third-party hosts (GitHub Releases, CDNs) do not report whether the transfer finished.' }),
    card('Top downloaded apps', topHost),
    el('div', { class: 'row wrap gap' }, q, listingSel, range, exportBtn), sum, table);
  function update() {
    const keep = listingSel.value || 'all';
    listingSel.replaceChildren(el('option', { value: 'all', text: 'All apps' }), ...S.listings.map((l) => el('option', { value: l.id, text: l.title })));
    listingSel.value = S.listings.some((l) => l.id === keep) ? keep : 'all';
    f.listing = listingSel.value;
    const ranked = S.listings.filter((l) => Number(l.downloads) > 0).sort((a, b) => b.downloads - a.downloads).slice(0, 8);
    topHost.replaceChildren(ranked.length ? bars(ranked) : emptyBox('No downloads yet'));
    const rows = rowsNow();
    sum.textContent = `${fmtNum(rows.length)} download${rows.length === 1 ? '' : 's'} in this view · ${fmtNum(S.stats.totalDownloads)} total counter`;
    table.replaceChildren(
      S.downloads.length === 0
        ? emptyBox('No downloads yet', 'Real download clicks from the public store will be logged here.')
        : rows.length === 0
          ? emptyBox('No downloads match your filters')
          : dataTable(
              [
                { label: 'When', nowrap: true, render: (r) => fmtDateTime(r.timestamp) },
                { label: 'Who', render: (r) => el('div', {}, el('strong', { text: r.downloaderName }), r.downloaderEmail ? el('div', { class: 'muted small', text: r.downloaderEmail }) : null, el('span', { class: 'badge ' + (r.downloaderUid ? 'badge-blue' : ''), text: r.downloaderUid ? 'Google' : r.isGuestName ? 'Guest name' : 'Anonymous' })) },
                { label: 'App', render: (r) => `${r.listingTitle || r.listingId}${r.version ? ' v' + r.version : ''}` },
                { label: 'File', render: (r) => `${r.fileFormat || '—'}${r.fileSize ? ' · ' + (r.fileSize / 1048576).toFixed(1) + ' MB' : ''}` },
                { label: 'Device', render: (r) => `${r.deviceType || '—'} · ${r.os || '—'} · ${r.browser || '—'}` },
                { label: 'Country', render: (r) => [r.country, r.city].filter(Boolean).join(', ') || '—' },
                { label: 'Source', render: (r) => r.sourceUrl || '—' }
              ],
              rows
            )
    );
  }
  return { root, update };
}

/* ------------------------------------------------------------ community */
async function recalcListing(listingId) {
  const snap = await getDocs(collection(db, 'listings', listingId, 'comments'));
  let count = 0;
  let sum = 0;
  let rated = 0;
  snap.docs.forEach((d) => {
    const c = d.data();
    if (c.isHidden) return;
    count++;
    if (Number(c.rating) >= 1) {
      rated++;
      sum += Number(c.rating);
    }
  });
  await updateDoc(doc(db, 'listings', listingId), { commentCount: count, ratingCount: rated, ratingSum: sum, ratingAverage: rated ? Math.round((sum / rated) * 100) / 100 : 0 });
}

function makeCommunity() {
  let filter = 'all';
  const notice = el('div');
  const list = el('div', { class: 'stack' });
  const filters = el('div', { class: 'subtabs' });
  const FILTERS = [['all', 'All'], ['unanswered', 'Unanswered'], ['pinned', 'Pinned'], ['replies', 'Developer Replies']];
  const drawFilters = () => filters.replaceChildren(...FILTERS.map(([id, t]) => el('button', { class: 'tab', type: 'button', 'aria-selected': String(filter === id), onclick: () => ((filter = id), drawFilters(), update()) }, t)));
  drawFilters();
  const act = async (fn, okMsg, listingId) => {
    try {
      await fn();
      if (listingId) await recalcListing(listingId);
      if (okMsg) showToast(okMsg, 'success');
    } catch (e) {
      showErrorBanner({ key: 'community-write', ...formatError(e, 'moderation') });
    }
  };
  const cref = (c) => doc(db, 'listings', c.listingId, 'comments', c.id);
  function replyModal(c) {
    const ta = el('textarea', { rows: '5', maxlength: '1500', placeholder: 'Write your official reply…', value: c.developerReply || '' });
    const m = openModal({
      title: c.developerReply ? 'Edit reply' : 'Reply as ' + DEVELOPER_NAME,
      content: el('div', { class: 'stack' }, el('div', { class: 'panel' }, el('strong', { text: c.authorName }), el('p', { class: 'prewrap', text: c.text || '(rating only)' })), ta,
        el('div', { class: 'row end gap wrap' },
          c.developerReply ? btn('Remove reply', { cls: 'btn-danger btn-sm', onClick: async () => { await act(() => updateDoc(cref(c), { developerReply: null, repliedAt: null }), 'Reply removed'); m.close(); } }) : null,
          btn('Save reply', { cls: 'btn-primary', onClick: async () => {
            const t = ta.value.trim();
            if (!t) return showToast('Write a reply first.', 'error');
            await act(() => updateDoc(cref(c), { developerReply: t, repliedAt: serverTimestamp() }), 'Reply published');
            m.close();
          } })))
    });
  }
  function card1(c) {
    const l = listingOf(c.listingId);
    return el('div', { class: 'card stack', style: c.isHidden ? { opacity: '0.7' } : {} },
      el('div', { class: 'row gap', style: { alignItems: 'flex-start' } }, avatarEl(c.authorName, c.authorPhoto),
        el('div', { class: 'stack', style: { flex: '1', gap: '4px' } },
          el('div', { class: 'row wrap gap', style: { gap: '4px 8px' } }, el('strong', { text: c.authorName }), c.isVerifiedUser ? el('span', { class: 'badge badge-blue', text: 'Verified' }) : el('span', { class: 'badge', text: 'Guest' }), c.isPinned ? el('span', { class: 'badge badge-warn', text: 'Pinned' }) : null, c.isHidden ? el('span', { class: 'badge badge-red', text: 'Hidden' }) : null, c.developerReply ? el('span', { class: 'badge badge-green', text: 'Replied' }) : null),
          el('div', { class: 'muted small' }, 'on ', l ? publicLink(l, l.title) : c.listingTitle || c.listingId, ` · ${fmtDateTime(c.createdAt)}`, c.authorUid ? ` · uid ${c.authorUid.slice(0, 6)}…` : ` · ${c.visitorId ? guestLabel(c.visitorId) : 'guest'}`),
          c.rating ? starsEl(c.rating) : null,
          c.text ? el('p', { class: 'prewrap', text: c.text }) : null,
          c.developerReply ? el('div', { class: 'dev-reply' }, el('strong', { text: DEVELOPER_NAME }), el('p', { class: 'prewrap', text: c.developerReply })) : null)),
      el('div', { class: 'row wrap gap' },
        btn(c.developerReply ? 'Edit reply' : 'Reply', { cls: 'btn-sm', icon: 'reply', onClick: () => replyModal(c) }),
        btn(c.isPinned ? 'Unpin' : 'Pin', { cls: 'btn-sm', icon: 'pin', onClick: () => act(() => updateDoc(cref(c), { isPinned: !c.isPinned }), c.isPinned ? 'Unpinned' : 'Pinned') }),
        btn(c.isHidden ? 'Unhide' : 'Hide', { cls: 'btn-sm', icon: 'eye', onClick: () => act(() => updateDoc(cref(c), { isHidden: !c.isHidden }), c.isHidden ? 'Comment is public again' : 'Comment hidden from the store', c.listingId) }),
        btn('Delete', { cls: 'btn-sm btn-danger', icon: 'trash', onClick: async () => {
          if (await confirmDialog('Delete this comment permanently?', { confirmText: 'Delete', danger: true })) act(() => deleteDoc(cref(c)), 'Comment deleted', c.listingId);
        } })));
  }
  const recalcAll = btn('Recalculate ratings', { cls: 'btn-sm btn-ghost', icon: 'refresh', onClick: async () => {
    for (const l of S.listings) await act(() => Promise.resolve(), '', l.id);
    showToast('Ratings and comment counts recalculated from real comments', 'success');
  } });
  function update() {
    notice.replaceChildren(S.commentsFallback ? el('div', { class: 'warning-box', text: 'Fallback mode: the ordered comments index is missing or still building, so all real comments are loaded unordered and sorted in your browser. Add the comments → createdAt single-field exemption (README) to return to indexed mode.' }) : null);
    const all = S.comments;
    const rows = all.filter((c) => (filter === 'unanswered' ? unanswered(c) : filter === 'pinned' ? c.isPinned : filter === 'replies' ? !!c.developerReply : true));
    list.replaceChildren(...(all.length === 0 ? [emptyBox('No comments yet', 'Real reviews from the public store will appear here.')] : rows.length === 0 ? [emptyBox('Nothing in this filter')] : rows.map(card1)));
  }
  return { root: el('div', { class: 'stack' }, el('div', { class: 'row between wrap gap' }, filters, recalcAll), notice, list), update };
}

/* ------------------------------------------------------------ reports */
function makeReports() {
  let filter = 'open';
  const list = el('div', { class: 'stack' });
  const filters = el('div', { class: 'subtabs' });
  const drawFilters = () => filters.replaceChildren(...[['open', 'Open'], ['resolved', 'Resolved'], ['all', 'All']].map(([id, t]) => el('button', { class: 'tab', type: 'button', 'aria-selected': String(filter === id), onclick: () => ((filter = id), drawFilters(), update()) }, t)));
  drawFilters();
  const safe = async (fn) => {
    try {
      await fn();
    } catch (e) {
      showErrorBanner({ key: 'reports-write', ...formatError(e, 'reports') });
    }
  };
  function update() {
    const rows = S.reports.filter((r) => filter === 'all' || (filter === 'open' ? r.status !== 'resolved' : r.status === 'resolved'));
    list.replaceChildren(...(S.reports.length === 0 ? [emptyBox('No reports yet', 'Broken-link and issue reports from visitors will appear here.')] : rows.length === 0 ? [emptyBox('Nothing in this filter')] : rows.map((r) => {
      const l = listingOf(r.listingId);
      const open = r.status !== 'resolved';
      return el('div', { class: 'card stack' },
        el('div', { class: 'row wrap gap between' }, el('div', {}, el('strong', {}, l ? publicLink(l, l.title) : r.listingTitle || r.listingId), el('div', { class: 'muted small', text: `${r.reporterName}${r.reporterUid ? ' (Google)' : ''} · ${fmtDateTime(r.createdAt)}` })), el('div', { class: 'row gap' }, r.reason ? el('span', { class: 'badge', text: r.reason }) : null, el('span', { class: 'badge ' + (open ? 'badge-red' : 'badge-green'), text: open ? 'Open' : 'Resolved' }))),
        el('p', { class: 'prewrap', text: r.message }),
        el('div', { class: 'row wrap gap' },
          btn(open ? 'Mark resolved' : 'Reopen', { cls: 'btn-sm', icon: 'check', onClick: () => safe(() => updateDoc(doc(db, 'reports', r.id), { status: open ? 'resolved' : 'open' })) }),
          btn('Delete', { cls: 'btn-sm btn-danger', icon: 'trash', onClick: async () => { if (await confirmDialog('Delete this report?', { confirmText: 'Delete', danger: true })) safe(() => deleteDoc(doc(db, 'reports', r.id))); } })));
    })));
  }
  return { root: el('div', { class: 'stack' }, filters, list), update };
}

/* ------------------------------------------------------------ settings & SEO */
function makeSettings() {
  let dirty = false;
  const mark = () => (dirty = true);
  const inp = (attrs = {}) => {
    const n = el('input', { type: 'text', ...attrs });
    n.addEventListener('input', mark);
    return n;
  };
  const field = (label, node, hint, cls = '') => el('div', { class: 'field ' + cls }, el('label', { text: label }), node, hint ? el('span', { class: 'hint', text: hint }) : null);
  const I = {
    storeTitle: inp({ maxlength: '60', placeholder: 'GBZ Store' }),
    tagline: inp({ maxlength: '160', placeholder: 'Official apps, software and files by Ghassan Bin Zia' }),
    seoTitle: inp({ maxlength: '70' }),
    seoDescription: el('textarea', { rows: '3', maxlength: '300' }),
    bannerUrl: inp({ type: 'url', placeholder: 'https://… or upload below (empty = built-in GBZ banner)' }),
    githubRepo: inp({ placeholder: `${GITHUB_OWNER}/gbz-releases` }),
    workerUrl: inp({ type: 'url', placeholder: 'https://gbz-upload.<you>.workers.dev (optional)' }),
    supabaseUrl: inp({ type: 'url', placeholder: 'https://xxxx.supabase.co' }),
    supabaseKey: inp({ type: 'password', placeholder: 'anon public key', autocomplete: 'off' }),
    supabaseBucket: inp({ placeholder: 'public bucket name' }),
    token: el('input', { type: 'password', placeholder: 'github_pat_… (fine-grained token)', autocomplete: 'off' })
  };
  I.seoDescription.addEventListener('input', mark);
  const fileBackend = el('select', {}, FILE_BACKENDS.map((b) => el('option', { value: b.id, text: b.label })));
  const imageBackend = el('select', {}, IMAGE_BACKENDS.map((b) => el('option', { value: b.id, text: b.label })));
  fileBackend.addEventListener('change', mark);
  imageBackend.addEventListener('change', mark);
  const geo = el('input', { type: 'checkbox' });
  geo.addEventListener('change', mark);
  const cats = CATEGORIES.map((c) => {
    const cb = el('input', { type: 'checkbox', checked: true, value: c });
    cb.addEventListener('change', mark);
    return cb;
  });
  const exclude = el('input', { type: 'checkbox', checked: isAdminDeviceExcluded() });
  exclude.addEventListener('change', () => {
    setAdminDeviceExcluded(exclude.checked);
    showToast(exclude.checked ? 'This device is now excluded from visitor & download stats' : 'This device is counted in stats again', 'success');
  });
  const remember = el('input', { type: 'checkbox' });
  const tokenState = el('div', { class: 'small muted' });
  const drawToken = () => {
    const k = tokenStorageKind();
    tokenState.textContent = k ? `A token is saved in this browser (${k}). It is never written to Firestore or the repo.` : 'No GitHub token saved in this browser.';
  };
  const testOut = el('div', { class: 'small' });
  const bannerPicker = createImagePicker({ kind: 'banner', S, getBackend: () => imageBackend.value, getSlug: () => 'store', getTitle: () => 'Store banner', onUrl: (u) => ((I.bannerUrl.value = u), mark()) });

  function fill() {
    if (dirty) return;
    const s = S.site;
    const a = S.admin;
    ['storeTitle', 'tagline', 'seoTitle', 'seoDescription', 'bannerUrl'].forEach((k) => (I[k].value = s[k] || ''));
    const enabled = Array.isArray(s.categories) && s.categories.length ? s.categories : CATEGORIES;
    cats.forEach((cb) => (cb.checked = enabled.includes(cb.value)));
    geo.checked = !!s.enableGeo;
    ['githubRepo', 'workerUrl', 'supabaseUrl', 'supabaseKey', 'supabaseBucket'].forEach((k) => (I[k].value = a[k] || ''));
    fileBackend.value = FILE_BACKENDS.some((b) => b.id === a.fileBackend) ? a.fileBackend : 'manual';
    imageBackend.value = IMAGE_BACKENDS.some((b) => b.id === a.imageBackend) ? a.imageBackend : 'inline';
    exclude.checked = isAdminDeviceExcluded();
    drawToken();
  }

  const save = btn('Save settings', { cls: 'btn-primary btn-lg', icon: 'check' });
  save.addEventListener('click', async () => {
    const banner = I.bannerUrl.value.trim();
    if (banner && !safeImgSrc(banner)) return showToast('Banner must be an https:// image link or an uploaded image.', 'error');
    const repo = I.githubRepo.value.trim();
    if (repo && !parseRepo(repo)) return showToast(`GitHub repo must look like ${GITHUB_OWNER}/<repo>.`, 'error');
    if (I.workerUrl.value.trim() && !safeUrl(I.workerUrl.value)) return showToast('Worker URL must be https://', 'error');
    if (I.supabaseUrl.value.trim() && !safeUrl(I.supabaseUrl.value)) return showToast('Supabase URL must be https://', 'error');
    const categories = cats.filter((c) => c.checked).map((c) => c.value);
    if (!categories.length) return showToast('Enable at least one category.', 'error');
    save.disabled = true;
    try {
      await setDoc(doc(db, 'settings', 'site'), {
        storeTitle: I.storeTitle.value.trim().slice(0, 60), tagline: I.tagline.value.trim().slice(0, 160), seoTitle: I.seoTitle.value.trim().slice(0, 70),
        seoDescription: I.seoDescription.value.trim().slice(0, 300), bannerUrl: banner ? safeImgSrc(banner) : '', categories, enableGeo: geo.checked, updatedAt: serverTimestamp()
      }, { merge: true });
      await setDoc(doc(db, 'settings', 'admin'), {
        fileBackend: fileBackend.value, imageBackend: imageBackend.value, githubRepo: parseRepo(repo), workerUrl: safeUrl(I.workerUrl.value), supabaseUrl: safeUrl(I.supabaseUrl.value).replace(/\/+$/, ''),
        supabaseKey: I.supabaseKey.value.trim(), supabaseBucket: I.supabaseBucket.value.trim(), updatedAt: serverTimestamp()
      }, { merge: true });
      dirty = false;
      showToast('Settings saved', 'success');
    } catch (e) {
      showErrorBanner({ key: 'settings-write', ...formatError(e, 'settings') });
    }
    save.disabled = false;
  });

  const root = el('div', { class: 'stack-lg' },
    card('Store identity & SEO', el('div', { class: 'form-grid' }, field('Store title', I.storeTitle), field('Tagline', I.tagline), field('SEO page title', I.seoTitle), field('SEO description', I.seoDescription, null, 'full'), field('Hero banner image', I.bannerUrl, 'Leave empty to use the built-in branded banner.', 'full')), el('div', { style: { marginTop: '10px' } }, bannerPicker)),
    card('Categories shown on the store', el('div', { class: 'row wrap gap' }, CATEGORIES.map((c, i) => el('label', { class: 'check' }, cats[i], c)))),
    card('Analytics & privacy',
      el('div', { class: 'stack' },
        el('label', { class: 'check' }, exclude, 'Exclude my admin device from visitor & download stats'),
        el('div', { class: 'hint', text: 'Stored only on this device (localStorage). Turn it ON while testing so your own clicks do not pollute real analytics; turn it OFF to run the verification checklist.' }),
        el('label', { class: 'check' }, geo, 'Resolve approximate country/city for new visits (free ipwho.is lookup, 3 s timeout)'),
        el('div', { class: 'hint', text: 'Disclosed in the Privacy Policy. Falls back to “Unknown” if blocked — never a fake location.' }))),
    card('Upload Manager (device storage → cloud)',
      el('div', { class: 'stack' },
        el('div', { class: 'form-grid' }, field('Release file backend', fileBackend), field('Image backend', imageBackend)),
        el('h3', { text: 'GitHub Releases' }),
        el('div', { class: 'warning-box' }, el('strong', { text: 'Security: ' }), `Create a fine-grained Personal Access Token restricted to ONE repository (${GITHUB_OWNER}/<repo>) with “Contents: Read and write”. It is kept only in this browser — never committed, never saved to Firestore. Anyone using this browser profile could read it, so clear it when you finish. The repo must be public for downloads to work for everyone.`),
        el('div', { class: 'form-grid' }, field('Repository', I.githubRepo, `Format: ${GITHUB_OWNER}/<repo>`), field('Cloudflare Worker proxy URL (optional)', I.workerUrl, 'Only if the browser blocks direct uploads (CORS). See worker-github-upload.js.')),
        field('Personal access token', I.token),
        el('label', { class: 'check' }, remember, 'Remember on this device (localStorage) — otherwise kept for this tab session only'),
        tokenState,
        el('div', { class: 'row wrap gap' },
          btn('Save token', { cls: 'btn-sm', onClick: () => {
            if (!I.token.value.trim()) return showToast('Paste a token first.', 'error');
            setGithubToken(I.token.value, remember.checked);
            I.token.value = '';
            drawToken();
            showToast('Token saved in this browser only', 'success');
          } }),
          btn('Clear token', { cls: 'btn-sm btn-danger', icon: 'trash', onClick: () => { clearGithubToken(); I.token.value = ''; drawToken(); showToast('Token removed from this browser'); } }),
          btn('Test GitHub connection', { cls: 'btn-sm', icon: 'refresh', onClick: async () => {
            testOut.style.color = '';
            testOut.textContent = 'Testing…';
            try {
              testOut.textContent = await testGithub({ githubRepo: I.githubRepo.value });
              testOut.style.color = 'var(--accent)';
            } catch (e) {
              testOut.textContent = e.message;
              testOut.style.color = 'var(--danger)';
            }
          } })),
        testOut,
        el('h3', { text: 'Supabase Storage (optional)' }),
        el('div', { class: 'form-grid' }, field('Project URL', I.supabaseUrl), field('Anon key', I.supabaseKey, 'The anon key is designed to be public; protect the bucket with a policy.'), field('Public bucket name', I.supabaseBucket)),
        el('div', { class: 'info-box', text: 'Firebase Storage is optional and OFF by default — selecting it requires the Firebase Blaze billing plan. Spark-plan projects should use GitHub, Supabase, inline images, or manual links.' }))),
    el('div', { class: 'row end' }, save));
  return { root, update: fill };
}

/* ------------------------------------------------------------ boot */
if (!isFirebaseConfigured()) {
  const pill = $('#conn');
  pill.className = 'pill pill-bad';
  pill.replaceChildren(el('span', { class: 'dot' }), document.createTextNode('Setup needed'));
  renderSetupChecklist(gateEl);
} else {
  const guard = (e) => showErrorBanner({ key: 'auth', ...formatError(e, 'auth') });
  onAuthStateChanged(auth, handleUser, guard);
}
