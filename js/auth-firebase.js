/* EliOS — Módulo limpio de Auth + Sincronización en Tiempo Real + AI Config (elios-21d44)
 * Única fuente de verdad para Firebase Auth, Firestore onSnapshot, AI Config y visibilidad Admin.
 */
(() => {
  const FB_CFG_KEY = 'elios_firebase_config_v1';
  const AI_CFG_KEY = 'elios_ai_config_v1';
  const AI_DIRTY_KEY = 'elios_ai_dirty_v1';
  const ADMIN_SESSION_KEY = 'elios_admin_session_v1';
  const PUBLIC_AI_SALT = 'elios-21d44-public-v1';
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
  let authReadyResolved = false;
  let authReadyResolveFn = null;
  const authReadyPromise = new Promise(resolve => { authReadyResolveFn = resolve; });

  window.fbApp = window.fbApp || null;
  window.fbAuth = window.fbAuth || null;
  window.fbDb = window.fbDb || null;
  window.fbStorage = null;
  window.fbUser = window.fbUser || null;
  window.fbSyncStatus = window.fbSyncStatus || 'local';
  window.fbLastError = window.fbLastError || '';
  window.fbPushStatus = window.fbPushStatus || 'idle';
  window.fbPushError = window.fbPushError || '';
  window.__eliosAuthPopupActive = false;

  /* --- Puente seguro con app.js --- */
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

  /* --- Ofuscación ligera por UID para sincronizar la API Key en Firestore --- */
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

  function readLocalAIConfigRaw() {
    try {
      const raw = localStorage.getItem(AI_CFG_KEY);
      if (!raw) return null;
      const cfg = JSON.parse(raw);
      return cfg && typeof cfg === 'object' ? cfg : null;
    } catch {
      return null;
    }
  }

  function getEncodedLocalAIConfig(uid) {
    const cfg = readLocalAIConfigRaw();
    if (!cfg || !uid) return null;
    if (!cfg.apiKey && !cfg.proxyUrl) return null;
    return {
      provider: cfg.provider || 'gemini',
      model: cfg.model || 'gemini-3.8-flash',
      fallbackModel: cfg.fallbackModel || 'gemini-3.5-flash-lite',
      autoScan: cfg.autoScan !== false,
      updatedAt: Number(cfg.updatedAt) || Date.now(),
      encKey: cfg.apiKey ? obfuscateWithUid(cfg.apiKey, uid) : '',
      encProxy: cfg.proxyUrl ? obfuscateWithUid(cfg.proxyUrl, uid) : '',
    };
  }

  function applyRemoteAIConfig(remoteAi, uid) {
    if (!remoteAi || typeof remoteAi !== 'object' || !uid) return;
    try {
      const apiKey = remoteAi.encKey ? deobfuscateWithUid(remoteAi.encKey, uid) : '';
      const proxyUrl = remoteAi.encProxy ? deobfuscateWithUid(remoteAi.encProxy, uid) : '';
      // Nunca sobrescribir una clave local válida con una clave remota vacía
      if (!apiKey && !proxyUrl) return;

      const localCfg = readLocalAIConfigRaw();
      const isDirty = localStorage.getItem(AI_DIRTY_KEY) === '1';
      if (isDirty && localCfg && (localCfg.apiKey || localCfg.proxyUrl)) {
        // El usuario guardó una clave local más reciente sin subir aún; preservarla y subirla
        return;
      }

      const nextCfg = {
        provider: remoteAi.provider || 'gemini',
        apiKey,
        proxyUrl,
        model: remoteAi.model || 'gemini-3.8-flash',
        fallbackModel: remoteAi.fallbackModel || 'gemini-3.5-flash-lite',
        autoScan: remoteAi.autoScan !== false,
        updatedAt: Number(remoteAi.updatedAt) || Date.now(),
      };
      localStorage.setItem(AI_CFG_KEY, JSON.stringify(nextCfg));
      if (typeof window.__eliosSaveAIConfigIDB === 'function') {
        window.__eliosSaveAIConfigIDB(nextCfg);
      }
    } catch (err) {
      console.warn('No se pudo aplicar aiConfig remoto:', err);
    }
  }

  async function pushPublicAIConfig() {
    if (!window.fbUser || !window.fbDb) return { ok: false };
    const email = String(window.fbUser.email || '').trim().toLowerCase();
    if (!ADMIN_EMAILS.includes(email)) return { ok: false };
    const encoded = getEncodedLocalAIConfig(PUBLIC_AI_SALT);
    if (!encoded) return { ok: false };
    try {
      await window.fbDb.collection('config').doc('public').set({
        aiConfig: encoded,
        updatedAt: new Date().toISOString(),
      }, { merge: true });
      return { ok: true };
    } catch (err) {
      console.warn('No se pudo publicar config/public en Firestore:', err);
      return { ok: false, reason: formatFirebaseError(err) };
    }
  }

  async function pullPublicAIConfig() {
    if (!window.fbDb) return { ok: false };
    try {
      const snap = await window.fbDb.collection('config').doc('public').get();
      if (!snap.exists) return { ok: true, empty: true };
      const data = snap.data() || {};
      if (data.aiConfig) {
        applyRemoteAIConfig(data.aiConfig, PUBLIC_AI_SALT);
        if (isSessionAuthenticated() && window.__eliosBridge && typeof window.__eliosBridge.render === 'function') {
          window.__eliosBridge.render({ noReveal: true });
        }
        return { ok: true, applied: true };
      }
      return { ok: true, empty: true };
    } catch (err) {
      console.warn('No se pudo leer config/public:', err);
      return { ok: false, reason: formatFirebaseError(err) };
    }
  }

  async function syncAIConfigToCloud() {
    try { localStorage.setItem(AI_DIRTY_KEY, '1'); } catch {}
    if (window.fbUser && window.fbDb) {
      const [res, pubRes] = await Promise.all([
        pushStateToFirebase(),
        pushPublicAIConfig(),
      ]);
      if ((res && res.ok) || (pubRes && pubRes.ok)) {
        try { localStorage.removeItem(AI_DIRTY_KEY); } catch {}
        return { ok: true, cloud: true, publicSynced: Boolean(pubRes && pubRes.ok) };
      }
      return { ok: false, cloud: false, reason: (res && res.reason) || (pubRes && pubRes.reason) || 'Error subiendo a Firestore' };
    }
    return { ok: true, cloud: false, reason: 'Guardada localmente (pendiente de subir al iniciar sesión en Firebase)' };
  }

  function setAdminSession(active) {
    try {
      if (active) sessionStorage.setItem(ADMIN_SESSION_KEY, '1');
      else sessionStorage.removeItem(ADMIN_SESSION_KEY);
    } catch {}
    applyAdminVisibility();
  }

  function isAdminMode() {
    try {
      if (sessionStorage.getItem(ADMIN_SESSION_KEY) === '1') return true;
      const params = new URLSearchParams(window.location.search);
      if (params.get('admin') === '1') return true;
      const email = String((window.fbUser && window.fbUser.email) || '').trim().toLowerCase();
      return Boolean(email && ADMIN_EMAILS.includes(email));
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
    if (code === 'auth/popup-closed-by-user') return 'Cerraste la ventana de Google antes de completar el inicio de sesión.';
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
          lockTimeoutMinutes: typeof data.authMeta.lockTimeoutMinutes === 'number'
            ? data.authMeta.lockTimeoutMinutes
            : (typeof curAuth.lockTimeoutMinutes === 'number' ? curAuth.lockTimeoutMinutes : 1),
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
    if (!uid || !window.fbDb || !window.fbUser) return;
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
    try {
      await window.fbAuth.setPersistence(firebase.auth.Auth.Persistence.LOCAL);
    } catch (e) {
      console.warn('Persistencia LOCAL limitada por el navegador:', e);
    }

    if (!window._eliosAuthObserverBound) {
      window._eliosAuthObserverBound = true;
      window.fbAuth.onAuthStateChanged(async user => {
        window.fbUser = user || null;
        if (!authReadyResolved) {
          authReadyResolved = true;
          if (authReadyResolveFn) authReadyResolveFn(window.fbUser);
        }
        applyAdminVisibility();
        if (user) {
          const cur = loadFirebaseConfig();
          if (cur.uid !== user.uid || cur.email !== (user.email || '')) {
            saveFirebaseConfig({ ...cur, email: user.email || cur.email, uid: user.uid });
          }
          const isAiDirty = localStorage.getItem(AI_DIRTY_KEY) === '1';
          if (isAiDirty) {
            const p = await pushStateToFirebase();
            if (p && p.ok) { try { localStorage.removeItem(AI_DIRTY_KEY); } catch {} }
          }
          await pullStateFromFirebase();
          startRealtimeSync();
        } else {
          stopRealtimeSync();
          window.fbSyncStatus = 'local';
        }
      });
    }

    if (!window._eliosPublicAiPulled) {
      window._eliosPublicAiPulled = true;
      pullPublicAIConfig();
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
      } else {
        // Esperar brevemente a que Firebase restaure la sesión persistente (Persistence.LOCAL)
        const restored = window.fbAuth.currentUser || await Promise.race([
          authReadyPromise,
          new Promise(resolve => setTimeout(() => resolve(window.fbAuth.currentUser || null), 2200)),
        ]);
        if (restored) {
          window.fbUser = restored;
        } else {
          window.fbUser = null;
          window.fbSyncStatus = 'local';
          window.fbLastError = '';
          applyAdminVisibility();
          return { ok: false, needsAuth: true, reason: 'Sin sesión activa en la nube.' };
        }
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
    window.__eliosAuthPopupActive = true;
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
      setTimeout(() => { window.__eliosAuthPopupActive = false; }, 600);
    }
  }

  async function signOutCloud() {
    stopRealtimeSync();
    try {
      if (window.fbAuth) await window.fbAuth.signOut();
    } catch (e) {}
    window.fbUser = null;
    window.fbSyncStatus = 'local';
    window.fbLastError = '';
    setAdminSession(false);
    return { ok: true };
  }

  function getFirebaseUid() {
    if (window.fbUser && window.fbUser.uid) return window.fbUser.uid;
    return '';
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
            lockTimeoutMinutes: typeof authSt.lockTimeoutMinutes === 'number' ? authSt.lockTimeoutMinutes : 1,
            passkey: authSt.passkey || null,
          },
        } : {}),
        ...(aiEncoded ? { aiConfig: aiEncoded } : {}),
        updatedAt: new Date().toISOString(),
      };
      await window.fbDb.collection('users').doc(uid).collection('ledger').doc('state').set(payload, { merge: true });
      try { localStorage.removeItem(AI_DIRTY_KEY); } catch {}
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
      const uid = getFirebaseUid();
      if (uid) {
        await window.fbDb.collection('users').doc(uid).collection('fcmTokens').doc(token).set({
          token,
          platform: /iP(hone|ad|od)/.test(navigator.userAgent) ? 'ios' : 'web',
          updatedAt: new Date().toISOString(),
        }, { merge: true });
      }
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
    match /config/public {
      allow read: if true;
      allow write: if request.auth != null && request.auth.token.email == 'aniello4652005@gmail.com';
    }
    match /users/{uid}/{document=**} {
      allow read, write: if request.auth != null && request.auth.uid == uid;
    }
  }
}`;
  }

  document.addEventListener('DOMContentLoaded', applyAdminVisibility);

  window.isAdminMode = isAdminMode;
  window.setAdminSession = setAdminSession;
  window.applyAdminVisibility = applyAdminVisibility;
  window.syncAIConfigToCloud = syncAIConfigToCloud;
  window.pullPublicAIConfig = pullPublicAIConfig;
  window.loadFirebaseConfig = loadFirebaseConfig;
  window.saveFirebaseConfig = saveFirebaseConfig;
  window.hasValidFirebaseConfig = hasValidFirebaseConfig;
  window.formatFirebaseError = formatFirebaseError;
  window.initFirebaseAndAuth = initFirebaseAndAuth;
  window.signInCloudWithGoogle = signInCloudWithGoogle;
  window.signOutCloud = signOutCloud;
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
