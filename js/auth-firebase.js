/* EliOS — Módulo limpio de Auth + Sincronización en Tiempo Real + AI Config (elios-21d44)
 * Única fuente de verdad para Firebase Auth, Firestore onSnapshot, AI Config y visibilidad Admin.
 * Incluye:
 * - Cero signInAnonymously()
 * - Persistence.LOCAL (no pide login cada vez que abres la app)
 * - Candado anti-doble-popup para Google Sign-In
 * - Sincronización automática en tiempo real con Firestore onSnapshot (sin doble disparo)
 * - Sincronización ofuscada de elios_ai_config_v1 (API Key de Gemini) entre Admin y Elías
 * - Opción A: Oculta Firebase / Configurar IA para Elías (visible solo para admin o ?admin=1)
 * - Puente directo con app.js vía window.__eliosBridge (cero desfase de let state / let authState)
 */
(() => {
  const FB_CFG_KEY = 'elios_firebase_config_v1';
  const AI_CFG_KEY = 'elios_ai_config_v1';
  const ADMIN_EMAILS = ['aniello4652005@gmail.com'];

  const DEFAULT_FB_CFG = {
    enabled: true,
    apiKey: 'AIzaSyAEDmpFW1RbPXFXBzlk5TaS1qWZK9_dJpg',
    authDomain: 'elios-21d44.firebaseapp.com',
    databaseURL: 'https://elios-21d44-default-rtdb.firebaseio.com',
    projectId: 'elios-21d44',
    storageBucket: 'elios-21d44.firebasestorage.app',
    messagingSenderId: '958345359849',
    appId: '1:958345359849:web:8eaf9779467dda7c781b78',
    measurementId: 'G-FR78Z138TD',
    email: '',
    uid: '',
    vapidKey: 'BLvTpDMDts2MYwvUPdQwGC2GvUXWVj6ADlSE3zQrvmz38qEhpDkMqUFruL7iQUpM-suWcYKry1i2zp-fUDrLF1o',
  };

  let authPopupInFlight = false;
  let fbSyncTimer = null;
  let unsubscribeRealtime = null;
  let isApplyingRemote = false;

  window.fbApp = window.fbApp || null;
  window.fbAuth = window.fbAuth || null;
  window.fbDb = window.fbDb || null;
  window.fbStorage = null;
  window.fbUser = window.fbUser || null;
  window.fbSyncStatus = window.fbSyncStatus || 'local';
  window.fbLastError = window.fbLastError || '';
  window.fbPushStatus = window.fbPushStatus || 'idle';
  window.fbPushError = window.fbPushError || '';

  /* --- Puente seguro con app.js (let state / let authState / let sessionAuth) --- */
  function readAppState() {
    if (window.__eliosBridge && typeof window.__eliosBridge.getState === 'function') {
      return window.__eliosBridge.getState();
    }
    return window.state || null;
  }

  function writeAppState(nextState) {
    if (window.__eliosBridge && typeof window.__eliosBridge.setState === 'function') {
      window.__eliosBridge.setState(nextState);
    } else {
      window.state = nextState;
    }
  }

  function readAuthState() {
    if (window.__eliosBridge && typeof window.__eliosBridge.getAuthState === 'function') {
      return window.__eliosBridge.getAuthState();
    }
    return window.authState || null;
  }

  function writeAuthState(nextAuth) {
    if (window.__eliosBridge && typeof window.__eliosBridge.setAuthState === 'function') {
      window.__eliosBridge.setAuthState(nextAuth);
    } else {
      window.authState = nextAuth;
    }
  }

  function isSessionAuthenticated() {
    if (window.__eliosBridge && typeof window.__eliosBridge.isAuthenticated === 'function') {
      return Boolean(window.__eliosBridge.isAuthenticated());
    }
    return Boolean(window.sessionAuth && window.sessionAuth.authenticated);
  }

  /* --- Ofuscación ligera por UID para no guardar la API Key en texto plano en Firestore --- */
  function obfuscateWithUid(plainStr, uid) {
    if (!plainStr || !uid) return '';
    try {
      const key = String(uid);
      let xored = '';
      for (let i = 0; i < plainStr.length; i++) {
        xored += String.fromCharCode(plainStr.charCodeAt(i) ^ key.charCodeAt(i % key.length));
      }
      return btoa(unescape(encodeURIComponent(xored)));
    } catch {
      return '';
    }
  }

  function deobfuscateWithUid(encodedStr, uid) {
    if (!encodedStr || !uid) return '';
    try {
      const key = String(uid);
      const xored = decodeURIComponent(escape(atob(encodedStr)));
      let out = '';
      for (let i = 0; i < xored.length; i++) {
        out += String.fromCharCode(xored.charCodeAt(i) ^ key.charCodeAt(i % key.length));
      }
      return out;
    } catch {
      return '';
    }
  }

  function getEncodedLocalAIConfig(uid) {
    try {
      const raw = localStorage.getItem(AI_CFG_KEY);
      if (!raw) return null;
      const cfg = JSON.parse(raw);
      if (!cfg || typeof cfg !== 'object') return null;
      if (!cfg.apiKey && !cfg.proxyUrl) return null;
      return {
        provider: cfg.provider || 'gemini',
        model: cfg.model || 'gemini-3.8-flash',
        fallbackModel: cfg.fallbackModel || 'gemini-3.5-flash-lite',
        autoScan: cfg.autoScan !== false,
        encKey: cfg.apiKey ? obfuscateWithUid(cfg.apiKey, uid) : '',
        encProxy: cfg.proxyUrl ? obfuscateWithUid(cfg.proxyUrl, uid) : '',
      };
    } catch {
      return null;
    }
  }

  function applyRemoteAIConfig(remoteAi, uid) {
    if (!remoteAi || typeof remoteAi !== 'object' || !uid) return;
    try {
      const apiKey = remoteAi.encKey ? deobfuscateWithUid(remoteAi.encKey, uid) : '';
      const proxyUrl = remoteAi.encProxy ? deobfuscateWithUid(remoteAi.encProxy, uid) : '';
      if (!apiKey && !proxyUrl) return;
      const nextCfg = {
        provider: remoteAi.provider || 'gemini',
        apiKey,
        proxyUrl,
        model: remoteAi.model || 'gemini-3.8-flash',
        fallbackModel: remoteAi.fallbackModel || 'gemini-3.5-flash-lite',
        autoScan: remoteAi.autoScan !== false,
      };
      localStorage.setItem(AI_CFG_KEY, JSON.stringify(nextCfg));
    } catch (err) {
      console.warn('No se pudo aplicar aiConfig remoto:', err);
    }
  }

  function isAdminMode() {
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get('admin') === '1') return true;
      const email = String((window.fbUser && window.fbUser.email) || loadFirebaseConfig().email || '').trim().toLowerCase();
      return ADMIN_EMAILS.includes(email);
    } catch {
      return false;
    }
  }

  function applyAdminVisibility() {
    const admin = isAdminMode();
    document.body.classList.toggle('is-admin-mode', admin);

    const styleId = 'elios-admin-visibility-style';
    if (!document.getElementById(styleId)) {
      const st = document.createElement('style');
      st.id = styleId;
      st.textContent = `
        body:not(.is-admin-mode) #btn-firebase-settings,
        body:not(.is-admin-mode) #btn-ai-settings,
        body:not(.is-admin-mode) #btn-arch-ai-status,
        body:not(.is-admin-mode) #btn-inv-ai-cfg-inline {
          display: none !important;
        }
      `;
      document.head.appendChild(st);
    }
  }

  function loadFirebaseConfig() {
    try {
      const raw = localStorage.getItem(FB_CFG_KEY);
      if (!raw) return { ...DEFAULT_FB_CFG };
      const parsed = JSON.parse(raw);
      if (parsed && 'password' in parsed) delete parsed.password;
      return { ...DEFAULT_FB_CFG, ...(parsed || {}) };
    } catch {
      return { ...DEFAULT_FB_CFG };
    }
  }

  function saveFirebaseConfig(cfg) {
    const clean = { ...DEFAULT_FB_CFG, ...(cfg || {}) };
    clean.email = String(clean.email || '').trim();
    clean.uid = String(clean.uid || '').trim();
    delete clean.password;
    try { localStorage.setItem(FB_CFG_KEY, JSON.stringify(clean)); } catch {}
    return clean;
  }

  function hasValidFirebaseConfig(cfg = loadFirebaseConfig()) {
    return Boolean(cfg && cfg.enabled && cfg.apiKey && cfg.projectId && cfg.appId);
  }

  function formatFirebaseError(err) {
    const code = String((err && err.code) || '');
    const msg = String((err && err.message) || '');
    if (code === 'auth/cancelled-popup-request') return 'Ya hay una ventana de Google abierta; ciérrala e intenta una vez.';
    if (code === 'auth/popup-blocked') return 'El navegador bloqueó el popup de Google. Permite ventanas emergentes.';
    if (code === 'auth/unauthorized-domain') return 'Agrega aniello465.github.io en Firebase Auth -> Dominios autorizados.';
    if (code === 'permission-denied' || /permission/i.test(msg)) {
      return 'Firestore denegó el acceso. Publica las reglas users/{uid} con request.auth.uid == uid.';
    }
    if (code === 'auth/operation-not-allowed') {
      return 'Método de inicio de sesión desactivado en Firebase Authentication.';
    }
    if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
      return 'Correo o contraseña de Firebase incorrectos.';
    }
    if (code === 'auth/network-request-failed' || code === 'unavailable') {
      return 'Sin conexión con Firebase. Tus cambios siguen guardados localmente.';
    }
    return msg || code || 'Error de Firebase.';
  }

  function applyRemotePayload(data, uid) {
    if (!data || typeof data !== 'object') return false;
    let changed = false;
    isApplyingRemote = true;
    try {
      if (data.aiConfig) {
        applyRemoteAIConfig(data.aiConfig, uid);
      }
      if (data.state && Array.isArray(data.state.products)) {
        writeAppState(data.state);
        if (window.__eliosBridge && typeof window.__eliosBridge.afterRemoteState === 'function') {
          window.__eliosBridge.afterRemoteState();
        }
        changed = true;
      }
      const curAuth = readAuthState();
      if (data.authMeta && curAuth) {
        const nextAuth = {
          ...curAuth,
          initialized: Boolean(data.authMeta.pinHash || curAuth.pinHash),
          ownerName: data.authMeta.ownerName || curAuth.ownerName,
          pinHash: data.authMeta.pinHash || curAuth.pinHash || '',
          employeePinHash: data.authMeta.employeePinHash || curAuth.employeePinHash || '',
          passkey: curAuth.passkey || data.authMeta.passkey || null,
          requireBiometricOnOpen: true,
        };
        writeAuthState(nextAuth);
        if (window.__eliosBridge && typeof window.__eliosBridge.afterRemoteAuth === 'function') {
          window.__eliosBridge.afterRemoteAuth();
        }
        changed = true;
      }
      window.fbSyncStatus = 'synced';
      window.fbLastError = '';
      if (changed && isSessionAuthenticated() && window.__eliosBridge && typeof window.__eliosBridge.render === 'function') {
        window.__eliosBridge.render({ noReveal: true });
      }
    } finally {
      isApplyingRemote = false;
    }
    return changed;
  }

  function stopRealtimeSync() {
    if (typeof unsubscribeRealtime === 'function') {
      try { unsubscribeRealtime(); } catch {}
      unsubscribeRealtime = null;
    }
  }

  function startRealtimeSync() {
    const uid = getFirebaseUid();
    if (!uid || !window.fbDb) return;
    stopRealtimeSync();

    unsubscribeRealtime = window.fbDb
      .collection('users').doc(uid)
      .collection('ledger').doc('state')
      .onSnapshot(snap => {
        if (!snap.exists || snap.metadata.hasPendingWrites) return;
        applyRemotePayload(snap.data() || {}, uid);
      }, err => {
        window.fbSyncStatus = 'error';
        window.fbLastError = formatFirebaseError(err);
        console.warn('EliOS realtime sync error:', err);
      });
  }

  async function ensureFirebaseApp(cfg = loadFirebaseConfig()) {
    if (!hasValidFirebaseConfig(cfg)) {
      window.fbSyncStatus = 'local';
      return { ok: false, reason: 'Firebase desactivado o incompleto.' };
    }
    if (typeof firebase === 'undefined') {
      window.fbSyncStatus = 'error';
      window.fbLastError = 'SDK de Firebase no cargado.';
      return { ok: false, reason: window.fbLastError };
    }
    if (!firebase.apps.length) {
      window.fbApp = firebase.initializeApp({
        apiKey: cfg.apiKey,
        authDomain: cfg.authDomain || `${cfg.projectId}.firebaseapp.com`,
        ...(cfg.databaseURL ? { databaseURL: cfg.databaseURL } : {}),
        projectId: cfg.projectId,
        storageBucket: cfg.storageBucket || `${cfg.projectId}.firebasestorage.app`,
        ...(cfg.messagingSenderId ? { messagingSenderId: cfg.messagingSenderId } : {}),
        appId: cfg.appId,
        measurementId: cfg.measurementId || 'G-FR78Z138TD',
      });
    } else {
      window.fbApp = firebase.app();
    }
    window.fbAuth = firebase.auth();
    window.fbDb = firebase.firestore();
    window.fbStorage = null;
    await window.fbAuth.setPersistence(firebase.auth.Auth.Persistence.LOCAL);

    if (!window._eliosAuthObserverBound) {
      window._eliosAuthObserverBound = true;
      window.fbAuth.onAuthStateChanged(user => {
        window.fbUser = user || null;
        applyAdminVisibility();
        if (user) {
          const cur = loadFirebaseConfig();
          if (cur.uid !== user.uid || cur.email !== (user.email || '')) {
            saveFirebaseConfig({ ...cur, email: user.email || cur.email, uid: user.uid });
          }
          startRealtimeSync();
        } else {
          stopRealtimeSync();
        }
      });
    }

    return { ok: true };
  }

  async function initFirebaseAndAuth(cfgOverride = null, runtimePassword = '') {
    const cfg = saveFirebaseConfig(cfgOverride || loadFirebaseConfig());
    const ready = await ensureFirebaseApp(cfg);
    if (!ready.ok) return ready;

    try {
      const pass = String(runtimePassword || '').trim();
      if (cfg.email && pass) {
        const cred = await window.fbAuth.signInWithEmailAndPassword(cfg.email, pass);
        window.fbUser = cred.user;
      } else if (window.fbAuth.currentUser) {
        window.fbUser = window.fbAuth.currentUser;
      } else {
        window.fbUser = null;
        window.fbSyncStatus = 'local';
        window.fbLastError = '';
        applyAdminVisibility();
        return { ok: false, needsAuth: true, reason: 'Vincula Google o Correo para sincronizar.' };
      }

      saveFirebaseConfig({ ...cfg, email: window.fbUser.email || cfg.email, uid: window.fbUser.uid });
      window.fbSyncStatus = 'synced';
      window.fbLastError = '';
      applyAdminVisibility();
      return { ok: true, uid: window.fbUser.uid };
    } catch (err) {
      window.fbSyncStatus = 'error';
      window.fbLastError = formatFirebaseError(err);
      return { ok: false, reason: window.fbLastError };
    }
  }

  async function signInCloudWithGoogle() {
    if (authPopupInFlight) {
      return { ok: false, reason: 'Ya hay un inicio de sesión en curso.' };
    }
    authPopupInFlight = true;
    try {
      const cfg = loadFirebaseConfig();
      const ready = await ensureFirebaseApp(cfg);
      if (!ready.ok) return ready;

      const provider = new firebase.auth.GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      const cred = await window.fbAuth.signInWithPopup(provider);
      window.fbUser = cred.user;

      saveFirebaseConfig({
        ...cfg,
        email: window.fbUser.email || '',
        uid: window.fbUser.uid || '',
      });
      window.fbLastError = '';
      applyAdminVisibility();
      return { ok: true, uid: window.fbUser.uid };
    } catch (err) {
      window.fbLastError = formatFirebaseError(err);
      return { ok: false, reason: window.fbLastError };
    } finally {
      authPopupInFlight = false;
    }
  }

  function getFirebaseUid() {
    const cfg = loadFirebaseConfig();
    return (window.fbUser && window.fbUser.uid) || cfg.uid || '';
  }

  async function pushStateToFirebase() {
    if (isApplyingRemote) return { ok: true, skipped: true };
    const uid = getFirebaseUid();
    if (!uid || !window.fbDb) return { ok: false, reason: 'Sin sesión activa en la nube.' };
    window.fbSyncStatus = 'syncing';
    try {
      const appState = readAppState();
      const authSt = readAuthState();
      const aiEncoded = getEncodedLocalAIConfig(uid);
      const payload = {
        ...(appState ? { state: appState } : {}),
        ...(authSt ? {
          authMeta: {
            initialized: Boolean(authSt.initialized),
            ownerName: authSt.ownerName || 'Elías',
            pinHash: authSt.pinHash || '',
            employeePinHash: authSt.employeePinHash || '',
            requireBiometricOnOpen: true,
            passkey: authSt.passkey || null,
          },
        } : {}),
        ...(aiEncoded ? { aiConfig: aiEncoded } : {}),
        updatedAt: new Date().toISOString(),
      };
      await window.fbDb.collection('users').doc(uid).collection('ledger').doc('state').set(payload, { merge: true });
      window.fbSyncStatus = 'synced';
      window.fbLastError = '';
      return { ok: true };
    } catch (err) {
      window.fbSyncStatus = 'error';
      window.fbLastError = formatFirebaseError(err);
      return { ok: false, reason: window.fbLastError };
    }
  }

  function scheduleFirebasePush() {
    if (isApplyingRemote || !getFirebaseUid() || !window.fbDb) return;
    clearTimeout(fbSyncTimer);
    fbSyncTimer = setTimeout(() => { pushStateToFirebase(); }, 1100);
  }

  async function pullStateFromFirebase() {
    const uid = getFirebaseUid();
    if (!uid || !window.fbDb) return { ok: false, reason: 'Sin sesión activa en la nube.' };
    window.fbSyncStatus = 'syncing';
    try {
      const snap = await window.fbDb.collection('users').doc(uid).collection('ledger').doc('state').get();
      if (!snap.exists) {
        window.fbSyncStatus = 'synced';
        window.fbLastError = '';
        return { ok: true, empty: true };
      }
      applyRemotePayload(snap.data() || {}, uid);
      return { ok: true };
    } catch (err) {
      window.fbSyncStatus = 'error';
      window.fbLastError = formatFirebaseError(err);
      return { ok: false, reason: window.fbLastError };
    }
  }

  async function syncInvoiceMetaAndStorage(record) {
    const uid = getFirebaseUid();
    if (!uid || !window.fbDb || !record) return;
    try {
      const metaDoc = {
        id: record.id,
        supplier: record.supplier,
        supplierKey: record.supplierKey,
        docType: record.docType,
        docDate: record.docDate,
        monthKey: record.monthKey,
        invoiceNumber: record.invoiceNumber || '',
        totalAmount: record.totalAmount ?? null,
        linkedBatchId: record.linkedBatchId || null,
        notes: record.notes || '',
        fileName: record.fileName || 'factura.jpg',
        sizeBytes: record.sizeBytes || 0,
        width: record.width || 0,
        height: record.height || 0,
        createdAt: record.createdAt || new Date().toISOString(),
        aiStatus: record.aiStatus || 'manual',
        extractedItems: record.extractedItems || [],
        storageMode: 'local-indexeddb',
        updatedAt: new Date().toISOString(),
      };
      await window.fbDb.collection('users').doc(uid).collection('invoices').doc(record.id).set(metaDoc, { merge: true });
    } catch (err) {
      console.warn('Error sincronizando metadatos de factura en Firestore:', err);
      window.fbLastError = formatFirebaseError(err);
    }
  }

  async function registerIOSPushToken(vapidKey, notifyUser = false) {
    if (!vapidKey) {
      window.fbPushStatus = 'error';
      window.fbPushError = 'Falta configurar la VAPID Key.';
      if (notifyUser && typeof window.showToast === 'function') window.showToast(window.fbPushError, 'error');
      return null;
    }
    if (!window.fbApp || !window.fbDb || typeof firebase.messaging !== 'function') {
      window.fbPushStatus = 'unsupported';
      window.fbPushError = 'Firebase Messaging no está disponible en este navegador.';
      if (notifyUser && typeof window.showToast === 'function') window.showToast(window.fbPushError, 'error');
      return null;
    }
    if (!('Notification' in window) || !('serviceWorker' in navigator) || !window.isSecureContext) {
      window.fbPushStatus = 'unsupported';
      window.fbPushError = 'Las notificaciones Push requieren HTTPS y PWA instalada en el teléfono.';
      if (notifyUser && typeof window.showToast === 'function') window.showToast(window.fbPushError, 'info');
      return null;
    }
    try {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') {
        window.fbPushStatus = 'denied';
        window.fbPushError = 'Permiso de notificaciones denegado en el teléfono.';
        if (notifyUser && typeof window.showToast === 'function') window.showToast(window.fbPushError, 'error');
        return null;
      }
      const reg = await navigator.serviceWorker.register('./firebase-messaging-sw.js');
      const messaging = firebase.messaging();
      const token = await messaging.getToken({ vapidKey, serviceWorkerRegistration: reg });
      if (!token) throw new Error('No se obtuvo token de notificaciones Push.');
      await window.fbDb.collection('users').doc(getFirebaseUid()).collection('fcmTokens').doc(token).set({
        token,
        platform: /iP(hone|ad|od)/.test(navigator.userAgent) ? 'ios' : 'web',
        updatedAt: new Date().toISOString(),
      }, { merge: true });
      window.fbPushStatus = 'active';
      window.fbPushError = '';
      if (notifyUser && typeof window.showToast === 'function') window.showToast('Notificaciones Push activadas en este dispositivo');
      return token;
    } catch (err) {
      window.fbPushStatus = 'error';
      window.fbPushError = formatFirebaseError(err);
      if (notifyUser && typeof window.showToast === 'function') window.showToast(`Push: ${window.fbPushError}`, 'error');
      return null;
    }
  }

  function getFirestoreRulesSnippet() {
    return `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /users/{uid}/{document=**} {
      allow read, write: if request.auth != null && request.auth.uid == uid;
    }
  }
}`;
  }

  document.addEventListener('submit', ev => {
    if (ev.target && ev.target.id === 'form-ai-settings') {
      setTimeout(() => { pushStateToFirebase(); }, 180);
    }
  }, true);

  document.addEventListener('DOMContentLoaded', applyAdminVisibility);

  window.isAdminMode = isAdminMode;
  window.applyAdminVisibility = applyAdminVisibility;
  window.loadFirebaseConfig = loadFirebaseConfig;
  window.saveFirebaseConfig = saveFirebaseConfig;
  window.hasValidFirebaseConfig = hasValidFirebaseConfig;
  window.formatFirebaseError = formatFirebaseError;
  window.initFirebaseAndAuth = initFirebaseAndAuth;
  window.signInCloudWithGoogle = signInCloudWithGoogle;
  window.getFirebaseUid = getFirebaseUid;
  window.pushStateToFirebase = pushStateToFirebase;
  window.scheduleFirebasePush = scheduleFirebasePush;
  window.pullStateFromFirebase = pullStateFromFirebase;
  window.syncInvoiceMetaAndStorage = syncInvoiceMetaAndStorage;
  window.registerIOSPushToken = registerIOSPushToken;
  window.getFirestoreRulesSnippet = getFirestoreRulesSnippet;
  window.startRealtimeSync = startRealtimeSync;
  window.stopRealtimeSync = stopRealtimeSync;
})();
