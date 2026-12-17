/* GBZ Store — Firebase wiring (shared by index.html and admin.html)
 *
 * 1. Firebase Console -> Project settings -> General -> Your apps -> Web app (</>)
 * 2. Copy apiKey, messagingSenderId and appId into the object below.
 *    (Firebase web keys are NOT secrets; access is enforced by firestore.rules.)
 * 3. Never put GitHub tokens, Supabase service keys or any admin secret in this file.
 */
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import { getAuth } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import { initializeFirestore } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';

export const FIREBASE_VERSION = '10.12.2';
export const OWNER_EMAIL = 'gbzkhan8@gmail.com';
export const GITHUB_OWNER = 'Ghassan-Gbz';
export const DEVELOPER_NAME = 'Ghassan Bin Zia';

export const firebaseConfig = {
  apiKey: "AIzaSyCoJfkKqSLH0lImstS_DDwudgjzxRprX0A",
  authDomain: "gbz-store-c266d.firebaseapp.com",
  projectId: "gbz-store-c266d",
  storageBucket: "gbz-store-c266d.firebasestorage.app",
  messagingSenderId: "874799509668",
  appId: "1:874799509668:web:8e89171b4ab5f41c627631",
  measurementId: "G-G5S2RFRTLH"
};

const REQUIRED_KEYS = ['apiKey', 'authDomain', 'projectId', 'messagingSenderId', 'appId'];

/** Returns the list of config keys that are still placeholders / empty. */
export function missingConfigKeys() {
  return REQUIRED_KEYS.filter((k) => {
    const v = firebaseConfig[k];
    return !v || typeof v !== 'string' || /^PASTE_/i.test(v) || v.trim() === '';
  });
}

export function isFirebaseConfigured() {
  return missingConfigKeys().length === 0;
}

export let app = null;
export let auth = null;
export let db = null;

if (isFirebaseConfigured()) {
  app = initializeApp(firebaseConfig);
  auth = getAuth(app);
  db = initializeFirestore(app, {
    experimentalAutoDetectLongPolling: true,
    ignoreUndefinedProperties: true
  });
}

/** Renders a helpful setup checklist (only call when isFirebaseConfigured() is false). */
export function renderSetupChecklist(container) {
  const make = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  };
  const missing = missingConfigKeys();
  const box = make('section', 'setup-card');
  box.setAttribute('role', 'alert');
  box.append(make('h2', '', 'Firebase setup required'));
  box.append(
    make(
      'p',
      'muted',
      'firebase-config.js still contains placeholder values for: ' + missing.join(', ') + '. The store cannot read live data until they are replaced.'
    )
  );
  const steps = [
    'Open Firebase Console → project gbz-store-c266d → Project settings → General.',
    'Under "Your apps" create/select the Web app (</>) and copy its firebaseConfig.',
    'Paste apiKey, messagingSenderId and appId into firebase-config.js and commit it.',
    'Authentication → Sign-in method: enable Google and Email/Password.',
    'Authentication → Settings → Authorized domains: add ghassan-gbz.github.io.',
    'Firestore Database → Rules: publish the contents of firestore.rules.',
    'Firestore Database → Indexes → Single field: add the comments / createdAt exemption (see README.md).'
  ];
  const ol = make('ol', 'setup-steps');
  steps.forEach((s) => ol.append(make('li', '', s)));
  box.append(ol);
  container.replaceChildren(box);
}
