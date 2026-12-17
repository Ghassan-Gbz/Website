/* GBZ Store — honest visitor & download tracking (public storefront).
 * Only real browser-available facts are recorded. Nothing is simulated or seeded. */
import { db } from './firebase-config.js';
import { writeBatch, doc, collection, serverTimestamp, increment } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
import { local, session, getVisitorId, getSessionId, guestLabel, parseUA, referrerLabel, screenSize, isAdminDeviceExcluded, hostOf, showErrorBanner, formatError, truncate } from './utils.js';

const DOWNLOAD_COOLDOWN_MS = 60 * 1000;

async function getGeo() {
  const cached = session.get('gbz_geo');
  if (cached) {
    try {
      return JSON.parse(cached);
    } catch (e) {
      /* ignore */
    }
  }
  let geo = { country: 'Unknown', city: '' };
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 3500);
  try {
    const r = await fetch('https://ipwho.is/?fields=success,country,city', { signal: ctl.signal });
    const j = await r.json();
    if (j && j.success && j.country) geo = { country: String(j.country).slice(0, 80), city: String(j.city || '').slice(0, 80) };
  } catch (e) {
    /* blocked/offline: stay "Unknown", never invent a location */
  }
  clearTimeout(timer);
  session.set('gbz_geo', JSON.stringify(geo));
  return geo;
}

const clean = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== ''));

export const isTrackingExcluded = () => isAdminDeviceExcluded();

/** Records one visit per browser session (refreshing never inflates counts). */
export async function trackVisit({ user, listing, settings }) {
  if (!db) return { skipped: 'no-firebase' };
  if (isAdminDeviceExcluded()) return { skipped: 'excluded' };
  if (session.get('gbz_visit_logged') === '1') return { skipped: 'already-logged' };
  session.set('gbz_visit_logged', '1');

  const visitorId = getVisitorId();
  const sessionId = getSessionId();
  const ua = parseUA();
  const wasKnown = local.get('gbz_known') === '1';
  const geo = settings && settings.enableGeo ? await getGeo() : null;
  const visit = clean({
    type: 'session',
    timestamp: serverTimestamp(),
    visitorId,
    sessionId,
    isReturning: wasKnown,
    uid: user ? user.uid : undefined,
    displayName: user ? truncate(user.displayName || '', 100) : undefined,
    email: user ? truncate(user.email || '', 200) : undefined,
    photoURL: user && user.photoURL ? truncate(user.photoURL, 600) : undefined,
    deviceType: ua.deviceType,
    os: ua.os,
    browser: ua.browser,
    screenSize: screenSize(),
    page: listing ? 'App: ' + truncate(listing.title, 150) : 'Store Home',
    listingId: listing ? listing.id : undefined,
    listingTitle: listing ? truncate(listing.title, 160) : undefined,
    referrer: referrerLabel(),
    country: geo ? geo.country : undefined,
    city: geo ? geo.city : undefined
  });

  const commit = async (mode) => {
    const batch = writeBatch(db);
    batch.set(doc(collection(db, 'visits')), visit);
    const vdoc = doc(db, 'visitors', visitorId);
    const common = clean({ deviceType: ua.deviceType, os: ua.os, browser: ua.browser, country: geo ? geo.country : undefined, uid: user ? user.uid : undefined, displayName: user ? truncate(user.displayName || '', 100) : undefined });
    if (mode === 'create') {
      batch.set(vdoc, { visitorId, firstSeen: serverTimestamp(), lastSeen: serverTimestamp(), visits: 1, ...common });
      batch.set(doc(db, 'stats', 'store'), { totalVisits: increment(1), uniqueVisitors: increment(1) }, { merge: true });
    } else {
      batch.update(vdoc, { lastSeen: serverTimestamp(), visits: increment(1), ...common });
      batch.set(doc(db, 'stats', 'store'), { totalVisits: increment(1) }, { merge: true });
    }
    await batch.commit();
  };

  const first = wasKnown ? 'update' : 'create';
  try {
    try {
      await commit(first);
    } catch (e1) {
      await commit(first === 'create' ? 'update' : 'create');
    }
    local.set('gbz_known', '1');
    return { logged: true };
  } catch (e) {
    session.del('gbz_visit_logged');
    showErrorBanner({ key: 'track-visit', ...formatError(e, 'trackVisit') });
    return { error: e };
  }
}

/** Logs a real download click (+1 listing counter, +1 store counter, 1 log row). Cooldown per (session, listing). */
export async function logDownload({ listing, user, guestName, settings }) {
  if (!db) return { skipped: 'no-firebase' };
  if (isAdminDeviceExcluded()) return { skipped: 'excluded' };
  const key = 'gbz_dl_' + listing.id;
  const last = Number(session.get(key) || 0);
  if (Date.now() - last < DOWNLOAD_COOLDOWN_MS) return { skipped: 'cooldown' };
  session.set(key, String(Date.now()));

  const visitorId = getVisitorId();
  const ua = parseUA();
  const geo = settings && settings.enableGeo ? await getGeo() : null;
  const typedName = String(guestName || '').trim().slice(0, 40);
  const name = user ? user.displayName || user.email || 'Signed-in user' : typedName || guestLabel(visitorId);
  const log = clean({
    listingId: listing.id,
    listingTitle: truncate(listing.title, 160),
    version: truncate(listing.version || '', 40),
    fileFormat: truncate(listing.fileFormat || '', 16),
    fileSize: Number(listing.fileSize) > 0 ? Number(listing.fileSize) : undefined,
    timestamp: serverTimestamp(),
    visitorId,
    sessionId: getSessionId(),
    downloaderName: truncate(name, 100),
    downloaderEmail: user ? truncate(user.email || '', 200) : undefined,
    downloaderUid: user ? user.uid : undefined,
    isGuestName: !user && !!typedName,
    deviceType: ua.deviceType,
    os: ua.os,
    browser: ua.browser,
    referrer: referrerLabel(),
    country: geo ? geo.country : undefined,
    city: geo ? geo.city : undefined,
    sourceUrl: truncate(hostOf(listing.downloadUrl), 300)
  });
  try {
    const batch = writeBatch(db);
    batch.set(doc(collection(db, 'downloadLogs')), log);
    batch.update(doc(db, 'listings', listing.id), { downloads: increment(1) });
    batch.set(doc(db, 'stats', 'store'), { totalDownloads: increment(1) }, { merge: true });
    await batch.commit();
    return { logged: true };
  } catch (e) {
    session.del(key);
    showErrorBanner({ key: 'track-download', ...formatError(e, 'logDownload') });
    return { error: e };
  }
}
