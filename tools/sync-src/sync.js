// Thin wrapper around Firebase for Game Book. Bundled into one file (sync.js) by esbuild.
// It knows nothing about games: app.js hands it documents to write and receives documents back.
import { initializeApp } from 'firebase/app';
import {
  getAuth, GoogleAuthProvider, signInWithPopup, onAuthStateChanged, signOut,
  createUserWithEmailAndPassword, signInWithEmailAndPassword,
  sendEmailVerification, sendPasswordResetEmail
} from 'firebase/auth';
import {
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager, memoryLocalCache,
  collection, doc, onSnapshot, writeBatch, query, where
} from 'firebase/firestore';

const cfg = window.FIREBASE_CONFIG || {};
const configured = !!(cfg.apiKey && cfg.projectId && cfg.appId) && !/PASTE|YOUR_/i.test(cfg.apiKey + cfg.projectId + cfg.appId);
const api = { configured };

if (configured) {
  const app = initializeApp(cfg);
  const auth = getAuth(app);

  // Normally the "(default)" database. Only set databaseId in firebase-config.js if you gave your database a custom name.
  const dbId = cfg.databaseId && !/PASTE|YOUR_/i.test(cfg.databaseId) && cfg.databaseId !== '(default)' ? cfg.databaseId : null;
  const open = settings => (dbId ? initializeFirestore(app, settings, dbId) : initializeFirestore(app, settings));
  let db;
  try {
    db = open({ localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
  } catch (e) {
    // Private browsing or an old browser: still works, just without offline storage.
    db = open({ localCache: memoryLocalCache() });
  }

  let cb = { onAuth() {}, onRemote() {}, onError() {} };
  let unsubs = [];
  const COLS = ['games', 'notes', 'classes', 'techniques'];
  // "Working on" items (focus/) are personal: only your own and ones others chose to share can be read,
  // so they come from two queries instead of the whole collection.
  const FOCUS = ['focusMine', 'focusShared'];
  const flags = () => Object.fromEntries([...COLS, ...FOCUS, 'cats'].map(k => [k, false]));
  const got = flags(), fromServer = flags(), pending = flags();
  const remote = { cats: null };
  COLS.forEach(k => { remote[k] = {}; });
  const focusPart = { focusMine: {}, focusShared: {} };
  let focusDenied = false; // rules not updated yet: carry on without "Working on" sync

  function stop() {
    unsubs.forEach(u => { try { u(); } catch (e) { /* ignore */ } });
    unsubs = [];
    for (const k of Object.keys(got)) { got[k] = false; fromServer[k] = false; pending[k] = false; }
    COLS.forEach(k => { remote[k] = {}; });
    remote.cats = null;
    focusPart.focusMine = {}; focusPart.focusShared = {};
    focusDenied = false;
  }

  function emit() {
    const keys = Object.keys(got);
    if (!keys.every(k => got[k])) return;
    const focus = focusDenied ? null : Object.assign({}, focusPart.focusShared, focusPart.focusMine);
    cb.onRemote(Object.assign({}, remote, { focus }, {
      fromServer: keys.every(k => fromServer[k]),
      pending: keys.some(k => pending[k])
    }));
  }

  function listenCollection(name) {
    return onSnapshot(collection(db, name), { includeMetadataChanges: true }, snap => {
      const out = {};
      snap.forEach(d => { out[d.id] = d.data(); });
      remote[name] = out;
      got[name] = true;
      fromServer[name] = !snap.metadata.fromCache;
      pending[name] = snap.metadata.hasPendingWrites;
      emit();
    }, err => cb.onError(err));
  }

  function listenFocus(key, q) {
    return onSnapshot(q, { includeMetadataChanges: true }, snap => {
      const out = {};
      snap.forEach(d => { out[d.id] = d.data(); });
      focusPart[key] = out;
      got[key] = true;
      fromServer[key] = !snap.metadata.fromCache;
      pending[key] = snap.metadata.hasPendingWrites;
      emit();
    }, err => {
      // Usually: the Firestore rules don't have the focus section yet. Don't let that stop everything else syncing.
      focusDenied = true;
      FOCUS.forEach(k => { got[k] = true; fromServer[k] = true; pending[k] = false; });
      if (cb.onFocusError) cb.onFocusError(err);
      emit();
    });
  }

  function start(uid) {
    stop();
    COLS.forEach(k => unsubs.push(listenCollection(k)));
    unsubs.push(listenFocus('focusMine', query(collection(db, 'focus'), where('owner', '==', uid))));
    unsubs.push(listenFocus('focusShared', query(collection(db, 'focus'), where('shared', '==', true))));
    unsubs.push(onSnapshot(doc(db, 'meta', 'cats'), { includeMetadataChanges: true }, snap => {
      remote.cats = snap.exists() ? snap.data() : null;
      got.cats = true;
      fromServer.cats = !snap.metadata.fromCache;
      pending.cats = snap.metadata.hasPendingWrites;
      emit();
    }, err => cb.onError(err)));
  }

  api.init = callbacks => {
    cb = Object.assign(cb, callbacks);
    onAuthStateChanged(auth, user => {
      stop();
      cb.onAuth(user ? { uid: user.uid, email: user.email, name: user.displayName || "", verified: user.emailVerified } : null);
      if (user && user.emailVerified) start(user.uid);
    });
  };

  api.signInGoogle = () => signInWithPopup(auth, new GoogleAuthProvider());
  api.signInEmail = (email, pw) => signInWithEmailAndPassword(auth, email, pw);
  api.signUpEmail = async (email, pw) => {
    const cred = await createUserWithEmailAndPassword(auth, email, pw);
    await sendEmailVerification(cred.user);
    return cred;
  };
  api.resendVerification = () => sendEmailVerification(auth.currentUser);
  api.resetPassword = email => sendPasswordResetEmail(auth, email);
  // After the person clicks the link in their verification email.
  api.recheckVerified = async () => {
    const u = auth.currentUser;
    if (!u) return false;
    await u.reload();
    await u.getIdToken(true);
    if (u.emailVerified) {
      cb.onAuth({ uid: u.uid, email: u.email, name: u.displayName || "", verified: true });
      start(u.uid);
    }
    return u.emailVerified;
  };
  api.signOut = () => signOut(auth);

  // upserts: [[path, data], ...]  deletes: [path, ...]
  // "Working on" items go in their own batch, so if the rules refuse them the games, classes etc. still save.
  api.write = async (upserts, deletes) => {
    const all = [...upserts.map(([p, d]) => ['s', p, d]), ...deletes.map(p => ['d', p])];
    const isFocus = op => op[1].startsWith('focus/');
    const commit = async ops => {
      for (let i = 0; i < ops.length; i += 400) {
        const batch = writeBatch(db);
        ops.slice(i, i + 400).forEach(([t, p, d]) => { if (t === 's') batch.set(doc(db, p), d); else batch.delete(doc(db, p)); });
        await batch.commit();
      }
    };
    await commit(all.filter(op => !isFocus(op)));
    await commit(all.filter(isFocus));
  };
}

window.GBSync = api;
