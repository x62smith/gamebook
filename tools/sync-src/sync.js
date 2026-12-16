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
  collection, doc, onSnapshot, writeBatch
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
  const flags = () => Object.fromEntries([...COLS, 'cats'].map(k => [k, false]));
  const got = flags(), fromServer = flags(), pending = flags();
  const remote = { cats: null };
  COLS.forEach(k => { remote[k] = {}; });

  function stop() {
    unsubs.forEach(u => { try { u(); } catch (e) { /* ignore */ } });
    unsubs = [];
    for (const k of Object.keys(got)) { got[k] = false; fromServer[k] = false; pending[k] = false; }
    COLS.forEach(k => { remote[k] = {}; });
    remote.cats = null;
  }

  function emit() {
    const keys = Object.keys(got);
    if (!keys.every(k => got[k])) return;
    cb.onRemote(Object.assign({}, remote, {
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

  function start() {
    stop();
    COLS.forEach(k => unsubs.push(listenCollection(k)));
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
      if (user && user.emailVerified) start();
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
      start();
    }
    return u.emailVerified;
  };
  api.signOut = () => signOut(auth);

  // upserts: [[path, data], ...]  deletes: [path, ...]
  api.write = async (upserts, deletes) => {
    const ops = [...upserts.map(([p, d]) => ['s', p, d]), ...deletes.map(p => ['d', p])];
    for (let i = 0; i < ops.length; i += 400) {
      const batch = writeBatch(db);
      ops.slice(i, i + 400).forEach(([t, p, d]) => { if (t === 's') batch.set(doc(db, p), d); else batch.delete(doc(db, p)); });
      await batch.commit();
    }
  };
}

window.GBSync = api;
