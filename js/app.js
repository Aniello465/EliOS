/* ==========================================================================
       0. PWA BOOTSTRAP (INLINE SVG ICON, MANIFEST BLOB, INSTALL PROMPT)
       ========================================================================== */
    let deferredInstallPrompt = null;
    const isStandalonePWA = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;

    function setupPWA() {
      const svgIcon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="112" fill="#07111C"/><rect x="36" y="36" width="440" height="440" rx="88" fill="#0F1C2B" stroke="#38BDF8" stroke-width="18"/><path d="M148 148H364V202H208V230H332V280H208V310H364V364H148V148Z" fill="#38BDF8"/><circle cx="358" cy="256" r="28" fill="#10B981"/></svg>`;
      const iconDataUrl = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgIcon);

      const fav = document.getElementById('pwa-favicon');
      const apple = document.getElementById('pwa-apple-icon');
      if (fav) fav.href = iconDataUrl;
      if (apple) apple.href = iconDataUrl;

      const manifest = {
        name: 'EliOS — Control Financiero',
        short_name: 'EliOS',
        description: 'Control financiero, inventario en tránsito y cobros en USD.',
        start_url: window.location.origin + window.location.pathname,
        display: 'standalone',
        background_color: '#07111C',
        theme_color: '#07111C',
        orientation: 'portrait-primary',
        icons: [
          { src: iconDataUrl, sizes: '192x192', type: 'image/svg+xml', purpose: 'any maskable' },
          { src: iconDataUrl, sizes: '512x512', type: 'image/svg+xml', purpose: 'any maskable' },
        ],
      };

      try {
        const blob = new Blob([JSON.stringify(manifest)], { type: 'application/manifest+json' });
        const manifestUrl = URL.createObjectURL(blob);
        const link = document.getElementById('pwa-manifest');
        if (link) link.href = manifestUrl;
      } catch (e) {
        console.warn('Manifest blob no soportado en este entorno:', e);
      }

      window.addEventListener('beforeinstallprompt', e => {
        e.preventDefault();
        deferredInstallPrompt = e;
      });

      window.addEventListener('appinstalled', () => {
        deferredInstallPrompt = null;
        showToast('EliOS instalada correctamente');
      });
    }

    async function handleInstallAction() {
      if (deferredInstallPrompt) {
        deferredInstallPrompt.prompt();
        const choice = await deferredInstallPrompt.userChoice;
        if (choice.outcome === 'accepted') {
          deferredInstallPrompt = null;
          showToast('Instalando EliOS...');
        }
        return;
      }
      openPWAGuideModal();
    }

    /* ==========================================================================
       1. STATE & STORAGE (Preserves hardware_ledger_v2)
       ========================================================================== */
    const STORAGE_KEY = 'hardware_ledger_v2';

    let uiState = {
      currentView: 'balance',      // 'balance' | 'inventario' | 'ventas' | 'clientes' | 'cierres'
      invTab: 'lotes',             // 'lotes' | 'archivo'
      salesTab: 'ventas',          // 'ventas' | 'precios'
      archiveDocType: 'todos',     // 'todos' | 'Mercancía Neta' | 'Courier / Envío' | 'Operativo EE. UU.' | 'Operativo VZLA' | 'Otro'
      archiveSupplier: 'todos',
      archiveMonth: 'todos',
      archiveSearch: '',
      archiveFiltersOpen: false,
      balanceFilter: 'todos',      // 'todos' | 'ventas' | 'gastos'
      balanceFiltersOpen: false,   // Collapsible advanced filters drawer
      alertsExpanded: false,       // Collapsible compact alerts banner (clean by default)
      balanceCategory: 'todas',
      balanceDateFrom: '',
      balanceDateTo: '',
      balanceSearch: '',
      salesStatus: 'todas',        // 'todas' | 'pendientes' | 'vencidas' | 'pagadas'
      salesSearch: '',
      clientsSearch: '',
      clientsSort: 'revenue',      // 'revenue' | 'debt' | 'units' | 'alpha'
      closureMode: 'mensual',      // 'mensual' | 'trimestral' | 'anual' | 'todo'
      closurePeriod: '2026-12',
    };

    let state = null;
    let chartInstances = { bar: null, doughnut: null };

    function getDefaultSettings() {
      return {
        businessName: 'EliOS',
        businessTagline: 'Importación y despacho de consolas y accesorios',
        businessPhone: '',
        businessCity: '',
        deliveryFooter: 'Garantía y observaciones según acuerdo comercial. Gracias por su compra.',
        nextDeliveryNoteSeq: 1,
      };
    }

    function getEmptyData() {
      return {
        products: [
          { id: 'prod_ps5_disc', name: 'PS5 Slim Disco', category: 'Consola', basePrice: 520, stockAvailable: 0, stockTransit: 0 },
          { id: 'prod_ps5_dig', name: 'PS5 Slim Digital', category: 'Consola', basePrice: 460, stockAvailable: 0, stockTransit: 0 },
          { id: 'prod_ps4_slim', name: 'PS4 Slim 1TB', category: 'Consola', basePrice: 220, stockAvailable: 0, stockTransit: 0 },
          { id: 'prod_ds5', name: 'Control DualSense', category: 'Control', basePrice: 70, stockAvailable: 0, stockTransit: 0 },
          { id: 'prod_ds4', name: 'Control DualShock 4', category: 'Control', basePrice: 38, stockAvailable: 0, stockTransit: 0 },
          { id: 'prod_cable', name: 'Cable HDMI 2.1 / USB-C', category: 'Accesorio', basePrice: 15, stockAvailable: 0, stockTransit: 0 },
        ],
        clients: [],
        batches: [],
        sales: [],
        expenses: [],
        activeTrip: null,
        settings: getDefaultSettings(),
      };
    }

    function formatDeliveryNoteCode(seq) {
      const n = Math.max(1, parseInt(seq, 10) || 1);
      return `NE-${String(n).padStart(4, '0')}`;
    }

    function ensureSettings(data) {
      if (!data) return false;
      const defaults = getDefaultSettings();
      let changed = false;
      if (!data.settings || typeof data.settings !== 'object') {
        data.settings = { ...defaults };
        changed = true;
      } else {
        Object.keys(defaults).forEach(k => {
          if (data.settings[k] === undefined || data.settings[k] === null) {
            data.settings[k] = defaults[k];
            changed = true;
          }
        });
      }
      // Guarantee nextDeliveryNoteSeq stays strictly ahead of any existing NE-XXXX code
      let maxSeq = 0;
      if (Array.isArray(data.sales)) {
        data.sales.forEach(s => {
          if (typeof s.deliveryNoteNumber === 'string') {
            const m = s.deliveryNoteNumber.match(/^NE-(\d+)$/i);
            if (m) {
              const num = parseInt(m[1], 10);
              if (!Number.isNaN(num) && num > maxSeq) maxSeq = num;
            }
          }
        });
      }
      const curSeq = Math.max(1, parseInt(data.settings.nextDeliveryNoteSeq, 10) || 1);
      if (curSeq <= maxSeq) {
        data.settings.nextDeliveryNoteSeq = maxSeq + 1;
        changed = true;
      } else {
        data.settings.nextDeliveryNoteSeq = curSeq;
      }
      if (data.activeTrip === undefined) {
        data.activeTrip = null;
        changed = true;
      }
      if (data.activeTrip && (!data.activeTrip.batchId || !Array.isArray(data.batches) || !data.batches.some(b => b.id === data.activeTrip.batchId))) {
        data.activeTrip = null;
        changed = true;
      }
      return changed;
    }

    function ensureDeliveryNoteNumber(sale) {
      if (!sale) return '';
      ensureSettings(state);
      if (sale.deliveryNoteNumber && typeof sale.deliveryNoteNumber === 'string') {
        return sale.deliveryNoteNumber;
      }
      const seq = Math.max(1, parseInt(state.settings.nextDeliveryNoteSeq, 10) || 1);
      sale.deliveryNoteNumber = formatDeliveryNoteCode(seq);
      state.settings.nextDeliveryNoteSeq = seq + 1;
      saveState();
      return sale.deliveryNoteNumber;
    }

    function normalizeExpenseCategory(cat) {
      if (cat === 'Compra EE. UU.' || cat === 'Mercancía Neta') return 'Mercancía Neta';
      if (cat === 'Aduana / Envío' || cat === 'Operativo EE. UU.') return 'Operativo EE. UU.';
      if (cat === 'Operativo Local' || cat === 'Operativo VZLA') return 'Operativo VZLA';
      return 'Operativo EE. UU.';
    }

    function migrateLegacyExpenses(data) {
      if (!data || !Array.isArray(data.expenses)) return false;
      let changed = false;
      data.expenses.forEach(exp => {
        const normalized = normalizeExpenseCategory(exp.category);
        if (exp.category !== normalized) {
          exp.category = normalized;
          changed = true;
        }
      });
      return changed;
    }

    function loadState() {
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && Array.isArray(parsed.products) && Array.isArray(parsed.clients)) {
            state = parsed;
            const m1 = migrateLegacyExpenses(state);
            const m2 = ensureSettings(state);
            if (m1 || m2) saveState({ skipCloudPush: true });
            return;
          }
        }
      } catch (err) {
        console.error('Error leyendo localStorage:', err);
      }
      state = getEmptyData();
      saveState({ skipCloudPush: true });
    }

    function saveState(opts = {}) {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      } catch (err) {
        console.error('Error guardando en localStorage:', err);
        showToast('No se pudo guardar en almacenamiento local', 'error');
      }
      if (!(opts && opts.skipCloudPush) && typeof scheduleFirebasePush === 'function') {
        scheduleFirebasePush();
      }
    }

    /* ==========================================================================
       1.5 INVOICE ARCHIVE STORAGE (PHASE 9A — INDEXEDDB + IMAGE COMPRESSION)
       ========================================================================== */
    const INVOICES_DB_NAME = 'elios_invoices_db';
    const INVOICES_DB_VERSION = 1;
    const INVOICES_STORE = 'invoices';
    const INVOICE_DOC_TYPES = ['Mercancía Neta', 'Courier / Envío', 'Operativo EE. UU.', 'Operativo VZLA', 'Otro'];

    let invoicesDBPromise = null;
    let invoiceCache = [];
    let invoicesLoaded = false;
    let invoicesError = null;
    let invoiceObjectUrls = new Map();
    const CAM_PENDING_KEY = 'elios_cam_pending_v1';
    const UI_NAV_KEY = 'elios_ui_nav_v1';
    let pendingInvoicePickHandler = null;
    let pendingInvoiceMeta = null;
    let invoiceChangeFired = false;
    let invoiceProcessingActive = false;
    let invoiceCameraReturnWarning = null;
    let liveCameraStream = null;
    let liveCameraCallback = null;
    let highlightBatchId = null;
    let archivePreviewBlobUrl = null;
    let camReturnTimer = null;

    function persistNavState() {
      try {
        sessionStorage.setItem(UI_NAV_KEY, JSON.stringify({
          currentView: uiState.currentView,
          invTab: uiState.invTab,
          salesTab: uiState.salesTab,
        }));
      } catch (e) {}
    }

    function restoreNavState() {
      try {
        const raw = sessionStorage.getItem(UI_NAV_KEY);
        if (!raw) return;
        const saved = JSON.parse(raw);
        if (saved && ['balance', 'inventario', 'ventas', 'clientes', 'cierres'].includes(saved.currentView)) {
          uiState.currentView = saved.currentView;
        }
        if (saved && ['lotes', 'archivo'].includes(saved.invTab)) {
          uiState.invTab = saved.invTab;
        }
        if (saved && ['ventas', 'precios'].includes(saved.salesTab)) {
          uiState.salesTab = saved.salesTab;
        }
      } catch (e) {}
    }

    function markCameraIntentStarted(meta = null) {
      invoiceChangeFired = false;
      invoiceCameraReturnWarning = null;
      pendingInvoiceMeta = meta || null;
      try {
        sessionStorage.setItem(CAM_PENDING_KEY, JSON.stringify({
          ts: Date.now(),
          view: uiState.currentView,
          tab: uiState.invTab,
          meta: meta || null,
        }));
      } catch (e) {}
    }

    function clearCameraIntentFlag() {
      try { sessionStorage.removeItem(CAM_PENDING_KEY); } catch (e) {}
      if (camReturnTimer) { clearTimeout(camReturnTimer); camReturnTimer = null; }
    }

    function setInvoiceProcessing(visible, title = 'Procesando foto...', sub = 'Optimizando imagen para guardarla en el teléfono') {
      invoiceProcessingActive = Boolean(visible);
      const ov = document.getElementById('invoice-processing-overlay');
      if (!ov) return;
      const tEl = document.getElementById('inv-proc-title');
      const sEl = document.getElementById('inv-proc-sub');
      if (tEl) tEl.textContent = title;
      if (sEl) sEl.textContent = sub;
      ov.classList.toggle('is-visible', invoiceProcessingActive);
    }

    function canUseLiveCamera() {
      return Boolean(
        window.isSecureContext &&
        navigator.mediaDevices &&
        typeof navigator.mediaDevices.getUserMedia === 'function'
      );
    }

    function stopLiveCamera() {
      if (liveCameraStream) {
        try {
          liveCameraStream.getTracks().forEach(t => t.stop());
        } catch (e) {}
        liveCameraStream = null;
      }
      const video = document.getElementById('live-camera-video');
      if (video) {
        try { video.pause(); } catch (e) {}
        video.srcObject = null;
      }
      const ov = document.getElementById('live-camera-overlay');
      if (ov) ov.classList.remove('is-visible');
    }

    async function openLiveCameraModal(onCaptured, meta = null) {
      liveCameraCallback = onCaptured;
      pendingInvoicePickHandler = onCaptured;
      pendingInvoiceMeta = meta || null;
      invoiceCameraReturnWarning = null;

      const ov = document.getElementById('live-camera-overlay');
      const video = document.getElementById('live-camera-video');
      const statusBox = document.getElementById('live-camera-status');
      const snapBtn = document.getElementById('btn-live-cam-snap');
      if (!ov || !video) {
        triggerInvoiceFilePicker('camera', onCaptured, meta);
        return;
      }

      if (statusBox) { statusBox.classList.add('hidden'); statusBox.textContent = ''; }
      if (snapBtn) snapBtn.disabled = true;
      ov.classList.add('is-visible');
      lucide.createIcons({ nodes: [ov] });

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1920 },
            height: { ideal: 1440 },
          },
          audio: false,
        });
        liveCameraStream = stream;
        video.srcObject = stream;
        await video.play();
        if (snapBtn) snapBtn.disabled = false;
      } catch (err) {
        console.warn('getUserMedia no disponible o denegado:', err);
        if (statusBox) {
          statusBox.textContent = 'No se pudo abrir la cámara en vivo aquí. Toca "Nativa" abajo para usar la cámara del teléfono o "Galería".';
          statusBox.classList.remove('hidden');
        }
        showToast('Usa "Nativa" o "Galería" para elegir la foto', 'info');
      }
    }

    async function captureFromLiveCamera() {
      const video = document.getElementById('live-camera-video');
      if (!video || !liveCameraStream || !video.videoWidth || !video.videoHeight) {
        showToast('Esperando imagen de la cámara...', 'info');
        return;
      }
      const cb = liveCameraCallback;
      setInvoiceProcessing(true, 'Capturando factura...', 'Comprimiendo foto para guardarla localmente');
      try {
        const srcW = video.videoWidth;
        const srcH = video.videoHeight;
        const maxMain = 1400;
        const mainScale = Math.min(1, maxMain / Math.max(srcW, srcH));
        const mainW = Math.max(1, Math.round(srcW * mainScale));
        const mainH = Math.max(1, Math.round(srcH * mainScale));
        const mainCanvas = document.createElement('canvas');
        mainCanvas.width = mainW;
        mainCanvas.height = mainH;
        const mCtx = mainCanvas.getContext('2d');
        mCtx.fillStyle = '#FFFFFF';
        mCtx.fillRect(0, 0, mainW, mainH);
        mCtx.drawImage(video, 0, 0, mainW, mainH);
        const imageBlob = await canvasToJpegBlobWithTimeout(mainCanvas, 0.80);

        const maxThumb = 220;
        const thumbScale = Math.min(1, maxThumb / Math.max(srcW, srcH));
        const thumbW = Math.max(1, Math.round(srcW * thumbScale));
        const thumbH = Math.max(1, Math.round(srcH * thumbScale));
        const thumbCanvas = document.createElement('canvas');
        thumbCanvas.width = thumbW;
        thumbCanvas.height = thumbH;
        const tCtx = thumbCanvas.getContext('2d');
        tCtx.fillStyle = '#FFFFFF';
        tCtx.fillRect(0, 0, thumbW, thumbH);
        tCtx.drawImage(mainCanvas, 0, 0, thumbW, thumbH);
        const thumbDataUrl = thumbCanvas.toDataURL('image/jpeg', 0.62);

        stopLiveCamera();
        clearCameraIntentFlag();
        invoiceCameraReturnWarning = null;

        const compressed = {
          imageBlob,
          imageDataUrl: null,
          thumbDataUrl,
          width: mainW,
          height: mainH,
          sizeBytes: imageBlob.size,
          originalSizeBytes: imageBlob.size,
          mimeType: 'image/jpeg',
          fileName: `factura-${todayISO()}-${Date.now().toString(36)}.jpg`,
        };
        await processCapturedInvoice(compressed, cb);
      } catch (err) {
        console.error('Error capturando foto:', err);
        showToast('No se pudo capturar la foto. Intenta con "Nativa" o "Galería".', 'error');
      } finally {
        setInvoiceProcessing(false);
      }
    }

    function normalizeSupplierKey(name) {
      return String(name || '')
        .trim()
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/\s+/g, ' ');
    }

    function formatBytes(bytes) {
      const b = Number(bytes) || 0;
      if (b < 1024) return `${b} B`;
      if (b < 1024 * 1024) return `${Math.round(b / 1024)} KB`;
      return `${(b / (1024 * 1024)).toFixed(2)} MB`;
    }

    function getArchiveTotalBytes() {
      return invoiceCache.reduce((sum, inv) => sum + (Number(inv.sizeBytes) || 0), 0);
    }

    function getKnownSuppliers() {
      const map = new Map();
      state.batches.forEach(b => {
        const name = (b.supplier || '').trim();
        if (!name) return;
        const key = normalizeSupplierKey(name);
        if (key && !map.has(key)) map.set(key, name);
      });
      invoiceCache.forEach(inv => {
        const name = (inv.supplier || '').trim();
        if (!name) return;
        const key = normalizeSupplierKey(name);
        if (key && !map.has(key)) map.set(key, name);
      });
      return Array.from(map.values()).slice(0, 12);
    }

    function openInvoicesDB() {
      if (invoicesDBPromise) return invoicesDBPromise;
      invoicesDBPromise = new Promise((resolve, reject) => {
        if (typeof indexedDB === 'undefined') {
          reject(new Error('IndexedDB no disponible en este navegador'));
          return;
        }
        const req = indexedDB.open(INVOICES_DB_NAME, INVOICES_DB_VERSION);
        req.onupgradeneeded = ev => {
          const db = ev.target.result;
          if (!db.objectStoreNames.contains(INVOICES_STORE)) {
            const store = db.createObjectStore(INVOICES_STORE, { keyPath: 'id' });
            store.createIndex('supplierKey', 'supplierKey', { unique: false });
            store.createIndex('docType', 'docType', { unique: false });
            store.createIndex('docDate', 'docDate', { unique: false });
            store.createIndex('monthKey', 'monthKey', { unique: false });
            store.createIndex('linkedBatchId', 'linkedBatchId', { unique: false });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => {
          invoicesDBPromise = null;
          reject(req.error || new Error('No se pudo abrir el almacenamiento local de facturas'));
        };
      });
      return invoicesDBPromise;
    }

    function sortInvoiceCache() {
      invoiceCache.sort((a, b) => {
        const cmp = (b.docDate || '').localeCompare(a.docDate || '');
        if (cmp !== 0) return cmp;
        return (b.createdAt || '').localeCompare(a.createdAt || '');
      });
    }

    async function loadInvoicesFromIDB(shouldRender = false) {
      try {
        const db = await openInvoicesDB();
        const records = await new Promise((resolve, reject) => {
          const tx = db.transaction(INVOICES_STORE, 'readonly');
          const store = tx.objectStore(INVOICES_STORE);
          const req = store.getAll();
          req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
          req.onerror = () => reject(req.error);
        });
        invoiceCache = records;
        sortInvoiceCache();
        invoicesLoaded = true;
        invoicesError = null;
      } catch (err) {
        console.error('Error cargando facturas de IndexedDB:', err);
        invoicesLoaded = true;
        invoicesError = err && err.message ? err.message : 'Almacenamiento local de fotos no disponible';
      }
      if (shouldRender && (uiState.currentView === 'inventario')) renderApp();
    }

    function blobToDataURL(blob) {
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(reader.error || new Error('Error convirtiendo imagen'));
        reader.readAsDataURL(blob);
      });
    }

    function dataURLToBlob(dataUrl) {
      const parts = String(dataUrl || '').split(',');
      const mimeMatch = parts[0].match(/:(.*?);/);
      const mime = mimeMatch ? mimeMatch[1] : 'image/jpeg';
      const bin = atob(parts[1] || '');
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return new Blob([bytes], { type: mime });
    }

    function revokeInvoiceObjectUrl(id) {
      const old = invoiceObjectUrls.get(id);
      if (old) {
        try { URL.revokeObjectURL(old); } catch (e) {}
        invoiceObjectUrls.delete(id);
      }
    }

    function revokeAllInvoiceObjectUrls() {
      invoiceObjectUrls.forEach(url => {
        try { URL.revokeObjectURL(url); } catch (e) {}
      });
      invoiceObjectUrls.clear();
    }

    const MAX_INVOICE_OBJECT_URLS = 6;
    function getInvoiceImageUrl(inv) {
      if (!inv) return '';
      if (inv.imageBlob instanceof Blob) {
        if (invoiceObjectUrls.has(inv.id)) {
          const existingUrl = invoiceObjectUrls.get(inv.id);
          invoiceObjectUrls.delete(inv.id);
          invoiceObjectUrls.set(inv.id, existingUrl);
          return existingUrl;
        }
        while (invoiceObjectUrls.size >= MAX_INVOICE_OBJECT_URLS) {
          const oldestKey = invoiceObjectUrls.keys().next().value;
          revokeInvoiceObjectUrl(oldestKey);
        }
        const createdUrl = URL.createObjectURL(inv.imageBlob);
        invoiceObjectUrls.set(inv.id, createdUrl);
        return createdUrl;
      }
      if (inv.imageDataUrl) return inv.imageDataUrl;
      return inv.thumbDataUrl || '';
    }

    function getInvoiceBlob(inv) {
      if (!inv) return null;
      if (inv.imageBlob instanceof Blob) return inv.imageBlob;
      if (inv.imageDataUrl) return dataURLToBlob(inv.imageDataUrl);
      if (inv.thumbDataUrl) return dataURLToBlob(inv.thumbDataUrl);
      return null;
    }

    async function idbPutInvoice(record) {
      const db = await openInvoicesDB();
      try {
        await new Promise((resolve, reject) => {
          const tx = db.transaction(INVOICES_STORE, 'readwrite');
          tx.objectStore(INVOICES_STORE).put(record);
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
          tx.onabort = () => reject(tx.error);
        });
      } catch (err) {
        // Fallback for WebViews/older Safari that reject storing Blob inside IndexedDB
        if (record.imageBlob instanceof Blob) {
          const fallbackUrl = record.imageDataUrl || await blobToDataURL(record.imageBlob);
          const safeRecord = { ...record, imageBlob: null, imageDataUrl: fallbackUrl };
          await new Promise((resolve, reject) => {
            const tx = db.transaction(INVOICES_STORE, 'readwrite');
            tx.objectStore(INVOICES_STORE).put(safeRecord);
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
          });
          record = safeRecord;
        } else {
          throw err;
        }
      }
      revokeInvoiceObjectUrl(record.id);
      const idx = invoiceCache.findIndex(x => x.id === record.id);
      if (idx >= 0) invoiceCache[idx] = record;
      else invoiceCache.unshift(record);
      sortInvoiceCache();
      invoicesError = null;
      if (typeof syncInvoiceMetaAndStorage === 'function') syncInvoiceMetaAndStorage(record);
      return record;
    }

    async function idbDeleteInvoice(id) {
      const db = await openInvoicesDB();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(INVOICES_STORE, 'readwrite');
        tx.objectStore(INVOICES_STORE).delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      revokeInvoiceObjectUrl(id);
      invoiceCache = invoiceCache.filter(x => x.id !== id);
    }

    async function idbClearInvoices() {
      revokeAllInvoiceObjectUrls();
      invoiceCache = [];
      try {
        const db = await openInvoicesDB();
        await new Promise((resolve, reject) => {
          const tx = db.transaction(INVOICES_STORE, 'readwrite');
          tx.objectStore(INVOICES_STORE).clear();
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        });
      } catch (err) {
        console.warn('No se pudo limpiar IndexedDB:', err);
      }
    }

    function getInvoicesForBatch(batch) {
      if (!batch) return [];
      const seen = new Set();
      const out = [];
      invoiceCache.forEach(inv => {
        if (inv.linkedBatchId === batch.id || (batch.linkedInvoiceId && inv.id === batch.linkedInvoiceId)) {
          if (!seen.has(inv.id)) {
            seen.add(inv.id);
            out.push(inv);
          }
        }
      });
      return out;
    }

    async function linkInvoiceToBatch(invoiceId, batchId) {
      if (!invoiceId || !batchId) return;
      const inv = invoiceCache.find(x => x.id === invoiceId);
      if (inv) {
        inv.linkedBatchId = batchId;
        try {
          await idbPutInvoice(inv);
        } catch (err) {
          console.warn('No se pudo actualizar vínculo de factura:', err);
        }
      }
      const batch = state.batches.find(b => b.id === batchId);
      if (batch && batch.linkedInvoiceId !== invoiceId) {
        batch.linkedInvoiceId = invoiceId;
        saveState();
      }
    }

    function withTimeout(promise, ms, errMsg) {
      let timer = null;
      const timeoutP = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(errMsg || 'Tiempo de espera agotado')), ms);
      });
      return Promise.race([promise, timeoutP]).finally(() => {
        if (timer) clearTimeout(timer);
      });
    }

    async function loadBitmapOrImage(file) {
      if (typeof createImageBitmap === 'function') {
        try {
          const bmp = await withTimeout(
            createImageBitmap(file, { imageOrientation: 'from-image' }),
            12000,
            'Decodificación lenta'
          );
          return { source: bmp, width: bmp.width, height: bmp.height, close: () => { try { bmp.close(); } catch (e) {} } };
        } catch (e) {
          try {
            const bmp = await withTimeout(createImageBitmap(file), 10000, 'Decodificación lenta');
            return { source: bmp, width: bmp.width, height: bmp.height, close: () => { try { bmp.close(); } catch (e2) {} } };
          } catch (e2) {
            // Fall through to HTMLImageElement via ObjectURL (low RAM)
          }
        }
      }

      // Low-RAM ObjectURL decode (avoids 15MB+ base64 spike on mobile)
      let tempObjUrl = null;
      try {
        tempObjUrl = URL.createObjectURL(file);
        const img = await withTimeout(new Promise((resolve, reject) => {
          const el = new Image();
          el.onload = () => resolve(el);
          el.onerror = () => reject(new Error('No se pudo leer la imagen con ObjectURL'));
          el.src = tempObjUrl;
        }), 12000, 'Tiempo agotado cargando foto');
        const urlToClose = tempObjUrl;
        tempObjUrl = null;
        return {
          source: img,
          width: img.naturalWidth || img.width,
          height: img.naturalHeight || img.height,
          close: () => { try { URL.revokeObjectURL(urlToClose); } catch (e) {} },
        };
      } catch (objErr) {
        if (tempObjUrl) { try { URL.revokeObjectURL(tempObjUrl); } catch (e) {} }
      }

      // Final fallback: FileReader DataURL
      const dataUrl = await blobToDataURL(file);
      const img = await withTimeout(new Promise((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('No se pudo decodificar la imagen (formato no compatible o archivo dañado).'));
        el.src = dataUrl;
      }), 12000, 'Tiempo agotado decodificando la imagen.');
      return { source: img, width: img.naturalWidth || img.width, height: img.naturalHeight || img.height, close: () => {} };
    }

    function canvasToJpegBlobWithTimeout(canvas, quality) {
      return new Promise(resolve => {
        let settled = false;
        const done = blob => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          if (blob && blob.size > 0) resolve(blob);
          else resolve(dataURLToBlob(canvas.toDataURL('image/jpeg', quality)));
        };
        const timer = setTimeout(() => done(null), 4000);
        if (canvas.toBlob) {
          try {
            canvas.toBlob(blob => done(blob), 'image/jpeg', quality);
          } catch (e) {
            done(null);
          }
        } else {
          done(null);
        }
      });
    }

    async function compressInvoiceImage(file) {
      if (!file) throw new Error('No se recibió ninguna imagen.');
      if (file.size === 0) throw new Error('La cámara devolvió una foto vacía (0 bytes). Intenta de nuevo o súbela desde Galería.');
      if (!String(file.type || '').startsWith('image/') && !/\.(jpe?g|png|webp|heic|heif|bmp)$/i.test(file.name || '')) {
        throw new Error('Selecciona una foto o imagen (JPG, PNG, WEBP).');
      }
      const decoded = await loadBitmapOrImage(file);
      try {
        const srcW = decoded.width || 1;
        const srcH = decoded.height || 1;

        // Main compressed image (max 1400px, JPEG 0.78) — readable text, compact footprint
        const maxMain = 1400;
        const mainScale = Math.min(1, maxMain / Math.max(srcW, srcH));
        const mainW = Math.max(1, Math.round(srcW * mainScale));
        const mainH = Math.max(1, Math.round(srcH * mainScale));
        const mainCanvas = document.createElement('canvas');
        mainCanvas.width = mainW;
        mainCanvas.height = mainH;
        const mCtx = mainCanvas.getContext('2d');
        mCtx.fillStyle = '#FFFFFF';
        mCtx.fillRect(0, 0, mainW, mainH);
        mCtx.drawImage(decoded.source, 0, 0, mainW, mainH);
        const imageBlob = await canvasToJpegBlobWithTimeout(mainCanvas, 0.78);
        if (!imageBlob || imageBlob.size === 0) {
          throw new Error('No se pudo comprimir la foto en este navegador.');
        }

        // Lightweight thumbnail (max 220px, JPEG 0.62) for instant smooth scrolling
        const maxThumb = 220;
        const thumbScale = Math.min(1, maxThumb / Math.max(srcW, srcH));
        const thumbW = Math.max(1, Math.round(srcW * thumbScale));
        const thumbH = Math.max(1, Math.round(srcH * thumbScale));
        const thumbCanvas = document.createElement('canvas');
        thumbCanvas.width = thumbW;
        thumbCanvas.height = thumbH;
        const tCtx = thumbCanvas.getContext('2d');
        tCtx.fillStyle = '#FFFFFF';
        tCtx.fillRect(0, 0, thumbW, thumbH);
        tCtx.drawImage(mainCanvas, 0, 0, thumbW, thumbH);
        const thumbDataUrl = thumbCanvas.toDataURL('image/jpeg', 0.62);

        const baseName = String(file.name || 'factura.jpg').replace(/\.[^.]+$/, '') + '.jpg';
        return {
          imageBlob,
          imageDataUrl: null,
          thumbDataUrl,
          width: mainW,
          height: mainH,
          sizeBytes: imageBlob.size,
          originalSizeBytes: file.size || imageBlob.size,
          mimeType: 'image/jpeg',
          fileName: baseName,
        };
      } finally {
        decoded.close();
      }
    }

    function prepareInvoicePickContext(onCompressed, meta = null) {
      pendingInvoicePickHandler = onCompressed;
      markCameraIntentStarted(meta);
    }

    function triggerInvoiceFilePicker(source, onCompressed, meta = null) {
      prepareInvoicePickContext(onCompressed, meta);
      const inputId = source === 'camera' ? 'invoice-camera-input' : 'invoice-gallery-input';
      const el = document.getElementById(inputId);
      if (el) {
        if (!invoiceProcessingActive) el.value = '';
        el.click();
      }
    }

    function getDocTypeBadgeClasses(docType) {
      if (docType === 'Mercancía Neta') return 'bg-cobalt/15 text-cobalt border-cobalt/35';
      if (docType === 'Courier / Envío') return 'bg-amber-fin/15 text-amber-fin border-amber-fin/35';
      if (docType === 'Operativo EE. UU.' || docType === 'Operativo VZLA') return 'bg-coral-fin/15 text-coral-fin border-coral-fin/35';
      return 'bg-elevated text-slate-300 border-line';
    }

    function getDocTypeShortLabel(docType) {
      if (docType === 'Mercancía Neta') return 'Mercancía';
      if (docType === 'Courier / Envío') return 'Courier';
      if (docType === 'Operativo EE. UU.') return 'Op. USA';
      if (docType === 'Operativo VZLA') return 'Op. VZLA';
      return 'Otro';
    }

    function getOperativeCategoryForDocType(docType) {
      if (docType === 'Courier / Envío' || docType === 'Operativo EE. UU.') return 'Operativo EE. UU.';
      if (docType === 'Operativo VZLA') return 'Operativo VZLA';
      return null;
    }

    function getInvoiceFileName(inv) {
      const safeSup = String(inv.supplier || 'Factura')
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-zA-Z0-9_-]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 28) || 'Factura';
      const safeNum = inv.invoiceNumber ? `-${String(inv.invoiceNumber).replace(/[^a-zA-Z0-9_-]+/g, '')}` : '';
      return `Factura-${inv.docDate || todayISO()}-${safeSup}${safeNum}.jpg`;
    }

    async function shareInvoiceImage(invoiceId) {
      const inv = invoiceCache.find(x => x.id === invoiceId);
      if (!inv) return;
      const blob = getInvoiceBlob(inv);
      if (!blob) { showToast('Imagen no disponible', 'error'); return; }
      const fileName = getInvoiceFileName(inv);
      const caption = `Factura ${inv.supplier}${inv.invoiceNumber ? ` #${inv.invoiceNumber}` : ''} (${formatDateShort(inv.docDate)})`;
      if (navigator.share) {
        try {
          const file = new File([blob], fileName, { type: 'image/jpeg' });
          if (navigator.canShare && navigator.canShare({ files: [file] })) {
            await navigator.share({ files: [file], title: caption, text: caption });
            return;
          }
        } catch (err) {
          if (err && err.name === 'AbortError') return;
        }
      }
      downloadInvoiceImage(invoiceId);
    }

    function downloadInvoiceImage(invoiceId) {
      const inv = invoiceCache.find(x => x.id === invoiceId);
      if (!inv) return;
      const blob = getInvoiceBlob(inv);
      if (!blob) { showToast('Imagen no disponible', 'error'); return; }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = getInvoiceFileName(inv);
      a.rel = 'noopener';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 45000);
      showToast('Imagen descargada');
    }

    /* ==========================================================================
       1.6 AI INVOICE SCANNER (PHASE 10 — LOCAL API KEY, ZERO HARDCODED SECRETS)
       ========================================================================== */
    const AI_CONFIG_KEY = 'elios_ai_config_v1';
    const AI_DEFAULT_MODEL = 'gemini-3.8-flash';
    const AI_DEFAULT_FALLBACK_MODEL = 'gemini-3.5-flash-lite';

    function loadAIConfig() {
      const defaults = {
        provider: 'gemini',      // 'gemini' | 'vertex' | 'proxy'
        apiKey: '',
        model: AI_DEFAULT_MODEL,
        fallbackModel: AI_DEFAULT_FALLBACK_MODEL,
        proxyUrl: '',
        autoScan: true,
      };
      try {
        const raw = localStorage.getItem(AI_CONFIG_KEY);
        if (!raw) return defaults;
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object') return defaults;
        return {
          provider: ['gemini', 'vertex', 'proxy'].includes(parsed.provider) ? parsed.provider : 'gemini',
          apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey.trim() : '',
          model: typeof parsed.model === 'string' && parsed.model.trim() ? parsed.model.trim() : AI_DEFAULT_MODEL,
          fallbackModel: typeof parsed.fallbackModel === 'string' ? parsed.fallbackModel.trim() : AI_DEFAULT_FALLBACK_MODEL,
          proxyUrl: typeof parsed.proxyUrl === 'string' ? parsed.proxyUrl.trim() : '',
          autoScan: parsed.autoScan !== false,
        };
      } catch (e) {
        return defaults;
      }
    }

    const ELIOS_META_DB = 'elios_meta_db_v1';
    const ELIOS_META_STORE = 'kv';

    function openMetaDB() {
      return new Promise((resolve, reject) => {
        if (typeof indexedDB === 'undefined') { reject(new Error('No IDB')); return; }
        const req = indexedDB.open(ELIOS_META_DB, 1);
        req.onupgradeneeded = ev => {
          const db = ev.target.result;
          if (!db.objectStoreNames.contains(ELIOS_META_STORE)) {
            db.createObjectStore(ELIOS_META_STORE);
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    }

    async function saveAIConfigIDB(cfg) {
      try {
        const db = await openMetaDB();
        await new Promise((resolve, reject) => {
          const tx = db.transaction(ELIOS_META_STORE, 'readwrite');
          tx.objectStore(ELIOS_META_STORE).put(cfg, AI_CONFIG_KEY);
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        });
      } catch (e) {}
    }
    window.__eliosSaveAIConfigIDB = saveAIConfigIDB;

    async function restoreAIConfigFromIDB() {
      try {
        const cur = loadAIConfig();
        if (cur.apiKey || cur.proxyUrl) return cur;
        const db = await openMetaDB();
        const saved = await new Promise((resolve, reject) => {
          const tx = db.transaction(ELIOS_META_STORE, 'readonly');
          const req = tx.objectStore(ELIOS_META_STORE).get(AI_CONFIG_KEY);
          req.onsuccess = () => resolve(req.result || null);
          req.onerror = () => reject(req.error);
        });
        if (saved && typeof saved === 'object' && (saved.apiKey || saved.proxyUrl)) {
          try { localStorage.setItem(AI_CONFIG_KEY, JSON.stringify(saved)); } catch (e) {}
          return saved;
        }
      } catch (e) {}
      return null;
    }

    function saveAIConfig(cfg) {
      const clean = {
        provider: ['gemini', 'vertex', 'proxy'].includes(cfg.provider) ? cfg.provider : 'gemini',
        apiKey: String(cfg.apiKey || '').trim(),
        model: String(cfg.model || AI_DEFAULT_MODEL).trim() || AI_DEFAULT_MODEL,
        fallbackModel: String(cfg.fallbackModel !== undefined ? cfg.fallbackModel : AI_DEFAULT_FALLBACK_MODEL).trim(),
        proxyUrl: String(cfg.proxyUrl || '').trim(),
        autoScan: cfg.autoScan !== false,
        updatedAt: Date.now(),
      };
      try {
        localStorage.setItem(AI_CONFIG_KEY, JSON.stringify(clean));
      } catch (e) {
        showToast('No se pudo guardar la configuración de IA', 'error');
      }
      saveAIConfigIDB(clean);
      if (typeof window.syncAIConfigToCloud === 'function') {
        window.syncAIConfigToCloud();
      }
      return clean;
    }

    function clearAIConfigKey() {
      const cfg = loadAIConfig();
      cfg.apiKey = '';
      cfg.proxyUrl = '';
      return saveAIConfig(cfg);
    }

    function isAIConfigured() {
      const cfg = loadAIConfig();
      if (cfg.provider === 'proxy') return Boolean(cfg.proxyUrl);
      return Boolean(cfg.apiKey);
    }

    function blobToBase64Raw(blob) {
      return blobToDataURL(blob).then(dataUrl => {
        const idx = String(dataUrl || '').indexOf(',');
        return idx >= 0 ? dataUrl.slice(idx + 1) : '';
      });
    }

    function parseJSONLoose(rawText) {
      const s = String(rawText || '').trim();
      if (!s) throw new Error('La IA devolvió una respuesta vacía.');
      try {
        return JSON.parse(s);
      } catch (e) {
        const fenced = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
        if (fenced && fenced[1]) {
          return JSON.parse(fenced[1].trim());
        }
        const firstBrace = s.indexOf('{');
        const lastBrace = s.lastIndexOf('}');
        if (firstBrace >= 0 && lastBrace > firstBrace) {
          return JSON.parse(s.slice(firstBrace, lastBrace + 1));
        }
        throw new Error('No se pudo interpretar la respuesta JSON de la IA.');
      }
    }

    function normalizeAIDocType(val) {
      const s = String(val || '').trim().toLowerCase();
      if (INVOICE_DOC_TYPES.includes(val)) return val;
      if (s.includes('courier') || s.includes('env') || s.includes('shipping') || s.includes('freight') || s.includes('fedex') || s.includes('ups') || s.includes('dhl') || s.includes('cargo')) return 'Courier / Envío';
      if (s.includes('vzla') || s.includes('venezuela') || s.includes('local') || s.includes('flete') || s.includes('delivery')) return 'Operativo VZLA';
      if (s.includes('operat') || s.includes('uber') || s.includes('lyft') || s.includes('hotel') || s.includes('viatic') || s.includes('gasol') || s.includes('fuel') || s.includes('food') || s.includes('restaurant') || s.includes('travel') || s.includes('traslado')) return 'Operativo EE. UU.';
      if (s.includes('merc') || s.includes('consol') || s.includes('compra') || s.includes('wholesale') || s.includes('hardware') || s.includes('invoice') || s.includes('goods')) return 'Mercancía Neta';
      return 'Otro';
    }

    function normalizeAIDate(val) {
      const s = String(val || '').trim();
      if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
      // DD/MM/YYYY or DD-MM-YYYY
      const dmy = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
      if (dmy) {
        const a = parseInt(dmy[1], 10);
        const b = parseInt(dmy[2], 10);
        const y = dmy[3];
        if (a > 12 && b <= 12) return `${y}-${String(b).padStart(2, '0')}-${String(a).padStart(2, '0')}`;
        if (b > 12 && a <= 12) return `${y}-${String(a).padStart(2, '0')}-${String(b).padStart(2, '0')}`;
        // Default US format MM/DD/YYYY if ambiguous on US invoices? Use DD/MM only when a>12, else parse Date
        return `${y}-${String(b).padStart(2, '0')}-${String(a).padStart(2, '0')}`;
      }
      return '';
    }

    function parseAINum(val) {
      if (val === null || val === undefined || val === '') return null;
      if (typeof val === 'number') return Number.isFinite(val) ? Number(val.toFixed(2)) : null;
      let s = String(val).replace(/[^0-9.,\-]/g, '').trim();
      if (!s) return null;
      if (s.includes(',') && s.includes('.')) {
        if (s.lastIndexOf(',') > s.lastIndexOf('.')) s = s.replace(/\./g, '').replace(',', '.');
        else s = s.replace(/,/g, '');
      } else if (s.includes(',') && !s.includes('.')) {
        const parts = s.split(',');
        if (parts.length === 2 && parts[1].length <= 2) s = s.replace(',', '.');
        else s = s.replace(/,/g, '');
      }
      const n = Number(s);
      return Number.isFinite(n) ? Number(n.toFixed(2)) : null;
    }

    function matchCatalogProductLocal(desc) {
      const target = normalizeSupplierKey(desc);
      if (!target) return null;
      let bestId = null;
      let bestScore = 0;
      const targetTokens = target.split(' ').filter(t => t.length >= 2);
      state.products.forEach(p => {
        const pName = normalizeSupplierKey(p.name);
        if (!pName) return;
        if (target === pName) { bestId = p.id; bestScore = 100; return; }
        if (target.includes(pName) || pName.includes(target)) {
          const score = 75 + Math.min(20, pName.length);
          if (score > bestScore) { bestScore = score; bestId = p.id; }
          return;
        }
        const pTokens = pName.split(' ').filter(t => t.length >= 2);
        if (pTokens.length === 0) return;
        let hits = 0;
        pTokens.forEach(tk => { if (targetTokens.includes(tk)) hits += 1; });
        const ratio = hits / pTokens.length;
        if (hits >= 2 && ratio >= 0.6) {
          const score = ratio * 65 + hits * 4;
          if (score > bestScore) { bestScore = score; bestId = p.id; }
        }
      });
      return bestScore >= 45 ? bestId : null;
    }

    function suggestMatchingBatch(supplier, docDate) {
      if (!supplier || !Array.isArray(state.batches) || state.batches.length === 0) return null;
      const supKey = normalizeSupplierKey(supplier);
      if (!supKey) return null;
      const targetTs = docDate ? new Date(docDate + 'T00:00:00').getTime() : NaN;
      let best = null;
      let bestScore = 0;
      state.batches.forEach(b => {
        const bKey = normalizeSupplierKey(b.supplier);
        let score = 0;
        if (bKey === supKey) score += 60;
        else if (bKey && (bKey.includes(supKey) || supKey.includes(bKey))) score += 35;
        if (score === 0) return;
        if (!Number.isNaN(targetTs) && b.purchaseDate) {
          const bTs = new Date(b.purchaseDate + 'T00:00:00').getTime();
          const diffDays = Math.abs(Math.round((targetTs - bTs) / (1000 * 60 * 60 * 24)));
          if (diffDays <= 3) score += 35;
          else if (diffDays <= 14) score += 20;
          else if (diffDays <= 30) score += 5;
        }
        if (score > bestScore) { bestScore = score; best = b; }
      });
      return bestScore >= 55 ? best : null;
    }

    function formatExtractedItemsNote(items, shippingOrFees, extraNotes) {
      const lines = [];
      if (Array.isArray(items) && items.length > 0) {
        items.forEach(it => {
          const q = it.qty > 0 ? `${it.qty}x ` : '';
          const p = typeof it.unitCost === 'number' ? ` @ ${formatUSD(it.unitCost)}` : '';
          lines.push(`• ${q}${it.description}${p}`);
        });
      }
      if (typeof shippingOrFees === 'number' && shippingOrFees > 0) {
        lines.push(`Envío / Impuestos / Fees: ${formatUSD(shippingOrFees)}`);
      }
      if (extraNotes && String(extraNotes).trim()) {
        lines.push(String(extraNotes).trim());
      }
      return lines.join('\n').trim();
    }

    function buildAIRequestEndpoint(cfg) {
      const model = encodeURIComponent(cfg.model || AI_DEFAULT_MODEL);
      if (cfg.provider === 'proxy') {
        return { url: cfg.proxyUrl, headers: { 'Content-Type': 'application/json' }, isProxy: true };
      }
      if (cfg.provider === 'vertex') {
        return {
          url: `https://aiplatform.googleapis.com/v1/publishers/google/models/${model}:generateContent`,
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': cfg.apiKey },
          isProxy: false,
        };
      }
      return {
        url: `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': cfg.apiKey },
        isProxy: false,
      };
    }

    function extractTextFromGeminiPayload(data) {
      if (!data) return '';
      if (typeof data.rawText === 'string') return data.rawText;
      const cand = Array.isArray(data.candidates) ? data.candidates[0] : null;
      const parts = cand && cand.content && Array.isArray(cand.content.parts) ? cand.content.parts : [];
      return parts.map(p => (p && typeof p.text === 'string' ? p.text : '')).join('\n').trim();
    }

    function sleepMs(ms) {
      return new Promise(resolve => setTimeout(resolve, ms));
    }

    function isRetryableAIError(err) {
      const msg = String(err && err.message ? err.message : err || '');
      return /503|429|tiempo agotado|timeout|overload|unavailable|temporarily|rate limit/i.test(msg);
    }

    async function callAIGenerate({ cfg, promptText, imageBase64 = null, mimeType = 'image/jpeg', useSchema = true }) {
      const modelsToTry = [cfg.model || AI_DEFAULT_MODEL];
      if (cfg.provider !== 'proxy' && cfg.fallbackModel && cfg.fallbackModel !== modelsToTry[0]) {
        modelsToTry.push(cfg.fallbackModel);
      }

      let lastErr = null;
      for (let mIdx = 0; mIdx < modelsToTry.length; mIdx++) {
        const activeModel = modelsToTry[mIdx];
        const attemptCfg = { ...cfg, model: activeModel };
        const maxRetries = 1; // 1 retry with short backoff on 503/429/timeout

        for (let attempt = 0; attempt <= maxRetries; attempt++) {
          try {
            if (mIdx > 0 && attempt === 0) {
              setInvoiceProcessing(true, `Reintentando con ${activeModel}...`, 'El modelo principal está saturado; usando respaldo automático');
            }
            const out = await callAIGenerateSingle({ cfg: attemptCfg, promptText, imageBase64, mimeType, useSchema });
            cfg._lastUsedModel = activeModel;
            return out;
          } catch (err) {
            lastErr = err;
            if (isRetryableAIError(err) && attempt < maxRetries) {
              await sleepMs(1200 * (attempt + 1));
              continue;
            }
            if (!isRetryableAIError(err) && !/404|not found/i.test(String(err && err.message || ''))) {
              throw err;
            }
            break;
          }
        }
      }
      throw lastErr || new Error('No se pudo obtener respuesta de la IA.');
    }

    async function callAIGenerateSingle({ cfg, promptText, imageBase64 = null, mimeType = 'image/jpeg', useSchema = true }) {
      const ep = buildAIRequestEndpoint(cfg);
      if (!ep.url) throw new Error('Falta configurar la URL del proxy o la API Key.');

      let bodyObj = null;
      if (ep.isProxy) {
        bodyObj = {
          mode: imageBase64 ? 'invoice' : 'ping',
          model: cfg.model,
          prompt: promptText,
          imageBase64,
          mimeType,
          catalog: state.products.map(p => ({ id: p.id, name: p.name, category: p.category, basePrice: p.basePrice })),
        };
      } else {
        const parts = [{ text: promptText }];
        if (imageBase64) {
          parts.push({ inlineData: { mimeType, data: imageBase64 } });
        }
        const genCfg = { temperature: 0.1 };
        if (imageBase64) {
          genCfg.responseMimeType = 'application/json';
          if (useSchema) {
            genCfg.responseSchema = {
              type: 'OBJECT',
              properties: {
                supplier: { type: 'STRING' },
                docType: { type: 'STRING' },
                docDate: { type: 'STRING' },
                invoiceNumber: { type: 'STRING' },
                subtotal: { type: 'NUMBER', nullable: true },
                shippingOrFees: { type: 'NUMBER', nullable: true },
                totalAmount: { type: 'NUMBER', nullable: true },
                currency: { type: 'STRING' },
                confidence: { type: 'STRING' },
                notes: { type: 'STRING' },
                items: {
                  type: 'ARRAY',
                  items: {
                    type: 'OBJECT',
                    properties: {
                      description: { type: 'STRING' },
                      productId: { type: 'STRING', nullable: true },
                      qty: { type: 'NUMBER', nullable: true },
                      unitCost: { type: 'NUMBER', nullable: true },
                      lineTotal: { type: 'NUMBER', nullable: true },
                    },
                    required: ['description'],
                  },
                },
              },
              required: ['supplier', 'docType', 'items'],
            };
          }
        }
        bodyObj = {
          contents: [{ role: 'user', parts }],
          generationConfig: genCfg,
        };
      }

      let resp;
      try {
        resp = await withTimeout(
          fetch(ep.url, {
            method: 'POST',
            headers: ep.headers,
            body: JSON.stringify(bodyObj),
          }),
          28000,
          'Tiempo agotado esperando respuesta de la IA (28 s).'
        );
      } catch (netErr) {
        const msg = netErr && netErr.message ? netErr.message : 'Error de red';
        if (/failed to fetch|networkerror|cors/i.test(msg)) {
          throw new Error('No se pudo conectar con la API (revisa internet, CORS o el proveedor seleccionado).');
        }
        throw new Error(msg);
      }

      const rawBody = await resp.text();
      let parsed = null;
      try { parsed = rawBody ? JSON.parse(rawBody) : null; } catch (e) { parsed = null; }

      if (!resp.ok) {
        const apiMsg = (parsed && parsed.error && parsed.error.message) ? parsed.error.message : rawBody.slice(0, 180);
        // If endpoint complains about schema syntax, retry once without responseSchema
        if (imageBase64 && useSchema && resp.status === 400 && /schema|responseSchema/i.test(apiMsg)) {
          return callAIGenerateSingle({ cfg, promptText, imageBase64, mimeType, useSchema: false });
        }
        if (resp.status === 401 || resp.status === 403) {
          throw new Error(`Acceso rechazado (HTTP ${resp.status}): verifica tu API Key o cambia entre Gemini Developer API y Vertex AI Express. ${apiMsg ? 'Detalle: ' + apiMsg : ''}`);
        }
        if (resp.status === 404) {
          throw new Error(`Modelo o endpoint no encontrado (HTTP 404): revisa el ID del modelo "${cfg.model}".`);
        }
        if (resp.status === 429) {
          throw new Error('Límite de cuota alcanzado (HTTP 429). Espera unos segundos e intenta de nuevo.');
        }
        throw new Error(`Error de IA (HTTP ${resp.status}): ${apiMsg || 'Respuesta inválida'}`);
      }

      if (ep.isProxy && parsed && (parsed.supplier !== undefined || parsed.extracted)) {
        return parsed.extracted || parsed;
      }
      return extractTextFromGeminiPayload(parsed);
    }

    async function testAIConnection(cfgOverride = null) {
      const cfg = cfgOverride || loadAIConfig();
      if (cfg.provider !== 'proxy' && !cfg.apiKey) {
        throw new Error('Ingresa primero una API Key.');
      }
      if (cfg.provider === 'proxy' && !cfg.proxyUrl) {
        throw new Error('Ingresa la URL del proxy.');
      }
      const res = await callAIGenerate({
        cfg,
        promptText: 'Responde únicamente con la palabra: OK',
        imageBase64: null,
      });
      return String(res || 'OK').trim();
    }

    async function extractInvoiceWithAI(imageBlobOrDataUrl) {
      const cfg = loadAIConfig();
      if (cfg.provider !== 'proxy' && !cfg.apiKey) {
        throw new Error('Configura tu API Key en Datos y Ajustes → Escaneo con IA.');
      }
      if (cfg.provider === 'proxy' && !cfg.proxyUrl) {
        throw new Error('Configura la URL del proxy en Datos y Ajustes → Escaneo con IA.');
      }

      let base64 = '';
      let mimeType = 'image/jpeg';
      if (imageBlobOrDataUrl instanceof Blob) {
        mimeType = imageBlobOrDataUrl.type || 'image/jpeg';
        base64 = await blobToBase64Raw(imageBlobOrDataUrl);
      } else if (typeof imageBlobOrDataUrl === 'string' && imageBlobOrDataUrl.startsWith('data:')) {
        const m = imageBlobOrDataUrl.match(/^data:([^;]+);base64,(.+)$/);
        if (m) { mimeType = m[1]; base64 = m[2]; }
      }
      if (!base64) throw new Error('No se pudo leer la imagen para enviarla a la IA.');

      const catalogList = state.products.map(p => `- id: "${p.id}" | nombre: "${p.name}" | categoria: "${p.category}" | precio_base_ref_usd: ${p.basePrice}`).join('\n');
      const promptText = [
        'Eres un lector contable experto en facturas y notas de entrega de importación de consolas/videojuegos (EE. UU. -> Venezuela).',
        'Analiza la imagen adjunta y devuelve ÚNICAMENTE un objeto JSON válido con esta estructura exacta:',
        '{',
        '  "supplier": "nombre del distribuidor/emisor o vacío",',
        '  "docType": "uno de: Mercancía Neta | Courier / Envío | Operativo EE. UU. | Operativo VZLA | Otro",',
        '  "docDate": "YYYY-MM-DD o vacío si no es legible",',
        '  "invoiceNumber": "número de factura/recibo sin # o vacío",',
        '  "subtotal": numero_o_null,',
        '  "shippingOrFees": numero_o_null,',
        '  "totalAmount": numero_o_null,',
        '  "currency": "USD o la moneda indicada",',
        '  "confidence": "alta | media | baja",',
        '  "notes": "breve detalle adicional útil (método de pago, condiciones, IVA/tax, etc.) sin repetir la lista de productos",',
        '  "items": [',
        '    { "description": "nombre exacto en la factura", "productId": "id del catálogo si coincide claramente o null", "qty": numero_entero_o_null, "unitCost": numero_o_null, "lineTotal": numero_o_null }',
        '  ]',
        '}',
        'Reglas:',
        '- Si el documento cobra consolas/controles/accesorios -> docType = "Mercancía Neta". Si incluye shipping/tax/handling aparte, pon ese monto en "shippingOrFees".',
        '- Si es exclusivamente factura de envío aéreo/marítimo/courier -> docType = "Courier / Envío".',
        '- Si es recibo operativo en EE. UU. (Uber, gasolina, hotel, comida, estacionamiento, peaje, viáticos en USA) -> docType = "Operativo EE. UU.".',
        '- Si es recibo operativo local en Venezuela (gasolina local, delivery/flete VZLA, comida operativa en Venezuela) -> docType = "Operativo VZLA".',
        '- Usa punto decimal para los números (sin símbolos $ ni comas de miles). Ojo: si la factura usa formato latino (1.350,00), conviértelo correctamente a 1350.00.',
        '- NO incluyas filas de Subtotal, IVA, Tax, Shipping ni Total dentro de "items".',
        '- Empareja "productId" solo si coincide claramente con uno de estos productos del catálogo:',
        catalogList || '(catálogo vacío)',
        '- Si un ítem no está en el catálogo, deja "productId": null.',
        '- No inventes datos que no sean legibles en la foto.',
      ].join('\n');

      const aiRes = await callAIGenerate({ cfg, promptText, imageBase64: base64, mimeType, useSchema: true });
      const rawObj = typeof aiRes === 'object' && aiRes !== null ? aiRes : parseJSONLoose(aiRes);

      const validIds = new Set(state.products.map(p => p.id));
      const cleanItems = Array.isArray(rawObj.items)
        ? rawObj.items
            .map(it => {
              const desc = String(it && (it.description || it.name) || '').trim();
              if (!desc) return null;
              let matchedId = (it.productId && validIds.has(it.productId)) ? it.productId : null;
              if (!matchedId) matchedId = matchCatalogProductLocal(desc);
              const qtyRaw = parseAINum(it.qty);
              const qty = qtyRaw !== null && qtyRaw > 0 ? Math.max(1, Math.round(qtyRaw)) : null;
              let unitCost = parseAINum(it.unitCost);
              const lineTotal = parseAINum(it.lineTotal);
              if (unitCost === null && lineTotal !== null && qty) {
                unitCost = Number((lineTotal / qty).toFixed(2));
              }
              return {
                description: desc,
                productId: matchedId,
                qty,
                unitCost,
                lineTotal: lineTotal !== null ? lineTotal : (qty && unitCost !== null ? Number((qty * unitCost).toFixed(2)) : null),
              };
            })
            .filter(Boolean)
        : [];

      const supplier = String(rawObj.supplier || '').trim();
      const docType = normalizeAIDocType(rawObj.docType);
      const docDate = normalizeAIDate(rawObj.docDate);
      const invoiceNumber = String(rawObj.invoiceNumber || '').replace(/^#+\s*/, '').trim();
      const subtotal = parseAINum(rawObj.subtotal);
      const shippingOrFees = parseAINum(rawObj.shippingOrFees);
      const totalAmount = parseAINum(rawObj.totalAmount);
      const currency = String(rawObj.currency || 'USD').trim().toUpperCase() || 'USD';
      const confidence = ['alta', 'media', 'baja'].includes(String(rawObj.confidence || '').toLowerCase())
        ? String(rawObj.confidence).toLowerCase()
        : 'media';
      const notesRaw = String(rawObj.notes || '').trim();
      const notes = formatExtractedItemsNote(cleanItems, shippingOrFees, notesRaw);
      const suggestedBatch = suggestMatchingBatch(supplier, docDate);

      return {
        supplier,
        docType,
        docDate,
        invoiceNumber,
        subtotal,
        shippingOrFees,
        totalAmount,
        currency,
        confidence,
        notes,
        items: cleanItems,
        suggestedBatchId: suggestedBatch ? suggestedBatch.id : '',
        suggestedBatchCode: suggestedBatch ? suggestedBatch.code : '',
        modelUsed: cfg._lastUsedModel || cfg.model,
      };
    }

    async function processCapturedInvoice(compressed, onDoneCallback = null) {
      const cfg = loadAIConfig();
      const shouldAutoScan = Boolean(isAIConfigured() && cfg.autoScan && !onDoneCallback);
      if (typeof onDoneCallback === 'function') {
        // Retake inside modal: let caller decide or pass imageData directly
        onDoneCallback(compressed);
        return;
      }
      if (!shouldAutoScan) {
        openArchiveInvoiceModal({ imageData: compressed });
        return;
      }
      setInvoiceProcessing(true, 'Analizando factura con IA...', 'Extrayendo distribuidor, fecha, total y productos');
      try {
        const aiResult = await extractInvoiceWithAI(compressed.imageBlob || compressed.thumbDataUrl);
        setInvoiceProcessing(false);
        showToast(`IA completó los datos (${aiResult.items.length} ítem(s))`);
        openArchiveInvoiceModal({ imageData: compressed, aiResult });
      } catch (err) {
        console.error('Error en lectura IA:', err);
        setInvoiceProcessing(false);
        const msg = err && err.message ? err.message : 'No se pudo leer la factura con IA.';
        showToast('Foto lista — completa o reintenta IA', 'error');
        openArchiveInvoiceModal({ imageData: compressed, aiError: msg });
      }
    }

    /* ==========================================================================
       2. HELPERS
       ========================================================================== */
    function uid(prefix = 'id') {
      return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    }

    function formatUSD(amount) {
      const num = Number(amount) || 0;
      const sign = num < 0 ? '-' : '';
      return `${sign}$${Math.abs(num).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    }

    function todayISO() {
      const d = new Date();
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }

    function getTwelveMonthsAgoISO() {
      const d = new Date();
      d.setFullYear(d.getFullYear() - 1);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }

    function formatDateShort(iso) {
      if (!iso) return '—';
      const [y, m, d] = iso.split('-');
      const months = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
      return `${d} ${months[parseInt(m, 10) - 1] || m} ${y}`;
    }

    function formatSpanishDateReadable(iso) {
      if (!iso) return '';
      const [y, m, d] = iso.split('-');
      const months = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
      return `${d} ${months[parseInt(m, 10) - 1] || m} ${y}`;
    }

    function formatMonthLabel(ym) {
      const [y, m] = ym.split('-');
      const months = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
      return `${months[parseInt(m, 10) - 1] || m} ${y}`;
    }

    function getDueStatus(dueDate) {
      if (!dueDate) return { label: 'Sin fecha', tone: 'neutral', days: 999, overdue: false };
      const today = new Date(todayISO() + 'T00:00:00');
      const target = new Date(dueDate + 'T00:00:00');
      const diffDays = Math.round((target - today) / (1000 * 60 * 60 * 24));
      if (diffDays < 0) {
        return { label: `Vencido ${Math.abs(diffDays)}d`, tone: 'red', days: diffDays, overdue: true };
      }
      if (diffDays === 0) return { label: 'Vence hoy', tone: 'amber', days: 0, overdue: false };
      return { label: `En ${diffDays}d`, tone: 'amber', days: diffDays, overdue: false };
    }

    function escapeHTML(str) {
      return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    }

    function cleanPhoneForWA(phone) {
      return String(phone || '').replace(/[^\d]/g, '');
    }

    function showToast(message, type = 'success') {
      const root = document.getElementById('toast-root');
      const toast = document.createElement('div');
      const colors = {
        success: 'border-emerald-fin/45 text-slate-100',
        error: 'border-coral-fin/45 text-slate-100',
        info: 'border-cobalt/45 text-slate-100',
      };
      const icons = {
        success: '<i data-lucide="check-circle-2" class="w-4 h-4 text-emerald-fin shrink-0"></i>',
        error: '<i data-lucide="alert-circle" class="w-4 h-4 text-coral-fin shrink-0"></i>',
        info: '<i data-lucide="info" class="w-4 h-4 text-cobalt shrink-0"></i>',
      };
      toast.className = `pointer-events-auto flex items-center gap-2.5 px-4 py-3 rounded-xl bg-elevated border ${colors[type] || colors.info} shadow-2xl text-sm animate-toast`;
      toast.innerHTML = `${icons[type] || icons.info}<span>${escapeHTML(message)}</span>`;
      root.appendChild(toast);
      lucide.createIcons({ nodes: [toast] });
      setTimeout(() => {
        toast.style.opacity = '0';
        toast.style.transform = 'translateY(-6px)';
        toast.style.transition = 'opacity 180ms ease, transform 180ms ease';
        setTimeout(() => toast.remove(), 200);
      }, 3000);
    }

    /* ==========================================================================
       3. BUSINESS LOGIC
       ========================================================================== */
    function getGlobalMetrics() {
      const totalCollected = state.sales.reduce((acc, s) => acc + (Number(s.paidAmount) || 0), 0);
      let merchandiseExpenses = 0;
      let opExpensesUSA = 0;
      let opExpensesVZLA = 0;
      state.expenses.forEach(e => {
        const amt = Number(e.amount) || 0;
        const cat = normalizeExpenseCategory(e.category);
        if (cat === 'Mercancía Neta') merchandiseExpenses += amt;
        else if (cat === 'Operativo VZLA') opExpensesVZLA += amt;
        else opExpensesUSA += amt;
      });
      const totalOpExpenses = opExpensesUSA + opExpensesVZLA;
      const totalExpenses = merchandiseExpenses + totalOpExpenses;
      const netProfit = totalCollected - totalExpenses;
      const totalReceivable = state.sales.reduce((acc, s) => acc + Math.max(0, (Number(s.total) || 0) - (Number(s.paidAmount) || 0)), 0);
      const totalAvailableUnits = state.products.reduce((acc, p) => acc + (Number(p.stockAvailable) || 0), 0);
      const totalTransitUnits = state.products.reduce((acc, p) => acc + (Number(p.stockTransit) || 0), 0);
      const availableValue = state.products.reduce((acc, p) => acc + (Number(p.stockAvailable) || 0) * (Number(p.basePrice) || 0), 0);
      const transitValue = state.products.reduce((acc, p) => acc + (Number(p.stockTransit) || 0) * (Number(p.basePrice) || 0), 0);
      return {
        totalCollected,
        totalExpenses,
        merchandiseExpenses,
        opExpensesUSA,
        opExpensesVZLA,
        totalOpExpenses,
        netProfit,
        totalReceivable,
        totalAvailableUnits,
        totalTransitUnits,
        availableValue,
        transitValue,
      };
    }

    function getClientStats(clientId) {
      const cSales = state.sales.filter(s => s.clientId === clientId);
      const totalBought = cSales.reduce((a, s) => a + (Number(s.total) || 0), 0);
      const totalPaid = cSales.reduce((a, s) => a + (Number(s.paidAmount) || 0), 0);
      const balance = Math.max(0, Number((totalBought - totalPaid).toFixed(2)));
      const units = cSales.reduce((a, s) => a + (Number(s.qty) || 0), 0);
      const avgTicket = cSales.length > 0 ? totalBought / cSales.length : 0;
      const pendingSales = cSales.filter(s => s.total - s.paidAmount > 0.01);
      const hasOverdue = pendingSales.some(s => getDueStatus(s.dueDate).overdue);
      return { totalBought, totalPaid, balance, units, avgTicket, count: cSales.length, pendingSales, hasOverdue };
    }

    function getLedgerFeed() {
      const items = [];
      state.sales.forEach(sale => {
        if (sale.payments && sale.payments.length > 0) {
          sale.payments.forEach(pay => {
            items.push({
              id: pay.id,
              parentId: sale.id,
              type: 'venta',
              category: 'Cobro',
              date: pay.date,
              title: `${sale.clientName} — ${sale.qty}x ${sale.productName}`,
              subtitle: pay.note || 'Cobro de venta',
              amount: Number(pay.amount) || 0,
            });
          });
        }
      });
      state.expenses.forEach(exp => {
        items.push({
          id: exp.id,
          parentId: exp.id,
          type: 'gasto',
          category: exp.category,
          date: exp.date,
          title: exp.description,
          subtitle: exp.category,
          amount: Number(exp.amount) || 0,
        });
      });
      return items.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    }

    function launchWhatsAppReminder({ clientId, saleId = null }) {
      const client = state.clients.find(c => c.id === clientId);
      if (!client) return;

      const cleanPhone = cleanPhoneForWA(client.phone);
      if (!cleanPhone) {
        openQuickPhoneModal(clientId, saleId);
        return;
      }

      let message = '';
      if (saleId) {
        const sale = state.sales.find(s => s.id === saleId);
        if (sale) {
          const bal = Math.max(0, sale.total - sale.paidAmount);
          const dueTxt = sale.dueDate ? ` con fecha pactada ${formatDateShort(sale.dueDate)}` : '';
          message = `Hola ${client.name}, te escribo un recordatorio cordial de tu saldo pendiente de ${formatUSD(bal)} USD correspondiente a ${sale.qty}x ${sale.productName}${dueTxt}. Quedo atento para coordinar el pago. ¡Gracias!`;
        }
      }
      if (!message) {
        const st = getClientStats(clientId);
        message = `Hola ${client.name}, te escribo un recordatorio cordial de tu saldo pendiente actual de ${formatUSD(st.balance)} USD. Quedo atento para coordinar el pago. ¡Gracias!`;
      }

      window.open(`https://wa.me/${cleanPhone}?text=${encodeURIComponent(message)}`, '_blank', 'noopener,noreferrer');
    }

    function buildDeliveryNoteData(saleId) {
      const sale = state.sales.find(s => s.id === saleId);
      if (!sale) return null;
      const client = state.clients.find(c => c.id === sale.clientId) || null;
      const code = ensureDeliveryNoteNumber(sale);
      ensureSettings(state);

      const total = Number(sale.total) || 0;
      const paidAmount = Number(sale.paidAmount) || 0;
      const balance = Math.max(0, Number((total - paidAmount).toFixed(2)));
      const isPaid = balance <= 0.01;
      const dueInfo = isPaid ? null : getDueStatus(sale.dueDate);
      const statusLabel = isPaid ? 'PAGADA' : (dueInfo && dueInfo.overdue ? 'VENCIDA' : 'SALDO PENDIENTE');
      const statusTone = isPaid ? 'green' : (dueInfo && dueInfo.overdue ? 'red' : 'amber');

      const items = Array.isArray(sale.items) && sale.items.length > 0
        ? sale.items.map(it => ({
            qty: Number(it.qty) || 0,
            description: it.productName || it.description || 'Producto',
            unitPrice: Number(it.unitPrice) || 0,
            subtotal: Number(((Number(it.qty) || 0) * (Number(it.unitPrice) || 0)).toFixed(2)),
          }))
        : [{
            qty: Number(sale.qty) || 0,
            description: sale.productName || 'Producto',
            unitPrice: Number(sale.unitPrice) || 0,
            subtotal: total,
          }];

      return {
        saleId: sale.id,
        clientId: sale.clientId,
        code,
        date: sale.date || todayISO(),
        dateReadable: formatDateShort(sale.date || todayISO()),
        dueDate: sale.dueDate || null,
        dueDateReadable: sale.dueDate ? formatDateShort(sale.dueDate) : null,
        isPaid,
        statusLabel,
        statusTone,
        clientName: sale.clientName || (client ? client.name : 'Cliente'),
        clientPhone: client && client.phone ? client.phone : '',
        items,
        total,
        paidAmount,
        balance,
        payments: Array.isArray(sale.payments) ? sale.payments : [],
        settings: { ...state.settings },
      };
    }

    function buildDeliveryNoteText(note) {
      if (!note) return '';
      const s = note.settings || getDefaultSettings();
      const lines = [];
      lines.push(`*NOTA DE ENTREGA — ${note.code}*`);
      lines.push(`*${s.businessName || 'EliOS'}*`);
      if (s.businessTagline) lines.push(s.businessTagline);
      const bizContact = [s.businessCity, s.businessPhone].filter(Boolean).join(' · ');
      if (bizContact) lines.push(bizContact);
      lines.push('--------------------------------');
      lines.push(`Fecha: ${note.dateReadable}`);
      lines.push(`Cliente: ${note.clientName}`);
      if (note.clientPhone) lines.push(`Teléfono: ${note.clientPhone}`);
      lines.push('');
      lines.push('*Detalle:*');
      note.items.forEach(it => {
        lines.push(`• ${it.qty}x ${it.description} @ ${formatUSD(it.unitPrice)} = ${formatUSD(it.subtotal)}`);
      });
      lines.push('--------------------------------');
      lines.push(`*Total:* ${formatUSD(note.total)} USD`);
      lines.push(`Abonado: ${formatUSD(note.paidAmount)} USD`);
      if (!note.isPaid) {
        lines.push(`*Saldo pendiente:* ${formatUSD(note.balance)} USD`);
        if (note.dueDateReadable) lines.push(`Fecha pactada: ${note.dueDateReadable}`);
      }
      lines.push(`Estado: ${note.statusLabel}`);
      if (s.deliveryFooter) {
        lines.push('--------------------------------');
        lines.push(s.deliveryFooter);
      }
      return lines.join('\n');
    }

    function buildDeliveryNoteHTML(note) {
      if (!note) return '';
      const s = note.settings || getDefaultSettings();
      const badgeStyles = {
        green: 'background:#ECFDF5;color:#047857;border:1px solid #A7F3D0;',
        amber: 'background:#FFFBEB;color:#B45309;border:1px solid #FDE68A;',
        red: 'background:#FEF2F2;color:#B91C1C;border:1px solid #FECACA;',
      };
      const badgeCSS = badgeStyles[note.statusTone] || badgeStyles.amber;
      const bizMeta = [s.businessCity, s.businessPhone].filter(Boolean).join(' · ');

      return `
        <div class="dn-paper">
          <!-- Header -->
          <div class="dn-no-break" style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;padding-bottom:12px;border-bottom:1px solid #E2E8F0;">
            <div style="min-width:0;">
              <div style="font-family:'Sora',sans-serif;font-weight:700;font-size:17px;color:#0F172A;line-height:1.2;">${escapeHTML(s.businessName || 'EliOS')}</div>
              ${s.businessTagline ? `<div style="font-size:11px;color:#475569;margin-top:3px;line-height:1.35;">${escapeHTML(s.businessTagline)}</div>` : ''}
              ${bizMeta ? `<div class="dn-mono" style="font-size:10px;color:#64748B;margin-top:3px;">${escapeHTML(bizMeta)}</div>` : ''}
            </div>
            <div style="text-align:right;flex-shrink:0;">
              <div style="font-size:10px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#64748B;">Nota de Entrega</div>
              <div class="dn-mono" style="font-size:15px;font-weight:700;color:#0F172A;margin-top:2px;">${escapeHTML(note.code)}</div>
              <div class="dn-mono" style="font-size:10px;color:#64748B;margin-top:2px;">${escapeHTML(note.dateReadable)}</div>
              <span class="dn-mono" style="display:inline-block;margin-top:5px;padding:2px 7px;border-radius:999px;font-size:9px;font-weight:700;letter-spacing:0.04em;${badgeCSS}">${escapeHTML(note.statusLabel)}</span>
            </div>
          </div>

          <!-- Client Box -->
          <div class="dn-no-break" style="margin-top:12px;padding:10px 12px;background:#F8FAFC;border:1px solid #E2E8F0;border-radius:8px;display:flex;justify-content:space-between;align-items:flex-start;gap:10px;">
            <div style="min-width:0;">
              <div style="font-size:9px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#64748B;">Cliente / Destinatario</div>
              <div style="font-size:13px;font-weight:600;color:#0F172A;margin-top:2px;">${escapeHTML(note.clientName)}</div>
              ${note.clientPhone ? `<div class="dn-mono" style="font-size:10px;color:#475569;margin-top:2px;">${escapeHTML(note.clientPhone)}</div>` : ''}
            </div>
            ${!note.isPaid && note.dueDateReadable ? `
              <div style="text-align:right;flex-shrink:0;">
                <div style="font-size:9px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#64748B;">Fecha pactada</div>
                <div class="dn-mono" style="font-size:11px;font-weight:600;color:#0F172A;margin-top:2px;">${escapeHTML(note.dueDateReadable)}</div>
              </div>
            ` : ''}
          </div>

          <!-- Items Table -->
          <div style="margin-top:14px;">
            <table style="width:100%;border-collapse:collapse;font-size:11.5px;">
              <thead>
                <tr style="border-bottom:1.5px solid #0F172A;color:#475569;font-size:9.5px;text-transform:uppercase;letter-spacing:0.05em;">
                  <th style="text-align:center;padding:6px 4px;width:44px;">Cant.</th>
                  <th style="text-align:left;padding:6px 4px;">Descripción</th>
                  <th style="text-align:right;padding:6px 4px;width:72px;">P. Unit.</th>
                  <th style="text-align:right;padding:6px 4px;width:78px;">Subtotal</th>
                </tr>
              </thead>
              <tbody>
                ${note.items.map(it => `
                  <tr style="border-bottom:1px solid #E2E8F0;">
                    <td class="dn-mono" style="text-align:center;padding:8px 4px;color:#0F172A;font-weight:600;vertical-align:top;">${it.qty}</td>
                    <td style="text-align:left;padding:8px 4px;color:#0F172A;font-weight:500;vertical-align:top;">${escapeHTML(it.description)}</td>
                    <td class="dn-mono" style="text-align:right;padding:8px 4px;color:#334155;vertical-align:top;white-space:nowrap;">${formatUSD(it.unitPrice)}</td>
                    <td class="dn-mono" style="text-align:right;padding:8px 4px;color:#0F172A;font-weight:600;vertical-align:top;white-space:nowrap;">${formatUSD(it.subtotal)}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>

          <!-- Totals -->
          <div class="dn-no-break" style="margin-top:12px;display:flex;justify-content:flex-end;">
            <div style="width:100%;max-width:220px;font-size:11.5px;">
              <div style="display:flex;justify-content:space-between;padding:3px 0;color:#475569;">
                <span>Total (USD)</span>
                <span class="dn-mono" style="font-weight:700;color:#0F172A;font-size:13px;">${formatUSD(note.total)}</span>
              </div>
              <div style="display:flex;justify-content:space-between;padding:3px 0;color:#047857;">
                <span>Abonado</span>
                <span class="dn-mono" style="font-weight:600;">${formatUSD(note.paidAmount)}</span>
              </div>
              <div style="display:flex;justify-content:space-between;padding:5px 0 2px;margin-top:3px;border-top:1px solid #CBD5E1;font-weight:700;color:${note.isPaid ? '#047857' : '#B45309'};">
                <span>Saldo pendiente</span>
                <span class="dn-mono">${formatUSD(note.balance)}</span>
              </div>
            </div>
          </div>

          <!-- Payment History (when partial payments exist) -->
          ${note.payments.length > 0 ? `
            <div class="dn-no-break" style="margin-top:12px;padding-top:10px;border-top:1px dashed #CBD5E1;">
              <div style="font-size:9px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#64748B;margin-bottom:4px;">Pagos / Abonos registrados</div>
              ${note.payments.map(pay => `
                <div style="display:flex;justify-content:space-between;gap:8px;font-size:10.5px;color:#475569;padding:2px 0;">
                  <span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHTML(formatDateShort(pay.date))} · ${escapeHTML(pay.note || 'Pago')}</span>
                  <span class="dn-mono" style="color:#0F172A;font-weight:600;flex-shrink:0;">${formatUSD(pay.amount)}</span>
                </div>
              `).join('')}
            </div>
          ` : ''}

          <!-- Signatures -->
          <div class="dn-no-break" style="margin-top:26px;display:grid;grid-template-columns:1fr 1fr;gap:22px;">
            <div style="text-align:center;">
              <div style="border-top:1px solid #334155;padding-top:5px;font-size:10px;color:#475569;">Entregado por</div>
            </div>
            <div style="text-align:center;">
              <div style="border-top:1px solid #334155;padding-top:5px;font-size:10px;color:#475569;">Recibido conforme por</div>
            </div>
          </div>

          <!-- Footer Note -->
          ${s.deliveryFooter ? `
            <div class="dn-no-break" style="margin-top:14px;padding-top:10px;border-top:1px solid #E2E8F0;font-size:9.5px;color:#64748B;text-align:center;line-height:1.4;">
              ${escapeHTML(s.deliveryFooter)}
            </div>
          ` : ''}
        </div>
      `;
    }

    async function copyTextToClipboard(text) {
      try {
        if (navigator.clipboard && window.isSecureContext) {
          await navigator.clipboard.writeText(text);
          return true;
        }
      } catch (e) {
        // Fallback below
      }
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.left = '-9999px';
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand('copy');
        ta.remove();
        return ok;
      } catch (e) {
        return false;
      }
    }

    function launchWhatsAppDeliveryNote(saleId) {
      const note = buildDeliveryNoteData(saleId);
      if (!note) return;
      const cleanPhone = cleanPhoneForWA(note.clientPhone);
      if (!cleanPhone) {
        openQuickPhoneModal(note.clientId, saleId, 'note');
        return;
      }
      const msg = buildDeliveryNoteText(note);
      window.open(`https://wa.me/${cleanPhone}?text=${encodeURIComponent(msg)}`, '_blank', 'noopener,noreferrer');
    }

    /* --- ZERO-DEPENDENCY VECTOR PDF 1.4 ENGINE (WORKS OFFLINE & IN WEBVIEWS) --- */
    const PDF_WINANSI_MAP = {
      0x20AC: 0x80, 0x201A: 0x82, 0x0192: 0x83, 0x201E: 0x84, 0x2026: 0x85,
      0x2020: 0x86, 0x2021: 0x87, 0x02C6: 0x88, 0x2030: 0x89, 0x0160: 0x8A,
      0x2039: 0x8B, 0x0152: 0x8C, 0x017D: 0x8E, 0x2018: 0x91, 0x2019: 0x92,
      0x201C: 0x93, 0x201D: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97,
      0x02DC: 0x98, 0x2122: 0x99, 0x0161: 0x9A, 0x203A: 0x9B, 0x0153: 0x9C,
      0x017E: 0x9E, 0x0178: 0x9F,
    };

    function pdfEscapeWinAnsi(text) {
      const s = String(text ?? '')
        .replace(/\u2192/g, '->')
        .replace(/\u2190/g, '<-')
        .replace(/[\r\n]+/g, ' ');
      let out = '';
      for (let i = 0; i < s.length; i++) {
        const c = s.charCodeAt(i);
        if (c === 0x28) out += '\\(';
        else if (c === 0x29) out += '\\)';
        else if (c === 0x5C) out += '\\\\';
        else if (c >= 0x20 && c <= 0x7E) out += s[i];
        else if (c >= 0xA0 && c <= 0xFF) out += '\\' + c.toString(8).padStart(3, '0');
        else if (PDF_WINANSI_MAP[c]) out += '\\' + PDF_WINANSI_MAP[c].toString(8).padStart(3, '0');
        else out += '?';
      }
      return out;
    }

    function pdfCharWidthFactor(ch, isBold, isMono) {
      if (isMono) return 0.60;
      if ("ilIj.,:;!'|()[]`".includes(ch)) return isBold ? 0.30 : 0.28;
      if ('ftrt '.includes(ch)) return isBold ? 0.32 : 0.30;
      if ('mwMW@'.includes(ch)) return isBold ? 0.88 : 0.84;
      if ((ch >= 'A' && ch <= 'Z') || 'ÁÉÍÓÚÑÜ'.includes(ch)) return isBold ? 0.72 : 0.68;
      if (ch >= '0' && ch <= '9') return isBold ? 0.58 : 0.56;
      return isBold ? 0.55 : 0.52;
    }

    function pdfMeasureText(text, fontSize, isBold = false, isMono = false) {
      const s = String(text ?? '');
      let w = 0;
      for (let i = 0; i < s.length; i++) {
        w += pdfCharWidthFactor(s[i], isBold, isMono);
      }
      return w * fontSize;
    }

    function pdfWrapText(text, maxWidth, fontSize, isBold = false, isMono = false) {
      const clean = String(text ?? '').trim();
      if (!clean) return [];
      const words = clean.split(/\s+/);
      const lines = [];
      let cur = '';
      for (let i = 0; i < words.length; i++) {
        const w = words[i];
        const cand = cur ? `${cur} ${w}` : w;
        if (pdfMeasureText(cand, fontSize, isBold, isMono) <= maxWidth || !cur) {
          cur = cand;
        } else {
          lines.push(cur);
          cur = w;
        }
      }
      if (cur) lines.push(cur);
      return lines;
    }

    function pdfHexToRGB(hex) {
      const h = String(hex || '#000000').replace('#', '');
      const r = (parseInt(h.slice(0, 2), 16) || 0) / 255;
      const g = (parseInt(h.slice(2, 4), 16) || 0) / 255;
      const b = (parseInt(h.slice(4, 6), 16) || 0) / 255;
      return `${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)}`;
    }

    function buildDeliveryNotePDFBytes(note) {
      const PAGE_W = 612;
      const PAGE_H = 792;
      const MARGIN_L = 42;
      const MARGIN_R = 570;
      const CONTENT_W = MARGIN_R - MARGIN_L;
      const FONT_MAP = { R: 'F1', B: 'F2', M: 'F3', MB: 'F4' };

      const pages = [[]];
      let y = 36;

      const cmd = line => pages[pages.length - 1].push(line);

      const drawRect = (x, yTop, w, h, fill = null, stroke = null, lw = 0.75) => {
        const yBot = PAGE_H - yTop - h;
        const parts = [];
        if (fill) parts.push(`${pdfHexToRGB(fill)} rg`);
        if (stroke) parts.push(`${pdfHexToRGB(stroke)} RG ${lw.toFixed(2)} w`);
        parts.push(`${x.toFixed(2)} ${yBot.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re`);
        if (fill && stroke) parts.push('B');
        else if (fill) parts.push('f');
        else if (stroke) parts.push('S');
        cmd(parts.join(' '));
      };

      const drawLine = (x1, y1Top, x2, y2Top, color = '#E2E8F0', lw = 0.75, dashed = false) => {
        const y1 = PAGE_H - y1Top;
        const y2 = PAGE_H - y2Top;
        const dash = dashed ? '[3 2] 0 d' : '[] 0 d';
        cmd(`${pdfHexToRGB(color)} RG ${lw.toFixed(2)} w ${dash} ${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S [] 0 d`);
      };

      const drawText = (text, x, yTopBase, size = 10, font = 'R', color = '#0F172A', align = 'left') => {
        const isBold = font === 'B' || font === 'MB';
        const isMono = font === 'M' || font === 'MB';
        const tw = pdfMeasureText(text, size, isBold, isMono);
        let tx = x;
        if (align === 'right') tx = x - tw;
        else if (align === 'center') tx = x - tw / 2;
        const ty = PAGE_H - yTopBase;
        cmd(`BT /${FONT_MAP[font]} ${size.toFixed(2)} Tf ${pdfHexToRGB(color)} rg 1 0 0 1 ${tx.toFixed(2)} ${ty.toFixed(2)} Tm (${pdfEscapeWinAnsi(text)}) Tj ET`);
      };

      const ensureSpace = needed => {
        if (y + needed > 742) {
          pages.push([]);
          y = 42;
          drawRect(MARGIN_L, 30, CONTENT_W, 3, '#0284C7');
        }
      };

      const s = note.settings || getDefaultSettings();

      // Gold top accent bar
      drawRect(MARGIN_L, y, CONTENT_W, 4.5, '#0284C7');
      y += 24;

      // Header left (emisor)
      let ly = y;
      pdfWrapText(s.businessName || 'EliOS', 320, 17, true).forEach(ln => {
        drawText(ln, MARGIN_L, ly + 13, 17, 'B', '#0F172A');
        ly += 20;
      });
      if (s.businessTagline) {
        pdfWrapText(s.businessTagline, 320, 9.5).forEach(ln => {
          drawText(ln, MARGIN_L, ly + 9, 9.5, 'R', '#475569');
          ly += 13;
        });
      }
      const bizMeta = [s.businessCity, s.businessPhone].filter(Boolean).join(' · ');
      if (bizMeta) {
        pdfWrapText(bizMeta, 320, 8.5, false, true).forEach(ln => {
          drawText(ln, MARGIN_L, ly + 8.5, 8.5, 'M', '#64748B');
          ly += 12.5;
        });
      }

      // Header right (correlativo + status badge)
      let ry = y;
      drawText('NOTA DE ENTREGA', MARGIN_R, ry + 7.5, 8.0, 'B', '#64748B', 'right');
      ry += 16;
      drawText(note.code, MARGIN_R, ry + 11.5, 14.5, 'MB', '#0F172A', 'right');
      ry += 17;
      drawText(note.dateReadable, MARGIN_R, ry + 8.0, 8.5, 'M', '#64748B', 'right');
      ry += 12;

      const tonePalette = {
        green: ['#ECFDF5', '#A7F3D0', '#047857'],
        amber: ['#FFFBEB', '#FDE68A', '#B45309'],
        red: ['#FEF2F2', '#FECACA', '#B91C1C'],
      };
      const [bFill, bStroke, bTxt] = tonePalette[note.statusTone] || tonePalette.amber;
      const pillW = Math.max(62, pdfMeasureText(note.statusLabel, 7.5, true, true) + 18);
      const pillX = MARGIN_R - pillW;
      drawRect(pillX, ry, pillW, 15, bFill, bStroke, 0.75);
      drawText(note.statusLabel, pillX + pillW / 2, ry + 10.2, 7.2, 'MB', bTxt, 'center');
      ry += 20;

      y = Math.max(ly, ry) + 10;
      drawLine(MARGIN_L, y, MARGIN_R, y, '#E2E8F0', 0.8);
      y += 14;

      // Client Box
      const cliNameLines = pdfWrapText(note.clientName, 330, 11.5, true);
      const cliH = 24 + cliNameLines.length * 14 + (note.clientPhone ? 13 : 0) + 6;
      drawRect(MARGIN_L, y, CONTENT_W, cliH, '#F8FAFC', '#E2E8F0', 0.75);
      let cy = y + 10;
      drawText('CLIENTE / DESTINATARIO', MARGIN_L + 12, cy + 6.5, 7.2, 'B', '#64748B');
      cy += 14;
      cliNameLines.forEach(ln => {
        drawText(ln, MARGIN_L + 12, cy + 9.0, 11.5, 'B', '#0F172A');
        cy += 14;
      });
      if (note.clientPhone) {
        drawText(note.clientPhone, MARGIN_L + 12, cy + 8.0, 8.8, 'M', '#475569');
      }
      if (!note.isPaid && note.dueDateReadable) {
        drawText('FECHA PACTADA', MARGIN_R - 12, y + 16.5, 7.2, 'B', '#64748B', 'right');
        drawText(note.dueDateReadable, MARGIN_R - 12, y + 32.0, 9.8, 'MB', '#0F172A', 'right');
      }
      y += cliH + 18;

      // Items Table
      const drawTableHeader = () => {
        drawText('CANT.', 68, y + 8.0, 7.5, 'B', '#475569', 'center');
        drawText('DESCRIPCIÓN', 102, y + 8.0, 7.5, 'B', '#475569', 'left');
        drawText('P. UNIT.', 462, y + 8.0, 7.5, 'B', '#475569', 'right');
        drawText('SUBTOTAL', 564, y + 8.0, 7.5, 'B', '#475569', 'right');
        y += 14;
        drawLine(MARGIN_L, y, MARGIN_R, y, '#0F172A', 1.3);
        y += 4;
      };

      drawTableHeader();
      note.items.forEach(it => {
        const descLines = pdfWrapText(it.description, 270, 9.8);
        const safeDesc = descLines.length > 0 ? descLines : ['Producto'];
        const rowH = Math.max(24, safeDesc.length * 13.5 + 10);
        if (y + rowH > 720) {
          ensureSpace(rowH + 40);
          drawTableHeader();
        }
        drawText(String(it.qty), 68, y + 15.0, 9.8, 'MB', '#0F172A', 'center');
        let dy = y + 15.0;
        safeDesc.forEach(ln => {
          drawText(ln, 102, dy, 9.8, 'R', '#0F172A');
          dy += 13.5;
        });
        drawText(formatUSD(it.unitPrice), 462, y + 15.0, 9.5, 'M', '#334155', 'right');
        drawText(formatUSD(it.subtotal), 564, y + 15.0, 9.5, 'MB', '#0F172A', 'right');
        y += rowH;
        drawLine(MARGIN_L, y, MARGIN_R, y, '#E2E8F0', 0.6);
      });

      // Totals
      y += 16;
      ensureSpace(80);
      const txL = 350;
      drawText('Total (USD)', txL, y + 10.0, 9.8, 'R', '#475569');
      drawText(formatUSD(note.total), MARGIN_R, y + 10.5, 12.0, 'MB', '#0F172A', 'right');
      y += 18;
      drawText('Abonado', txL, y + 9.0, 9.5, 'R', '#047857');
      drawText(formatUSD(note.paidAmount), MARGIN_R, y + 9.0, 9.5, 'MB', '#047857', 'right');
      y += 15;
      drawLine(txL, y, MARGIN_R, y, '#CBD5E1', 0.9);
      y += 14;
      const balColor = note.isPaid ? '#047857' : '#B45309';
      drawText('Saldo pendiente', txL, y + 3.0, 10.0, 'B', balColor);
      drawText(formatUSD(note.balance), MARGIN_R, y + 3.0, 10.8, 'MB', balColor, 'right');
      y += 18;

      // Payment history
      if (note.payments && note.payments.length > 0) {
        y += 6;
        ensureSpace(34);
        drawLine(MARGIN_L, y, MARGIN_R, y, '#CBD5E1', 0.75, true);
        y += 14;
        drawText('PAGOS / ABONOS REGISTRADOS', MARGIN_L, y + 5.0, 7.2, 'B', '#64748B');
        y += 12;
        note.payments.forEach(pay => {
          ensureSpace(16);
          const lbl = `${formatDateShort(pay.date)} · ${pay.note || 'Pago'}`;
          const lblLines = pdfWrapText(lbl, 420, 8.8);
          lblLines.forEach((ln, idx) => {
            drawText(ln, MARGIN_L, y + 7.5, 8.8, 'R', '#475569');
            if (idx === 0) drawText(formatUSD(pay.amount), MARGIN_R, y + 7.5, 8.8, 'MB', '#0F172A', 'right');
            y += 12.5;
          });
        });
      }

      // Signatures
      y += 42;
      ensureSpace(64);
      drawLine(64, y, 256, y, '#334155', 0.8);
      drawText('Entregado por', 160, y + 13.0, 8.5, 'R', '#475569', 'center');
      drawLine(356, y, 548, y, '#334155', 0.8);
      drawText('Recibido conforme por', 452, y + 13.0, 8.5, 'R', '#475569', 'center');
      y += 28;

      // Footer
      if (s.deliveryFooter) {
        const fLines = pdfWrapText(s.deliveryFooter, 490, 8.2);
        ensureSpace(fLines.length * 12 + 20);
        drawLine(MARGIN_L, y, MARGIN_R, y, '#E2E8F0', 0.7);
        y += 14;
        fLines.forEach(ln => {
          drawText(ln, PAGE_W / 2, y + 6.0, 8.2, 'R', '#64748B', 'center');
          y += 12;
        });
      }

      // Assemble valid PDF 1.4 binary byte string
      const objs = [];
      const addObj = body => {
        objs.push(body);
        return objs.length;
      };
      const catalogId = addObj('');
      const pagesId = addObj('');
      const f1 = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
      const f2 = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
      const f3 = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>');
      const f4 = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Courier-Bold /Encoding /WinAnsiEncoding >>');

      const pageIds = pages.map(cmds => {
        const stream = cmds.join('\n');
        const contentId = addObj(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
        return addObj(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R /F3 ${f3} 0 R /F4 ${f4} 0 R >> >> /Contents ${contentId} 0 R >>`);
      });

      objs[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
      objs[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds.map(id => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;

      let raw = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n';
      const offsets = [0];
      for (let i = 0; i < objs.length; i++) {
        offsets.push(raw.length);
        raw += `${i + 1} 0 obj\n${objs[i]}\nendobj\n`;
      }
      const xrefPos = raw.length;
      raw += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
      for (let i = 1; i <= objs.length; i++) {
        raw += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
      }
      raw += `trailer\n<< /Size ${objs.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;

      const bytes = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i++) {
        bytes[i] = raw.charCodeAt(i) & 0xFF;
      }
      return bytes;
    }

    function getDeliveryNoteFileName(note) {
      const safeClient = String(note.clientName || 'Cliente')
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-zA-Z0-9_-]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 32) || 'Cliente';
      return `Nota-${note.code}-${safeClient}.pdf`;
    }

    function getDeliveryNotePDFInfo(note) {
      const bytes = buildDeliveryNotePDFBytes(note);
      const blob = new Blob([bytes], { type: 'application/pdf' });
      const fileName = getDeliveryNoteFileName(note);
      let file = null;
      try {
        file = new File([blob], fileName, { type: 'application/pdf' });
      } catch (e) {
        file = null;
      }
      return { blob, file, fileName };
    }

    async function downloadDeliveryNotePDF(saleId) {
      const note = buildDeliveryNoteData(saleId);
      if (!note) return;
      let info = null;
      try {
        info = getDeliveryNotePDFInfo(note);
      } catch (err) {
        console.error('Error generando PDF:', err);
        showToast('No se pudo generar el archivo PDF', 'error');
        return;
      }

      const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
      // On iOS installed PWA, native Share Sheet handles Save to Files / Print / WhatsApp far better than blob <a download>
      if (isIOS && isStandalonePWA && info.file && navigator.canShare && navigator.canShare({ files: [info.file] })) {
        try {
          await navigator.share({
            files: [info.file],
            title: `Nota de Entrega ${note.code}`,
            text: `Nota de Entrega ${note.code} — ${note.clientName}`,
          });
          return;
        } catch (err) {
          if (err && err.name === 'AbortError') return;
        }
      }

      try {
        const url = URL.createObjectURL(info.blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = info.fileName;
        a.rel = 'noopener';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 60000);

        const inIframe = (() => { try { return window.self !== window.top; } catch (e) { return true; } })();
        if (inIframe) {
          showToast(`PDF creado (${note.code}). Si este visor bloquea descargas, usa Compartir o ábrelo en Chrome/Safari.`, 'info');
        } else {
          showToast(`PDF descargado: ${info.fileName}`);
        }
      } catch (err) {
        console.error('Error descargando PDF:', err);
        showToast('No se pudo descargar. Prueba Compartir.', 'error');
      }
    }

    async function shareDeliveryNote(saleId) {
      const note = buildDeliveryNoteData(saleId);
      if (!note) return;
      const text = buildDeliveryNoteText(note);
      const title = `Nota de Entrega ${note.code}`;

      if (navigator.share) {
        try {
          const info = getDeliveryNotePDFInfo(note);
          if (info.file && navigator.canShare && navigator.canShare({ files: [info.file] })) {
            await navigator.share({ files: [info.file], title, text: `Nota de Entrega ${note.code} — ${note.clientName} (${formatUSD(note.total)} USD)` });
            return;
          }
        } catch (err) {
          if (err && err.name === 'AbortError') return;
        }
        try {
          await navigator.share({ title, text });
          return;
        } catch (err) {
          if (err && err.name === 'AbortError') return;
        }
      }
      const ok = await copyTextToClipboard(text);
      if (ok) showToast('Nota copiada (compartir no disponible)');
      else showToast('No se pudo copiar la nota', 'error');
    }

    function printDeliveryNote(saleId) {
      const note = buildDeliveryNoteData(saleId);
      if (!note) return;
      const printRoot = document.getElementById('print-note-root');
      if (printRoot) {
        printRoot.innerHTML = buildDeliveryNoteHTML(note);
        printRoot.setAttribute('aria-hidden', 'false');
      }
      const prevTitle = document.title;
      document.title = `Nota-${note.code}-${note.clientName.replace(/[^a-zA-Z0-9_-]+/g, '_')}`;

      let printTriggered = false;
      const onBeforePrint = () => { printTriggered = true; };
      const onAfterPrint = () => {
        document.title = prevTitle;
        if (printRoot) printRoot.setAttribute('aria-hidden', 'true');
        window.removeEventListener('beforeprint', onBeforePrint);
        window.removeEventListener('afterprint', onAfterPrint);
      };
      window.addEventListener('beforeprint', onBeforePrint, { once: true });
      window.addEventListener('afterprint', onAfterPrint, { once: true });

      try {
        // Call synchronously inside click handler to preserve mobile user-gesture activation
        window.print();
      } catch (err) {
        console.error('window.print error:', err);
        onAfterPrint();
        showToast('Este visor bloquea la impresión. Usa Descargar PDF.', 'error');
        return;
      }

      setTimeout(() => {
        if (!printTriggered) {
          document.title = prevTitle;
          if (printRoot) printRoot.setAttribute('aria-hidden', 'true');
          window.removeEventListener('beforeprint', onBeforePrint);
          window.removeEventListener('afterprint', onAfterPrint);
          showToast('Si no se abrió el cuadro de impresión, usa Descargar PDF o abre EliOS en Chrome/Safari.', 'info');
        }
      }, 1200);
    }

        function registerSale({ productId, qty, unitPrice, clientId, paymentMode, paidNow, dueDate, date }) {
      const product = state.products.find(p => p.id === productId);
      const client = state.clients.find(c => c.id === clientId);
      if (!product) return { ok: false, error: 'Producto no encontrado' };
      if (!client) return { ok: false, error: 'Selecciona o crea un cliente' };
      if (qty <= 0) return { ok: false, error: 'La cantidad debe ser mayor a 0' };

      const total = Number((qty * unitPrice).toFixed(2));
      let paidAmount = 0;
      let finalDueDate = null;
      const payments = [];

      if (paymentMode === 'full') {
        paidAmount = total;
        payments.push({ id: uid('pay'), date, amount: total, note: 'Pago completo' });
      } else {
        paidAmount = Math.min(total, Math.max(0, Number(paidNow) || 0));
        finalDueDate = dueDate || null;
        if (paidAmount > 0) {
          payments.push({ id: uid('pay'), date, amount: paidAmount, note: 'Abono inicial' });
        }
      }

      product.stockAvailable = Math.max(0, (Number(product.stockAvailable) || 0) - qty);

      ensureSettings(state);
      const seq = Math.max(1, parseInt(state.settings.nextDeliveryNoteSeq, 10) || 1);
      const noteCode = formatDeliveryNoteCode(seq);
      state.settings.nextDeliveryNoteSeq = seq + 1;

      const newSale = {
        id: uid('sale'),
        deliveryNoteNumber: noteCode,
        date,
        clientId: client.id,
        clientName: client.name,
        productId: product.id,
        productName: product.name,
        qty,
        basePrice: product.basePrice,
        unitPrice,
        total,
        paidAmount,
        dueDate: paidAmount >= total ? null : finalDueDate,
        payments,
      };
      state.sales.unshift(newSale);

      saveState();
      return { ok: true, sale: newSale };
    }

    function registerPaymentOnSale(saleId, amount, date, note) {
      const sale = state.sales.find(s => s.id === saleId);
      if (!sale) return false;
      const remaining = Math.max(0, Number((sale.total - sale.paidAmount).toFixed(2)));
      const payAmt = Math.min(remaining, Math.max(0, Number(amount) || 0));
      if (payAmt <= 0) return false;

      sale.paidAmount = Number((sale.paidAmount + payAmt).toFixed(2));
      sale.payments = sale.payments || [];
      sale.payments.push({
        id: uid('pay'),
        date: date || todayISO(),
        amount: payAmt,
        note: note || (sale.paidAmount >= sale.total ? 'Liquidación de saldo' : 'Abono a cuenta'),
      });
      if (sale.paidAmount >= sale.total) sale.dueDate = null;
      saveState();
      return true;
    }

    function registerExpense({ amount, description, category, date }) {
      state.expenses.unshift({
        id: uid('exp'),
        date: date || todayISO(),
        amount: Number(amount) || 0,
        description: description.trim(),
        category: normalizeExpenseCategory(category),
      });
      saveState();
    }

    function deleteLedgerEntry(type, id, parentId) {
      if (type === 'gasto') {
        state.expenses = state.expenses.filter(e => e.id !== id);
        saveState();
        return;
      }
      const sale = state.sales.find(s => s.id === parentId);
      if (sale && sale.payments) {
        const pay = sale.payments.find(p => p.id === id);
        if (pay) {
          sale.paidAmount = Math.max(0, Number((sale.paidAmount - pay.amount).toFixed(2)));
          sale.payments = sale.payments.filter(p => p.id !== id);
          saveState();
        }
      }
    }

    // Hook reservado (Fases 9–10): las facturas procesadas por IA podrán prellenar openNewBatchModal o llamar createBatch() vinculando linkedInvoiceId.
    function createBatch({ supplier, purchaseDate, etaDate, totalCost, notes, items, autoExpense, linkedInvoiceId = null }) {
      const nextNum = state.batches.length + 1;
      const code = `LOTE #${String(nextNum).padStart(2, '0')}`;
      const normalizedItems = items.map(it => ({
        id: it.id || uid('bi'),
        productId: it.productId,
        qtyOrdered: Number(it.qtyOrdered) || 0,
        qtyReceived: 0,
        unitCost: typeof it.unitCost === 'number' ? Number(it.unitCost.toFixed(2)) : (Number(it.unitCost) >= 0 && it.unitCost !== '' && it.unitCost !== undefined ? Number(Number(it.unitCost).toFixed(2)) : undefined),
      }));

      const hasPerItemCost = normalizedItems.some(it => typeof it.unitCost === 'number');
      const computedTotal = hasPerItemCost
        ? Number(normalizedItems.reduce((sum, it) => sum + (it.qtyOrdered * (it.unitCost || 0)), 0).toFixed(2))
        : Number((Number(totalCost) || 0).toFixed(2));

      const batch = {
        id: uid('batch'),
        code,
        supplier: supplier.trim() || 'Proveedor EE. UU.',
        purchaseDate: purchaseDate || todayISO(),
        etaDate: etaDate || '',
        totalCost: computedTotal,
        notes: (notes || '').trim(),
        ...(linkedInvoiceId ? { linkedInvoiceId } : {}),
        items: normalizedItems,
      };

      batch.items.forEach(it => {
        const prod = state.products.find(p => p.id === it.productId);
        if (prod) prod.stockTransit = (Number(prod.stockTransit) || 0) + it.qtyOrdered;
      });

      state.batches.unshift(batch);

      if (autoExpense && batch.totalCost > 0) {
        registerExpense({
          amount: batch.totalCost,
          description: `Compra ${code} — ${batch.supplier}`,
          category: 'Mercancía Neta',
          date: batch.purchaseDate,
        });
      } else {
        saveState();
      }
      return batch;
    }

    /* --- ACTIVE TRIP MODE (INICIAR VIAJE EE. UU.) --- */
    function getActiveTrip() {
      if (!state || !state.activeTrip || !state.activeTrip.batchId) return null;
      const batch = state.batches.find(b => b.id === state.activeTrip.batchId);
      if (!batch) {
        state.activeTrip = null;
        saveState();
        return null;
      }
      return { trip: state.activeTrip, batch };
    }

    function startUSATrip({ name, startDate, etaDate, notes }) {
      const existing = getActiveTrip();
      if (existing) return existing;
      const cleanName = (name || '').trim() || `Viaje EE. UU. ${formatMonthLabel((startDate || todayISO()).slice(0, 7))}`;
      const batch = createBatch({
        supplier: cleanName,
        purchaseDate: startDate || todayISO(),
        etaDate: etaDate || '',
        totalCost: 0,
        notes: (notes || '').trim(),
        items: [],
        autoExpense: false,
      });
      batch.isTripBatch = true;
      batch.tripStatus = 'activo';
      state.activeTrip = {
        id: uid('trip'),
        batchId: batch.id,
        name: cleanName,
        startDate: startDate || todayISO(),
        etaDate: etaDate || '',
        notes: (notes || '').trim(),
        startedAt: new Date().toISOString(),
      };
      saveState();
      return { trip: state.activeTrip, batch };
    }

    function endUSATrip() {
      const active = getActiveTrip();
      if (!active) return null;
      const linkedInvs = getInvoicesForBatch(active.batch);
      const totalUnits = active.batch.items.reduce((a, i) => a + (Number(i.qtyOrdered) || 0), 0);
      const isEmpty = totalUnits === 0 && (Number(active.batch.totalCost) || 0) <= 0 && linkedInvs.length === 0;
      const finished = { ...active.trip, batchCode: active.batch.code, discarded: isEmpty };
      if (isEmpty) {
        state.batches = state.batches.filter(b => b.id !== active.batch.id);
      } else {
        active.batch.tripStatus = 'cerrado';
        active.batch.tripEndedAt = new Date().toISOString();
      }
      state.activeTrip = null;
      saveState();
      return finished;
    }

    function deleteEmptyBatch(batchId) {
      const batch = state.batches.find(b => b.id === batchId);
      if (!batch) return false;
      const totalUnits = batch.items.reduce((a, i) => a + (Number(i.qtyOrdered) || 0), 0);
      const linkedInvs = getInvoicesForBatch(batch);
      if (totalUnits > 0 || linkedInvs.length > 0) return false;
      state.batches = state.batches.filter(b => b.id !== batchId);
      if (state.activeTrip && state.activeTrip.batchId === batchId) {
        state.activeTrip = null;
      }
      saveState();
      return true;
    }

    function appendInvoiceToTripBatch(batchId, { items = [], totalAmount = null, supplier = '', docDate = '', invoiceNumber = '', autoExpense = true } = {}) {
      const batch = state.batches.find(b => b.id === batchId);
      if (!batch) return { addedUnits: 0, addedCost: 0 };
      let addedUnits = 0;
      let addedCost = 0;

      if (Array.isArray(items) && items.length > 0) {
        items.forEach(it => {
          const qty = Math.max(1, parseInt(it.qty, 10) || 1);
          const unitCost = typeof it.unitCost === 'number' && it.unitCost >= 0 ? Number(it.unitCost.toFixed(2)) : 0;
          let prodId = it.productId && state.products.some(p => p.id === it.productId) ? it.productId : null;
          if (!prodId && it.description) {
            const desc = String(it.description).trim();
            const inferredCat = /control|dualsense|dualshock/i.test(desc)
              ? 'Control'
              : (/cable|hdmi|cargador|dock|base|audifono|headset/i.test(desc) ? 'Accesorio' : 'Consola');
            const newProd = {
              id: uid('prod'),
              name: desc,
              category: inferredCat,
              basePrice: unitCost > 0 ? unitCost : 0,
              stockAvailable: 0,
              stockTransit: 0,
            };
            state.products.push(newProd);
            prodId = newProd.id;
          }
          if (prodId) {
            batch.items.push({
              id: uid('bi'),
              productId: prodId,
              qtyOrdered: qty,
              qtyReceived: 0,
              unitCost,
            });
            const prod = state.products.find(p => p.id === prodId);
            if (prod) prod.stockTransit = (Number(prod.stockTransit) || 0) + qty;
            addedUnits += qty;
            addedCost += qty * unitCost;
          }
        });
      }

      const finalAddedCost = addedCost > 0 ? Number(addedCost.toFixed(2)) : (typeof totalAmount === 'number' && totalAmount > 0 ? Number(totalAmount.toFixed(2)) : 0);
      if (finalAddedCost > 0) {
        batch.totalCost = Number(((Number(batch.totalCost) || 0) + finalAddedCost).toFixed(2));
        if (autoExpense) {
          registerExpense({
            amount: finalAddedCost,
            description: `Compra ${batch.code} (${supplier || 'Factura'}${invoiceNumber ? ` #${invoiceNumber}` : ''})`,
            category: 'Mercancía Neta',
            date: docDate || todayISO(),
          });
        }
      }
      saveState();
      return { addedUnits, addedCost: finalAddedCost };
    }

    function renderActiveTripBanner() {
      const active = getActiveTrip();
      if (!active) return '';
      const { trip, batch } = active;
      const linkedInvs = getInvoicesForBatch(batch);
      const totalUnits = batch.items.reduce((a, i) => a + (Number(i.qtyOrdered) || 0), 0);
      return `
        <section class="card-surface p-3.5 border border-cobalt/50 bg-cobalt/[0.06] space-y-2.5" aria-label="Viaje activo en EE. UU.">
          <div class="flex items-start justify-between gap-2">
            <div class="min-w-0">
              <div class="flex items-center gap-1.5">
                <span class="w-2 h-2 rounded-full bg-emerald-fin trip-pulse-dot shrink-0"></span>
                <span class="text-[10px] font-mono uppercase tracking-wider text-cobalt font-semibold">Viaje Activo · ${escapeHTML(batch.code)}</span>
              </div>
              <div class="text-sm font-display font-semibold text-slate-100 truncate mt-0.5">${escapeHTML(trip.name)}</div>
              <div class="text-[11px] text-slate-400 tabular-nums mt-0.5">
                ${linkedInvs.length} factura(s) · ${totalUnits} uds · <strong class="text-cobalt">${formatUSD(batch.totalCost)}</strong>
              </div>
            </div>
            <button type="button" data-end-trip="true" class="min-h-[34px] px-2.5 rounded-lg text-[11px] font-semibold bg-elevated text-slate-200 border border-line active:border-coral-fin/60 shrink-0">
              Finalizar
            </button>
          </div>
          <button type="button" data-trip-add-invoice="true" class="w-full touch-btn flex items-center justify-center gap-2 rounded-xl text-xs font-bold bg-cobalt text-[#07111C] active:bg-cobalt-hover transition-colors">
            <i data-lucide="camera" class="w-4 h-4"></i>
            <span>+ Agregar Factura</span>
          </button>
        </section>
      `;
    }

    function receiveBatchUnits(batchId, receivedMap) {
      const batch = state.batches.find(b => b.id === batchId);
      if (!batch) return 0;
      let totalMoved = 0;
      batch.items.forEach((item, idx) => {
        const lineKey = item.id || `${item.productId}__${idx}`;
        const rawVal = receivedMap[lineKey] !== undefined ? receivedMap[lineKey] : receivedMap[item.productId];
        const toReceive = Math.max(0, parseInt(rawVal || 0, 10));
        const pending = item.qtyOrdered - item.qtyReceived;
        const actual = Math.min(pending, toReceive);
        if (actual > 0) {
          item.qtyReceived += actual;
          const prod = state.products.find(p => p.id === item.productId);
          if (prod) {
            prod.stockTransit = Math.max(0, (Number(prod.stockTransit) || 0) - actual);
            prod.stockAvailable = (Number(prod.stockAvailable) || 0) + actual;
          }
          totalMoved += actual;
        }
      });
      if (totalMoved > 0) saveState();
      return totalMoved;
    }

    /* --- PERIOD CLOSURE HELPERS --- */
    function getAvailablePeriods(mode) {
      const dates = [
        ...state.sales.map(s => s.date),
        ...state.expenses.map(e => e.date),
        ...state.batches.map(b => b.purchaseDate),
      ].filter(Boolean);

      if (mode === 'mensual') {
        const set = new Set(dates.map(d => d.slice(0, 7)));
        if (set.size === 0) set.add(todayISO().slice(0, 7));
        return Array.from(set).sort().reverse().map(v => ({ value: v, label: formatMonthLabel(v) }));
      }
      if (mode === 'trimestral') {
        const set = new Set(dates.map(d => `${d.slice(0, 4)}-Q${Math.ceil(parseInt(d.slice(5, 7), 10) / 3)}`));
        if (set.size === 0) set.add(`${todayISO().slice(0, 4)}-Q4`);
        return Array.from(set).sort().reverse().map(v => ({ value: v, label: v.replace('-', ' · ') }));
      }
      if (mode === 'anual') {
        const set = new Set(dates.map(d => d.slice(0, 4)));
        if (set.size === 0) set.add(todayISO().slice(0, 4));
        return Array.from(set).sort().reverse().map(v => ({ value: v, label: `Año ${v}` }));
      }
      return [{ value: 'all', label: 'Histórico Completo' }];
    }

    function dateMatchesPeriod(isoDate, mode, period) {
      if (!isoDate) return false;
      if (mode === 'todo' || period === 'all') return true;
      if (mode === 'mensual') return isoDate.slice(0, 7) === period;
      if (mode === 'anual') return isoDate.slice(0, 4) === period;
      if (mode === 'trimestral') {
        const y = isoDate.slice(0, 4);
        const q = Math.ceil(parseInt(isoDate.slice(5, 7), 10) / 3);
        return `${y}-Q${q}` === period;
      }
      return true;
    }

    function getClosureData(mode, period) {
      const feed = getLedgerFeed().filter(item => dateMatchesPeriod(item.date, mode, period));
      const income = feed.filter(i => i.type === 'venta').reduce((a, i) => a + i.amount, 0);
      const expenses = feed.filter(i => i.type === 'gasto').reduce((a, i) => a + i.amount, 0);
      const net = income - expenses;
      const margin = income > 0 ? (net / income) * 100 : 0;

      const periodSales = state.sales.filter(s => dateMatchesPeriod(s.date, mode, period));
      const unitsSold = periodSales.reduce((a, s) => a + s.qty, 0);

      const periodBatches = state.batches.filter(b => dateMatchesPeriod(b.purchaseDate, mode, period));
      const unitsImported = periodBatches.reduce((a, b) => a + b.items.reduce((x, it) => x + it.qtyOrdered, 0), 0);

      const expCats = { 'Mercancía Neta': 0, 'Operativo EE. UU.': 0, 'Operativo VZLA': 0 };
      state.expenses.filter(e => dateMatchesPeriod(e.date, mode, period)).forEach(e => {
        const cat = normalizeExpenseCategory(e.category);
        expCats[cat] += Number(e.amount) || 0;
      });
      const merchandiseExpenses = expCats['Mercancía Neta'];
      const opExpensesUSA = expCats['Operativo EE. UU.'];
      const opExpensesVZLA = expCats['Operativo VZLA'];
      const totalOpExpenses = opExpensesUSA + opExpensesVZLA;

      const prodMap = {};
      periodSales.forEach(s => {
        if (!prodMap[s.productName]) prodMap[s.productName] = { name: s.productName, qty: 0, revenue: 0 };
        prodMap[s.productName].qty += s.qty;
        prodMap[s.productName].revenue += s.total;
      });
      const topProducts = Object.values(prodMap).sort((a, b) => b.revenue - a.revenue).slice(0, 5);

      const buckets = {};
      feed.forEach(item => {
        let key = item.date.slice(0, 7);
        if (mode === 'mensual') {
          const day = parseInt(item.date.slice(8, 10), 10);
          key = `Sem ${Math.min(4, Math.ceil(day / 7))}`;
        }
        if (!buckets[key]) buckets[key] = { inc: 0, exp: 0 };
        if (item.type === 'venta') buckets[key].inc += item.amount;
        else buckets[key].exp += item.amount;
      });

      const sortedKeys = mode === 'mensual' ? ['Sem 1', 'Sem 2', 'Sem 3', 'Sem 4'] : Object.keys(buckets).sort();
      const chartLabels = sortedKeys.map(k => mode === 'mensual' ? k : formatMonthLabel(k).split(' ')[0].slice(0, 3) + ' ' + k.slice(2, 4));
      const chartIncome = sortedKeys.map(k => (buckets[k] ? buckets[k].inc : 0));
      const chartExpense = sortedKeys.map(k => (buckets[k] ? buckets[k].exp : 0));
      const chartNet = sortedKeys.map((_, idx) => chartIncome[idx] - chartExpense[idx]);

      return { feed, income, expenses, merchandiseExpenses, opExpensesUSA, opExpensesVZLA, totalOpExpenses, net, margin, unitsSold, unitsImported, expCats, topProducts, chartLabels, chartIncome, chartExpense, chartNet };
    }

    /* ==========================================================================
       4. EXPORT, BACKUP & LAZY LIB LOADER (JSON / EXCEL / CHART.JS)
       ========================================================================== */
    const _lazyScriptCache = {};
    function loadExternalScript(url, checkFn) {
      if (typeof checkFn === 'function' && checkFn()) return Promise.resolve(true);
      if (_lazyScriptCache[url]) return _lazyScriptCache[url];
      _lazyScriptCache[url] = new Promise(resolve => {
        const s = document.createElement('script');
        s.src = url;
        s.async = true;
        s.onload = () => resolve(typeof checkFn === 'function' ? Boolean(checkFn()) : true);
        s.onerror = () => {
          delete _lazyScriptCache[url];
          resolve(false);
        };
        document.head.appendChild(s);
      });
      return _lazyScriptCache[url];
    }

    async function ensureChartJS() {
      if (typeof Chart !== 'undefined') return true;
      return loadExternalScript('https://cdn.jsdelivr.net/npm/chart.js', () => typeof Chart !== 'undefined');
    }

    async function ensureSheetJS() {
      if (typeof XLSX !== 'undefined') return true;
      showToast('Preparando motor Excel...', 'info');
      return loadExternalScript('https://cdn.sheetjs.com/xlsx-0.20.2/package/dist/xlsx.full.min.js', () => typeof XLSX !== 'undefined');
    }

    function exportJSONBackup() {
      const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `elios-respaldo-${todayISO()}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast('Respaldo JSON descargado');
    }

    function triggerCSVFallback(rows, filename) {
      const csvContent = '\uFEFF' + rows.map(r => r.map(cell => `"${String(cell ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    }

    async function exportFullExcel() {
      const m = getGlobalMetrics();
      await ensureSheetJS();
      if (typeof XLSX === 'undefined') {
        const rows = [['Fecha', 'Tipo', 'Concepto', 'Detalle', 'Monto USD']];
        getLedgerFeed().forEach(i => rows.push([i.date, i.type.toUpperCase(), i.title, i.subtitle, i.type === 'venta' ? i.amount : -i.amount]));
        triggerCSVFallback(rows, `elios-${todayISO()}.csv`);
        showToast('Exportado en formato CSV', 'info');
        return;
      }

      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet([
        { Métrica: 'Ingresos Cobrados (USD)', Valor: m.totalCollected },
        { Métrica: 'Mercancía Neta (USD)', Valor: m.merchandiseExpenses },
        { Métrica: 'Gastos Operativos EE. UU. (USD)', Valor: m.opExpensesUSA },
        { Métrica: 'Gastos Operativos VZLA (USD)', Valor: m.opExpensesVZLA },
        { Métrica: 'Total Gastos Operativos (USD)', Valor: m.totalOpExpenses },
        { Métrica: 'Total Egresos (USD)', Valor: m.totalExpenses },
        { Métrica: 'Utilidad Neta Real (USD)', Valor: m.netProfit },
        { Métrica: 'Dinero por Cobrar (USD)', Valor: m.totalReceivable },
        { Métrica: 'Unidades Disponibles', Valor: m.totalAvailableUnits },
        { Métrica: 'Unidades En Tránsito', Valor: m.totalTransitUnits },
      ]), 'Resumen');

      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(state.sales.map(s => ({
        'Nota de Entrega': s.deliveryNoteNumber || '', Fecha: s.date, Cliente: s.clientName, Producto: s.productName, Cantidad: s.qty,
        'Precio Base USD': s.basePrice, 'Precio Venta USD': s.unitPrice, 'Total USD': s.total,
        'Cobrado USD': s.paidAmount, 'Pendiente USD': Math.max(0, s.total - s.paidAmount), 'Fecha Pactada': s.dueDate || 'Pagado',
      }))), 'Ventas');

      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(state.expenses.map(e => {
        const cat = normalizeExpenseCategory(e.category);
        return {
          Fecha: e.date,
          Grupo: cat === 'Mercancía Neta' ? 'Mercancía Neta' : 'Gasto Operativo',
          Categoría: cat,
          Descripción: e.description,
          'Monto USD': e.amount,
        };
      })), 'Gastos');

      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(state.products.map(p => ({
        Producto: p.name, Categoría: p.category, 'Precio Base USD': p.basePrice, 'Stock Disponible': p.stockAvailable, 'En Tránsito': p.stockTransit,
      }))), 'Inventario');

      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(state.clients.map(c => {
        const st = getClientStats(c.id);
        return {
          Cliente: c.name, WhatsApp: c.phone || '', 'Total Comprado USD': st.totalBought,
          'Total Pagado USD': st.totalPaid, 'Saldo Pendiente USD': st.balance, 'Unidades Compradas': st.units, Notas: c.notes || '',
        };
      })), 'Clientes');

      XLSX.writeFile(wb, `elios-completo-${todayISO()}.xlsx`);
      showToast('Archivo Excel (.xlsx) generado');
    }

    async function exportClosureExcel(mode, period) {
      const data = getClosureData(mode, period);
      const label = period === 'all' ? 'historico' : period;
      await ensureSheetJS();
      if (typeof XLSX === 'undefined') {
        const rows = [['Fecha', 'Tipo', 'Concepto', 'Detalle', 'Monto USD']];
        data.feed.forEach(i => rows.push([i.date, i.type.toUpperCase(), i.title, i.subtitle, i.type === 'venta' ? i.amount : -i.amount]));
        triggerCSVFallback(rows, `cierre-${label}.csv`);
        showToast('Cierre exportado en CSV', 'info');
        return;
      }

      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet([
        { Concepto: 'Período', Valor: label },
        { Concepto: 'Ingresos Cobrados (USD)', Valor: data.income },
        { Concepto: 'Mercancía Neta (USD)', Valor: data.merchandiseExpenses },
        { Concepto: 'Gastos Operativos EE. UU. (USD)', Valor: data.opExpensesUSA },
        { Concepto: 'Gastos Operativos VZLA (USD)', Valor: data.opExpensesVZLA },
        { Concepto: 'Total Operativos (USD)', Valor: data.totalOpExpenses },
        { Concepto: 'Total Egresos (USD)', Valor: data.expenses },
        { Concepto: 'Utilidad Neta (USD)', Valor: data.net },
        { Concepto: 'Margen (%)', Valor: `${data.margin.toFixed(1)}%` },
        { Concepto: 'Unidades Importadas', Valor: data.unitsImported },
        { Concepto: 'Unidades Vendidas', Valor: data.unitsSold },
      ]), 'Resumen Cierre');

      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data.feed.map(i => ({
        Fecha: i.date, Tipo: i.type === 'venta' ? 'Ingreso' : 'Gasto', Concepto: i.title, Detalle: i.subtitle, 'Monto USD': i.type === 'venta' ? i.amount : -i.amount,
      }))), 'Movimientos');

      XLSX.writeFile(wb, `elios-cierre-${label}.xlsx`);
      showToast(`Cierre ${label} exportado a Excel`);
    }

    /* ==========================================================================
       5. MOBILE-FIRST RENDERERS
       ========================================================================== */
    function destroyCharts() {
      if (chartInstances.bar) { chartInstances.bar.destroy(); chartInstances.bar = null; }
      if (chartInstances.doughnut) { chartInstances.doughnut.destroy(); chartInstances.doughnut = null; }
    }

    function clearProtectedView() {
      destroyCharts();
      revokeAllInvoiceObjectUrls();
      const container = document.getElementById('app-content');
      if (container) container.innerHTML = '';
    }

    const NAV_TAB_ORDER = ['balance', 'inventario', 'ventas', 'clientes', 'cierres'];

    function navigateToView(nextView, beforeRenderFn = null) {
      if (!NAV_TAB_ORDER.includes(nextView)) return;
      const prevView = uiState.currentView;
      const prevIdx = NAV_TAB_ORDER.indexOf(prevView);
      const nextIdx = NAV_TAB_ORDER.indexOf(nextView);

      if (typeof beforeRenderFn === 'function') beforeRenderFn();

      if (nextView === prevView) {
        renderApp({ noReveal: true });
        return;
      }

      uiState.currentView = nextView;
      const slideDir = nextIdx > prevIdx ? 'right' : 'left';
      renderApp({ slideDir });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    function renderApp(opts = {}) {
      if (!sessionAuth.authenticated) {
        clearProtectedView();
        return;
      }
      destroyCharts();
      persistNavState();
      updateNavUI();
      const container = document.getElementById('app-content');
      const titles = {
        balance: 'Cuentas',
        inventario: 'Lotes EE. UU.',
        ventas: 'Ventas y Cobros',
        clientes: 'Clientes',
        cierres: 'Cierres de Período',
      };
      document.getElementById('header-title').textContent = titles[uiState.currentView] || 'EliOS';

      const slideDir = opts && (opts.slideDir === 'right' || opts.slideDir === 'left') ? opts.slideDir : '';
      const noReveal = Boolean((opts && opts.noReveal) || slideDir);
      container.classList.remove('tab-slide-right', 'tab-slide-left');
      container.classList.toggle('no-reveal', noReveal);

      if (uiState.currentView !== 'inventario' && invoiceObjectUrls.size > 0) revokeAllInvoiceObjectUrls();

      if (uiState.currentView === 'balance') container.innerHTML = renderBalanceView();
      else if (uiState.currentView === 'inventario') container.innerHTML = renderInventoryView();
      else if (uiState.currentView === 'ventas') container.innerHTML = renderSalesView();
      else if (uiState.currentView === 'clientes') container.innerHTML = renderClientsView();
      else if (uiState.currentView === 'cierres') container.innerHTML = renderClosuresView();

      if (slideDir) {
        void container.offsetWidth;
        const slideCls = slideDir === 'right' ? 'tab-slide-right' : 'tab-slide-left';
        container.classList.add(slideCls);
        container.addEventListener('animationend', () => {
          container.classList.remove('tab-slide-right', 'tab-slide-left');
        }, { once: true });
      }

      lucide.createIcons({ nodes: [container] });
      bindViewEvents();
      enhanceCustomControls(container);
      if (uiState.currentView === 'cierres') initClosureCharts();
    }

    function updateNavUI() {
      document.querySelectorAll('#mobile-nav .nav-btn-mobile').forEach(btn => {
        const active = btn.dataset.nav === uiState.currentView;
        btn.className = `nav-btn-mobile touch-target flex flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors ${
          active ? 'text-cobalt nav-active' : 'text-slate-400'
        }`;
      });
    }

    /* --- VIEW 1: CUENTAS (BANK OF AMERICA UX + BINANCE DARK GOLD) --- */
    function renderBalanceView() {
      const m = getGlobalMetrics();
      const profitColor = m.netProfit >= 0 ? 'text-slate-100' : 'text-coral-fin';
      const activeBatchesCount = state.batches.filter(b => b.items.some(it => it.qtyOrdered > it.qtyReceived)).length;

      const pendingSales = state.sales
        .filter(s => s.total - s.paidAmount > 0.01)
        .map(s => ({ ...s, dueInfo: getDueStatus(s.dueDate), balance: Number((s.total - s.paidAmount).toFixed(2)) }))
        .sort((a, b) => a.dueInfo.days - b.dueInfo.days);

      const overdueCount = pendingSales.filter(s => s.dueInfo.overdue).length;

      const activeAdvCount = [
        uiState.balanceCategory !== 'todas',
        Boolean(uiState.balanceDateFrom),
        Boolean(uiState.balanceDateTo),
        Boolean(uiState.balanceSearch),
      ].filter(Boolean).length;

      const filteredFeed = getLedgerFeed().filter(item => {
        const normCat = item.type === 'gasto' ? normalizeExpenseCategory(item.category) : 'Cobro';
        if (uiState.balanceFilter === 'ventas' && item.type !== 'venta') return false;
        if (uiState.balanceFilter === 'mercancia' && normCat !== 'Mercancía Neta') return false;
        if (uiState.balanceFilter === 'operativos' && (item.type !== 'gasto' || normCat === 'Mercancía Neta')) return false;
        if (uiState.balanceCategory !== 'todas' && normCat !== uiState.balanceCategory) return false;
        if (uiState.balanceDateFrom && item.date < uiState.balanceDateFrom) return false;
        if (uiState.balanceDateTo && item.date > uiState.balanceDateTo) return false;
        if (uiState.balanceSearch) {
          const q = uiState.balanceSearch.toLowerCase();
          return item.title.toLowerCase().includes(q) || item.subtitle.toLowerCase().includes(q);
        }
        return true;
      });

      const filtIncome = filteredFeed.filter(i => i.type === 'venta').reduce((a, i) => a + i.amount, 0);
      const filtExpense = filteredFeed.filter(i => i.type === 'gasto').reduce((a, i) => a + i.amount, 0);
      const filtNet = filtIncome - filtExpense;

      return `
        <div class="space-y-4">
          ${renderActiveTripBanner()}

          <!-- 1. BLOQUE DE SALDO PRINCIPAL (HERO BANCARIO + ACCIONES RÁPIDAS) -->
          <section data-owner-only="true" class="card-surface overflow-hidden reveal-item stagger-1">
            <div class="hero-accent-bar"></div>
            <div class="p-4">
              <div class="flex items-center justify-between gap-2">
                <span class="text-[11px] font-mono uppercase tracking-wider text-slate-400">Saldo Neto (USD)</span>
                <span class="inline-flex items-center gap-1.5 text-[10px] font-mono px-2 py-0.5 rounded-full bg-elevated border border-line text-slate-300">
                  <span class="w-1.5 h-1.5 rounded-full ${m.netProfit >= 0 ? 'bg-emerald-fin' : 'bg-coral-fin'}"></span>
                  Al día
                </span>
              </div>

              <div class="mt-1.5 text-[32px] font-display font-bold tracking-tight tabular-nums leading-none ${profitColor}">
                ${formatUSD(m.netProfit)}
              </div>

              <div class="mt-2.5 flex items-center gap-3 text-xs tabular-nums">
                <span class="inline-flex items-center gap-1 text-emerald-fin font-medium">
                  <i data-lucide="arrow-up-right" class="w-3.5 h-3.5"></i>
                  +${formatUSD(m.totalCollected)}
                </span>
                <span class="text-slate-600">·</span>
                <span class="inline-flex items-center gap-1 text-coral-fin font-medium">
                  <i data-lucide="arrow-down-left" class="w-3.5 h-3.5"></i>
                  -${formatUSD(m.totalExpenses)}
                </span>
              </div>

              <!-- Fila de Acciones Rápidas (Operación Diaria: + Venta / - Gasto) -->
              <div class="grid grid-cols-2 gap-2.5 mt-4 pt-3.5 border-t border-line/80">
                <button type="button" data-hero-action="sale" class="touch-btn flex items-center justify-center gap-1.5 px-3 rounded-xl text-xs font-bold bg-cobalt text-[#07111C] active:bg-cobalt-hover transition-colors">
                  <i data-lucide="plus" class="w-4 h-4"></i>
                  <span>Venta</span>
                </button>
                <button type="button" data-hero-action="expense" class="touch-btn flex items-center justify-center gap-1.5 px-3 rounded-xl text-xs font-semibold bg-elevated text-slate-100 border border-line active:border-coral-fin/60 transition-colors">
                  <i data-lucide="minus-circle" class="w-4 h-4 text-coral-fin"></i>
                  <span>Gasto</span>
                </button>
              </div>
            </div>
          </section>

          <!-- 2. BANDA COMPACTA DE ALERTAS DE COBRO (COLLAPSIBLE BOFA BANNER) -->
          ${pendingSales.length > 0 ? `
            <section class="card-surface overflow-hidden border ${overdueCount > 0 ? 'border-coral-fin/40' : 'border-amber-fin/35'} reveal-item stagger-2">
              <button type="button" id="btn-toggle-alerts" class="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left ${overdueCount > 0 ? 'bg-coral-fin/10' : 'bg-amber-fin/10'}">
                <div class="flex items-center gap-2.5 min-w-0">
                  <i data-lucide="bell-ring" class="w-4 h-4 shrink-0 ${overdueCount > 0 ? 'text-coral-fin' : 'text-amber-fin'}"></i>
                  <div class="min-w-0">
                    <div class="text-xs font-semibold text-slate-100 truncate">
                      Cobros Pendientes · ${overdueCount > 0 ? `${overdueCount} vencido(s)` : `${pendingSales.length} activo(s)`}
                    </div>
                  </div>
                </div>
                <div class="flex items-center gap-2 shrink-0">
                  <span class="text-xs font-semibold tabular-nums ${overdueCount > 0 ? 'text-coral-fin' : 'text-amber-fin'}">${formatUSD(m.totalReceivable)}</span>
                  <i data-lucide="${uiState.alertsExpanded ? 'chevron-up' : 'chevron-down'}" class="w-4 h-4 text-slate-400"></i>
                </div>
              </button>

              ${uiState.alertsExpanded ? `
                <div class="divide-y divide-line">
                  ${pendingSales.map(s => {
                    const pillCls = s.dueInfo.overdue
                      ? 'text-coral-fin bg-coral-fin/12 border-coral-fin/30'
                      : 'text-amber-fin bg-amber-fin/12 border-amber-fin/30';
                    return `
                      <div class="px-3.5 py-2.5 flex items-center justify-between gap-2.5">
                        <div class="min-w-0 flex-1">
                          <div class="flex items-center gap-1.5">
                            <button data-open-client="${s.clientId}" class="text-xs font-semibold text-slate-100 truncate text-left">${escapeHTML(s.clientName)}</button>
                            <span class="text-[10px] px-1.5 py-0.5 rounded border font-mono shrink-0 ${pillCls}">${s.dueInfo.label}</span>
                          </div>
                          <div class="text-[11px] text-slate-400 truncate mt-0.5">${s.qty}x ${escapeHTML(s.productName)} · <span class="tabular-nums font-semibold text-slate-200">${formatUSD(s.balance)}</span></div>
                        </div>
                        <div class="flex items-center gap-1.5 shrink-0">
                          <button data-collect-sale="${s.id}" class="min-h-[36px] px-2.5 rounded-lg text-[11px] font-bold bg-cobalt text-[#07111C] active:bg-cobalt-hover">
                            Abonar
                          </button>
                          <button data-wa-client="${s.clientId}" data-wa-sale="${s.id}" class="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg bg-emerald-fin/15 text-emerald-fin border border-emerald-fin/30 active:bg-emerald-fin/25" aria-label="Cobrar por WhatsApp">
                            <i data-lucide="message-circle" class="w-4 h-4"></i>
                          </button>
                        </div>
                      </div>
                    `;
                  }).join('')}
                </div>
              ` : ''}
            </section>
          ` : ''}

          <!-- 3. RESUMEN DE CUENTAS ESTILO BANK OF AMERICA (LISTA BANCARIA LIMPIA) -->
          <section data-owner-only="true" class="reveal-item stagger-3">
            <div class="flex items-center justify-between px-0.5 mb-2">
              <h2 class="text-[11px] font-mono uppercase tracking-wider text-slate-400">Resumen de Cuentas</h2>
            </div>

            <div class="card-surface divide-y divide-line/80 overflow-hidden">
              <!-- Fila 2: Mercancía Neta -->
              <button type="button" data-filter-jump="mercancia" class="w-full px-3.5 py-3 flex items-center justify-between gap-3 text-left active:bg-elevated/70 transition-colors">
                <div class="flex items-center gap-3 min-w-0">
                  <span class="w-8 h-8 rounded-lg bg-cobalt/12 text-cobalt flex items-center justify-center shrink-0">
                    <i data-lucide="package" class="w-4 h-4"></i>
                  </span>
                  <div class="min-w-0">
                    <div class="text-sm font-semibold text-slate-100">Mercancía Neta</div>
                    <div class="text-[11px] text-slate-400 truncate">Consolas y accesorios</div>
                  </div>
                </div>
                <div class="flex items-center gap-1.5 shrink-0">
                  <span class="text-sm font-semibold tabular-nums text-cobalt">${formatUSD(m.merchandiseExpenses)}</span>
                  <i data-lucide="chevron-right" class="w-4 h-4 text-slate-500"></i>
                </div>
              </button>

              <!-- Fila 3: Gastos Operativos -->
              <button type="button" data-filter-jump="operativos" class="w-full px-3.5 py-3 flex items-center justify-between gap-3 text-left active:bg-elevated/70 transition-colors">
                <div class="flex items-center gap-3 min-w-0">
                  <span class="w-8 h-8 rounded-lg bg-coral-fin/12 text-coral-fin flex items-center justify-center shrink-0">
                    <i data-lucide="receipt" class="w-4 h-4"></i>
                  </span>
                  <div class="min-w-0">
                    <div class="text-sm font-semibold text-slate-100">Gastos Operativos</div>
                    <div class="text-[11px] text-slate-400 tabular-nums truncate">
                      USA ${formatUSD(m.opExpensesUSA)} · VZLA ${formatUSD(m.opExpensesVZLA)}
                    </div>
                  </div>
                </div>
                <div class="flex items-center gap-1.5 shrink-0">
                  <span class="text-sm font-semibold tabular-nums text-coral-fin">${formatUSD(m.totalOpExpenses)}</span>
                  <i data-lucide="chevron-right" class="w-4 h-4 text-slate-500"></i>
                </div>
              </button>

              <!-- Fila 4: Por Cobrar -->
              <button type="button" data-goto-pending="true" class="w-full px-3.5 py-3 flex items-center justify-between gap-3 text-left active:bg-elevated/70 transition-colors">
                <div class="flex items-center gap-3 min-w-0">
                  <span class="w-8 h-8 rounded-lg ${overdueCount > 0 ? 'bg-coral-fin/12 text-coral-fin' : 'bg-amber-fin/12 text-amber-fin'} flex items-center justify-center shrink-0">
                    <i data-lucide="clock" class="w-4 h-4"></i>
                  </span>
                  <div class="min-w-0">
                    <div class="text-sm font-semibold text-slate-100">Por Cobrar</div>
                    <div class="text-[11px] text-slate-400 truncate">
                      ${pendingSales.length === 0 ? 'Sin saldos pendientes' : `${pendingSales.length} cuenta(s)${overdueCount > 0 ? ` · ${overdueCount} vencida(s)` : ''}`}
                    </div>
                  </div>
                </div>
                <div class="flex items-center gap-1.5 shrink-0">
                  <span class="text-sm font-semibold tabular-nums ${m.totalReceivable > 0 ? (overdueCount > 0 ? 'text-coral-fin' : 'text-amber-fin') : 'text-slate-400'}">${formatUSD(m.totalReceivable)}</span>
                  <i data-lucide="chevron-right" class="w-4 h-4 text-slate-500"></i>
                </div>
              </button>

              <!-- Fila 5: Lotes EE. UU. -->
              <button type="button" data-goto="inventario" class="w-full px-3.5 py-3 flex items-center justify-between gap-3 text-left active:bg-elevated/70 transition-colors">
                <div class="flex items-center gap-3 min-w-0">
                  <span class="w-8 h-8 rounded-lg bg-cobalt/12 text-cobalt flex items-center justify-center shrink-0">
                    <i data-lucide="plane" class="w-4 h-4"></i>
                  </span>
                  <div class="min-w-0">
                    <div class="text-sm font-semibold text-slate-100">Lotes EE. UU.</div>
                    <div class="text-[11px] text-slate-400 tabular-nums truncate">
                      ${activeBatchesCount === 0 ? 'Sin envíos en tránsito' : `${activeBatchesCount} lote(s) · ${m.totalTransitUnits} uds en camino`}
                    </div>
                  </div>
                </div>
                <div class="flex items-center gap-1.5 shrink-0">
                  <span class="text-xs font-semibold tabular-nums ${m.totalTransitUnits > 0 ? 'text-cobalt' : 'text-slate-400'}">${m.totalTransitUnits > 0 ? `${m.totalTransitUnits} uds` : 'Al día'}</span>
                  <i data-lucide="chevron-right" class="w-4 h-4 text-slate-500"></i>
                </div>
              </button>
            </div>
          </section>

          <!-- 4. EXTRACTO BANCARIO PLANO (FILTRO ÚNICO + FILAS LIMPIAS SIN PAPELERA) -->
          <section class="space-y-2.5 reveal-item stagger-4">
            <div class="flex items-center justify-between gap-2 px-0.5">
              <div class="flex items-center gap-2 min-w-0">
                <h2 class="text-[11px] font-mono uppercase tracking-wider text-slate-400 truncate">Movimientos</h2>
                <span class="text-[11px] text-slate-500 tabular-nums shrink-0">${filteredFeed.length}</span>
              </div>

              <button id="btn-toggle-ledger-filters" type="button" class="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium shrink-0 border transition-colors ${
                uiState.balanceFiltersOpen || activeAdvCount > 0 || uiState.balanceFilter !== 'todos'
                  ? 'bg-elevated text-slate-100 border-cobalt/50'
                  : 'bg-surface text-slate-300 border-line'
              }">
                <i data-lucide="sliders-horizontal" class="w-3.5 h-3.5 text-cobalt"></i>
                <span>Filtrar</span>
                ${(activeAdvCount + (uiState.balanceFilter !== 'todos' ? 1 : 0)) > 0 ? `<span class="w-4 h-4 rounded-full bg-cobalt text-[#07111C] text-[10px] flex items-center justify-center font-mono font-bold">${activeAdvCount + (uiState.balanceFilter !== 'todos' ? 1 : 0)}</span>` : ''}
              </button>
            </div>

            <!-- Panel de Filtros Colapsable (Chips + Buscador + Categoría + Fechas) -->
            ${uiState.balanceFiltersOpen ? `
              <div class="card-surface p-3.5 space-y-3">
                <div class="grid grid-cols-4 gap-1.5">
                  ${[
                    { id: 'todos', label: 'Todos' },
                    { id: 'ventas', label: 'Ventas' },
                    { id: 'mercancia', label: 'Mercancía' },
                    { id: 'operativos', label: 'Operativos' },
                  ].map(f => `
                    <button type="button" data-balance-filter="${f.id}" class="py-2 rounded-lg text-[11px] font-semibold border transition-colors truncate px-1 ${
                      uiState.balanceFilter === f.id
                        ? 'bg-cobalt/15 text-cobalt border-cobalt/45'
                        : 'bg-elevated text-slate-400 border-line'
                    }">${f.label}</button>
                  `).join('')}
                </div>

                <div class="relative">
                  <i data-lucide="search" class="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2"></i>
                  <input id="balance-search-input" type="text" value="${escapeHTML(uiState.balanceSearch)}" placeholder="Buscar cliente o concepto..." class="input-field w-full pl-10 pr-3 text-sm" />
                </div>

                <select id="balance-cat-select" data-hl-title="Filtrar por categoría" class="input-field w-full text-sm">
                  <option value="todas" ${uiState.balanceCategory === 'todas' ? 'selected' : ''}>Todas las categorías</option>
                  <option value="Cobro" ${uiState.balanceCategory === 'Cobro' ? 'selected' : ''}>Cobros de Ventas</option>
                  <option value="Mercancía Neta" ${uiState.balanceCategory === 'Mercancía Neta' ? 'selected' : ''}>Mercancía Neta</option>
                  <option value="Operativo EE. UU." ${uiState.balanceCategory === 'Operativo EE. UU.' ? 'selected' : ''}>Operativo EE. UU.</option>
                  <option value="Operativo VZLA" ${uiState.balanceCategory === 'Operativo VZLA' ? 'selected' : ''}>Operativo VZLA</option>
                </select>

                <div class="grid grid-cols-2 gap-2.5">
                  <input id="balance-date-from" type="date" value="${uiState.balanceDateFrom}" data-hl-title="Fecha desde" data-hl-placeholder="Desde" data-hl-clearable="true" class="input-field text-xs tabular-nums" />
                  <input id="balance-date-to" type="date" value="${uiState.balanceDateTo}" data-hl-title="Fecha hasta" data-hl-placeholder="Hasta" data-hl-clearable="true" class="input-field text-xs tabular-nums" />
                </div>

                ${(activeAdvCount > 0 || uiState.balanceFilter !== 'todos') ? `
                  <button type="button" id="btn-clear-ledger-filters" class="w-full touch-btn flex items-center justify-center gap-1.5 rounded-xl text-xs font-medium bg-elevated text-slate-300 border border-line">
                    <i data-lucide="rotate-ccw" class="w-3.5 h-3.5"></i>
                    <span>Limpiar filtros</span>
                  </button>
                ` : ''}
              </div>
            ` : ''}

            <!-- Contenedor Plano de Extracto Bancario -->
            <div class="card-surface overflow-hidden">
              <!-- Barra compacta de totales filtrados -->
              ${(filteredFeed.length > 0 && (activeAdvCount > 0 || uiState.balanceFilter !== 'todos')) ? `
                <div class="px-3.5 py-2 bg-elevated/60 border-b border-line flex items-center justify-between text-[11px] tabular-nums">
                  <span class="text-emerald-fin">+${formatUSD(filtIncome)}</span>
                  <span class="text-coral-fin">-${formatUSD(filtExpense)}</span>
                  <span class="font-semibold ${filtNet >= 0 ? 'text-slate-100' : 'text-coral-fin'}">Neto ${formatUSD(filtNet)}</span>
                </div>
              ` : ''}

              ${filteredFeed.length === 0 ? `
                <div class="px-4 py-8 text-center">
                  <p class="text-xs font-medium text-slate-400">Sin movimientos registrados</p>
                  <p class="text-[11px] text-slate-500 mt-1">Usa <strong>+ Venta</strong> o <strong>- Gasto</strong> arriba para registrar tu primera operación.</p>
                </div>
              ` : `
                <div id="ledger-extract-list" class="divide-y divide-line/80">
                  ${filteredFeed.slice(0, 50).map(item => {
                    const isMerch = item.type === 'gasto' && normalizeExpenseCategory(item.category) === 'Mercancía Neta';
                    const iconWrapCls = item.type === 'venta'
                      ? 'bg-emerald-fin/12 text-emerald-fin'
                      : isMerch
                        ? 'bg-cobalt/15 text-cobalt'
                        : 'bg-coral-fin/12 text-coral-fin';
                    const iconName = item.type === 'venta' ? 'arrow-up-right' : isMerch ? 'package' : 'arrow-down-left';
                    const amtCls = item.type === 'venta' ? 'text-emerald-fin' : isMerch ? 'text-cobalt' : 'text-coral-fin';
                    return `
                    <button type="button" data-open-ledger="${escapeHTML(item.id)}" data-ledger-type="${escapeHTML(item.type)}" data-ledger-parent="${escapeHTML(item.parentId)}" class="w-full px-3.5 py-3 flex items-center justify-between gap-2.5 text-left active:bg-elevated/50 transition-colors">
                      <div class="flex items-center gap-2.5 min-w-0">
                        <div class="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${iconWrapCls}">
                          <i data-lucide="${iconName}" class="w-4 h-4"></i>
                        </div>
                        <div class="min-w-0">
                          <div class="text-xs font-medium text-slate-100 truncate">${escapeHTML(item.title)}</div>
                          <div class="text-[11px] text-slate-500 flex items-center gap-1.5 mt-0.5">
                            <span class="tabular-nums shrink-0">${formatDateShort(item.date)}</span>
                            <span>·</span>
                            <span class="truncate">${escapeHTML(item.type === 'gasto' ? normalizeExpenseCategory(item.category) : item.subtitle)}</span>
                          </div>
                        </div>
                      </div>
                      <span class="text-xs font-semibold tabular-nums shrink-0 ${amtCls}">
                        ${item.type === 'venta' ? '+' : '-'}${formatUSD(item.amount)}
                      </span>
                    </button>
                  `;
                  }).join('')}
                </div>
              `}
            </div>
          </section>
        </div>
      `;
    }
    /* --- VIEW 2: LOTES EE. UU. + ARCHIVO (INDEXEDDB) + PRECIOS BASE --- */
    function renderInventoryView() {
      const m = getGlobalMetrics();
      const activeBatches = state.batches.filter(b => b.items.some(it => it.qtyOrdered > it.qtyReceived)).length;
      const cutoff12m = getTwelveMonthsAgoISO();
      const imported12mUnits = state.batches
        .filter(b => b.purchaseDate && b.purchaseDate >= cutoff12m)
        .reduce((acc, b) => acc + b.items.reduce((x, it) => x + (Number(it.qtyOrdered) || 0), 0), 0);

      return `
        <div class="space-y-3.5 reveal-item">
          <!-- 2-Tab Segmented Control: Lotes | Archivo -->
          <div class="grid grid-cols-2 gap-1 rounded-xl bg-surface p-1 border border-line">
            <button type="button" data-inv-tab="lotes" class="touch-btn rounded-lg text-xs font-semibold transition-colors truncate px-2 ${
              uiState.invTab === 'lotes' ? 'bg-elevated text-cobalt border border-line/80' : 'text-slate-400'
            }">Lotes (${state.batches.length})</button>
            <button type="button" data-inv-tab="archivo" class="touch-btn rounded-lg text-xs font-semibold transition-colors truncate px-2 ${
              uiState.invTab === 'archivo' ? 'bg-elevated text-cobalt border border-line/80' : 'text-slate-400'
            }">Archivo (${invoiceCache.length})</button>
          </div>

          ${uiState.invTab === 'lotes' ? `
            <div class="card-surface px-3.5 py-2.5 flex items-center justify-between text-xs tabular-nums">
              <div class="flex items-center gap-2">
                <span class="w-2 h-2 rounded-full bg-amber-fin"></span>
                <span class="text-slate-400">En camino:</span>
                <strong class="text-amber-fin">${m.totalTransitUnits} uds</strong>
                ${activeBatches > 0 ? `<span class="text-slate-500">(${activeBatches})</span>` : ''}
              </div>
              <div class="flex items-center gap-2">
                <span class="w-2 h-2 rounded-full bg-cobalt"></span>
                <span class="text-slate-400">Últ. 12m:</span>
                <strong class="text-slate-100">${imported12mUnits} uds</strong>
              </div>
            </div>

            ${getActiveTrip() ? `
              ${renderActiveTripBanner()}
              <button id="btn-new-batch" class="w-full touch-btn flex items-center justify-center gap-2 rounded-xl text-xs font-semibold bg-surface text-slate-200 border border-line active:bg-elevated transition-colors">
                <i data-lucide="package-plus" class="w-4 h-4 text-cobalt"></i>
                <span>+ Lote Manual</span>
              </button>
            ` : `
              <div class="grid grid-cols-2 gap-2.5">
                <button type="button" id="btn-start-trip" class="touch-btn flex items-center justify-center gap-1.5 px-3 rounded-xl text-xs font-bold bg-cobalt text-[#07111C] active:bg-cobalt-hover transition-colors">
                  <i data-lucide="plane-takeoff" class="w-4 h-4 shrink-0"></i>
                  <span class="truncate">Iniciar Viaje</span>
                </button>
                <button id="btn-new-batch" class="touch-btn flex items-center justify-center gap-1.5 px-3 rounded-xl text-xs font-semibold bg-surface text-slate-100 border border-line active:bg-elevated transition-colors">
                  <i data-lucide="package-plus" class="w-4 h-4 text-cobalt shrink-0"></i>
                  <span class="truncate">Lote Manual</span>
                </button>
              </div>
            `}

            ${renderBatchesCards()}
          ` : renderArchiveTab()}
        </div>
      `;
    }

    function renderArchiveTab() {
      const totalBytes = getArchiveTotalBytes();
      const supplierOptionsMap = new Map();
      const monthOptionsSet = new Set();
      invoiceCache.forEach(inv => {
        if (inv.supplierKey && !supplierOptionsMap.has(inv.supplierKey)) {
          supplierOptionsMap.set(inv.supplierKey, inv.supplier);
        }
        if (inv.monthKey) monthOptionsSet.add(inv.monthKey);
      });
      const supplierOptions = Array.from(supplierOptionsMap.entries()).sort((a, b) => a[1].localeCompare(b[1]));
      const monthOptions = Array.from(monthOptionsSet).sort().reverse();

      const activeAdvCount = [
        uiState.archiveSupplier !== 'todos',
        uiState.archiveMonth !== 'todos',
        Boolean(uiState.archiveSearch),
      ].filter(Boolean).length;

      const filtered = invoiceCache.filter(inv => {
        if (uiState.archiveDocType !== 'todos' && inv.docType !== uiState.archiveDocType) return false;
        if (uiState.archiveSupplier !== 'todos' && inv.supplierKey !== uiState.archiveSupplier) return false;
        if (uiState.archiveMonth !== 'todos' && inv.monthKey !== uiState.archiveMonth) return false;
        if (uiState.archiveSearch) {
          const q = uiState.archiveSearch.toLowerCase();
          const batch = inv.linkedBatchId ? state.batches.find(b => b.id === inv.linkedBatchId) : null;
          const haystack = [
            inv.supplier,
            inv.invoiceNumber || '',
            inv.docType || '',
            inv.notes || '',
            batch ? batch.code : '',
          ].join(' ').toLowerCase();
          return haystack.includes(q);
        }
        return true;
      });

      // Group filtered invoices by monthKey (newest first)
      const groupsMap = new Map();
      filtered.forEach(inv => {
        const mk = inv.monthKey || (inv.docDate ? inv.docDate.slice(0, 7) : 'sin-fecha');
        if (!groupsMap.has(mk)) groupsMap.set(mk, []);
        groupsMap.get(mk).push(inv);
      });
      const groupedEntries = Array.from(groupsMap.entries()).sort((a, b) => b[0].localeCompare(a[0]));

      return `
        <div class="space-y-3.5">
          <!-- Compact Storage Status Bar -->
          <div class="card-surface px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs tabular-nums">
            <div class="flex items-center gap-2 min-w-0">
              <span class="w-2 h-2 rounded-full ${invoicesError ? 'bg-coral-fin' : 'bg-emerald-fin'} shrink-0"></span>
              <span class="text-slate-100 font-semibold">${invoiceCache.length} doc(s)</span>
              <span class="text-slate-500">·</span>
              <span class="text-slate-400 truncate">${formatBytes(totalBytes)}</span>
            </div>
            <button type="button" id="btn-arch-ai-status" class="inline-flex items-center gap-1.5 text-[10px] font-mono px-2 py-0.5 rounded border shrink-0 transition-colors ${
              isAIConfigured()
                ? 'bg-emerald-fin/12 border-emerald-fin/35 text-emerald-fin'
                : 'bg-cobalt/15 border-cobalt/40 text-cobalt'
            }">
              <i data-lucide="sparkles" class="w-3 h-3"></i>
              <span>${isAIConfigured() ? 'IA lista' : 'Config. IA'}</span>
            </button>
          </div>

          ${invoiceCameraReturnWarning ? `
            <div class="p-3 rounded-xl bg-amber-fin/12 border border-amber-fin/45 text-slate-100 text-xs space-y-2">
              <div class="flex items-start gap-2">
                <i data-lucide="alert-triangle" class="w-4 h-4 text-amber-fin shrink-0 mt-0.5"></i>
                <span class="leading-relaxed">${escapeHTML(invoiceCameraReturnWarning)}</span>
              </div>
              <div class="grid grid-cols-2 gap-2">
                <label for="invoice-gallery-input" id="lbl-warn-gallery" class="min-h-[38px] flex items-center justify-center gap-1.5 rounded-lg text-[11px] font-bold bg-cobalt text-[#07111C] cursor-pointer">
                  <i data-lucide="image-plus" class="w-3.5 h-3.5"></i>
                  <span>Elegir de Galería</span>
                </label>
                <button type="button" id="btn-warn-dismiss" class="min-h-[38px] rounded-lg text-[11px] font-medium bg-elevated text-slate-300 border border-line">Cerrar aviso</button>
              </div>
            </div>
          ` : ''}

          ${invoicesError ? `
            <div class="p-3 rounded-xl bg-coral-fin/12 border border-coral-fin/40 text-coral-fin text-xs flex items-start gap-2">
              <i data-lucide="alert-circle" class="w-4 h-4 shrink-0 mt-0.5"></i>
              <span>${escapeHTML(invoicesError)}. Si usas modo incógnito, el navegador puede restringir el archivo local de fotos.</span>
            </div>
          ` : ''}

          <!-- Capture / Upload Actions (Native <label> or Live Camera on HTTPS) -->
          <div class="grid grid-cols-2 gap-2.5">
            ${canUseLiveCamera() ? `
              <button type="button" id="btn-inv-camera" class="touch-btn flex items-center justify-center gap-2 rounded-xl text-xs font-bold bg-cobalt text-[#07111C] active:bg-cobalt-hover transition-colors">
                <i data-lucide="camera" class="w-4 h-4"></i>
                <span>Tomar Foto</span>
              </button>
            ` : `
              <label for="invoice-camera-input" id="lbl-inv-camera" class="touch-btn flex items-center justify-center gap-2 rounded-xl text-xs font-bold bg-cobalt text-[#07111C] active:bg-cobalt-hover transition-colors cursor-pointer">
                <i data-lucide="camera" class="w-4 h-4"></i>
                <span>Tomar Foto</span>
              </label>
            `}
            <label for="invoice-gallery-input" id="lbl-inv-gallery" class="touch-btn flex items-center justify-center gap-2 rounded-xl text-xs font-semibold bg-surface text-slate-100 border border-line active:bg-elevated transition-colors cursor-pointer">
              <i data-lucide="image-plus" class="w-4 h-4 text-cobalt"></i>
              <span>Subir Imagen</span>
            </label>
          </div>

          <!-- Quick Doc-Type Chips + Collapsible Filters Toggle -->
          <div class="flex items-center justify-between gap-2">
            <div class="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              ${[
                { id: 'todos', label: 'Todos' },
                { id: 'Mercancía Neta', label: 'Mercancía' },
                { id: 'Courier / Envío', label: 'Courier' },
                { id: 'Operativo EE. UU.', label: 'Op. USA' },
                { id: 'Operativo VZLA', label: 'Op. VZLA' },
                { id: 'Otro', label: 'Otro' },
              ].map(f => `
                <button type="button" data-arch-type="${f.id}" class="px-3 py-1.5 rounded-lg text-xs font-medium shrink-0 border transition-colors ${
                  uiState.archiveDocType === f.id
                    ? 'bg-cobalt/15 text-cobalt border-cobalt/45'
                    : 'bg-surface text-slate-400 border-line'
                }">${f.label}</button>
              `).join('')}
            </div>

            <button type="button" id="btn-toggle-arch-filters" class="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium shrink-0 border transition-colors ${
              uiState.archiveFiltersOpen || activeAdvCount > 0
                ? 'bg-elevated text-slate-100 border-cobalt/50'
                : 'bg-surface text-slate-300 border-line'
            }">
              <i data-lucide="sliders-horizontal" class="w-3.5 h-3.5 text-cobalt"></i>
              <span>Filtros</span>
              ${activeAdvCount > 0 ? `<span class="w-4 h-4 rounded-full bg-cobalt text-[#07111C] text-[10px] flex items-center justify-center font-mono font-bold">${activeAdvCount}</span>` : ''}
            </button>
          </div>

          <!-- Collapsible Advanced Filters (Distribuidor / Mes / Búsqueda) -->
          ${uiState.archiveFiltersOpen ? `
            <div class="card-surface p-3.5 space-y-3">
              <div class="relative">
                <i data-lucide="search" class="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2"></i>
                <input id="archive-search-input" type="text" value="${escapeHTML(uiState.archiveSearch)}" placeholder="Buscar distribuidor, N.º o nota..." class="input-field w-full pl-10 pr-3 text-sm" />
              </div>

              <div class="grid grid-cols-2 gap-2.5">
                <select id="archive-supplier-select" data-hl-title="Filtrar por distribuidor" class="input-field w-full text-xs">
                  <option value="todos" ${uiState.archiveSupplier === 'todos' ? 'selected' : ''}>Todos los distribuidores</option>
                  ${supplierOptions.map(([key, label]) => `<option value="${escapeHTML(key)}" ${uiState.archiveSupplier === key ? 'selected' : ''}>${escapeHTML(label)}</option>`).join('')}
                </select>

                <select id="archive-month-select" data-hl-title="Filtrar por mes" class="input-field w-full text-xs">
                  <option value="todos" ${uiState.archiveMonth === 'todos' ? 'selected' : ''}>Todos los meses</option>
                  ${monthOptions.map(mk => `<option value="${mk}" ${uiState.archiveMonth === mk ? 'selected' : ''}>${formatMonthLabel(mk)}</option>`).join('')}
                </select>
              </div>

              ${(activeAdvCount > 0 || uiState.archiveDocType !== 'todos') ? `
                <button type="button" id="btn-clear-arch-filters" class="w-full touch-btn flex items-center justify-center gap-1.5 rounded-xl text-xs font-medium bg-elevated text-slate-300 border border-line">
                  <i data-lucide="rotate-ccw" class="w-3.5 h-3.5"></i>
                  <span>Limpiar filtros</span>
                </button>
              ` : ''}
            </div>
          ` : ''}

          <!-- Grouped BofA Flat List -->
          ${!invoicesLoaded ? `
            <div class="card-surface p-8 text-center text-xs text-slate-400">Cargando archivo local...</div>
          ` : invoiceCache.length === 0 ? `
            <div class="card-surface p-7 text-center space-y-2">
              <i data-lucide="folder-archive" class="w-9 h-9 text-slate-600 mx-auto"></i>
              <p class="text-sm font-medium text-slate-200">Tu archivo está vacío</p>
              <p class="text-[11px] text-slate-500 leading-relaxed">Toma foto o sube tus facturas de EE. UU. o recibos de courier. Se comprimen y guardan de forma ordenada por distribuidor y mes en este teléfono.</p>
            </div>
          ` : filtered.length === 0 ? `
            <div class="card-surface p-7 text-center text-xs text-slate-500">No hay facturas que coincidan con estos filtros.</div>
          ` : `
            <div class="space-y-3">
              ${groupedEntries.map(([mk, list]) => {
                const groupLabel = mk === 'sin-fecha' ? 'Sin fecha' : formatMonthLabel(mk);
                return `
                  <section class="space-y-1.5">
                    <div class="flex items-center justify-between px-0.5">
                      <h3 class="text-[10px] font-mono uppercase tracking-wider text-slate-400">${escapeHTML(groupLabel)}</h3>
                      <span class="text-[10px] font-mono text-slate-500">${list.length} doc(s)</span>
                    </div>
                    <div class="card-surface divide-y divide-line/80 overflow-hidden">
                      ${list.map(inv => {
                        const thumb = inv.thumbDataUrl || getInvoiceImageUrl(inv);
                        const linkedBatch = inv.linkedBatchId ? state.batches.find(b => b.id === inv.linkedBatchId) : null;
                        const amtColor = inv.docType === 'Mercancía Neta' ? 'text-cobalt' : inv.docType === 'Courier / Envío' ? 'text-amber-fin' : (inv.docType === 'Operativo EE. UU.' || inv.docType === 'Operativo VZLA') ? 'text-coral-fin' : 'text-slate-200';
                        return `
                          <button type="button" data-open-invoice="${escapeHTML(inv.id)}" class="w-full px-3 py-2.5 flex items-center gap-3 text-left active:bg-elevated/60 transition-colors">
                            ${thumb ? `<img src="${thumb}" alt="Factura ${escapeHTML(inv.supplier)}" class="inv-thumb" loading="lazy" />` : `<div class="inv-thumb flex items-center justify-center text-slate-600"><i data-lucide="file-image" class="w-5 h-5"></i></div>`}
                            <div class="min-w-0 flex-1 space-y-1">
                              <div class="flex items-center gap-1.5 min-w-0">
                                <span class="text-sm font-semibold text-slate-100 truncate">${escapeHTML(inv.supplier)}</span>
                                ${inv.invoiceNumber ? `<span class="text-[10px] font-mono text-slate-400 shrink-0">#${escapeHTML(inv.invoiceNumber)}</span>` : ''}
                              </div>
                              <div class="flex flex-wrap items-center gap-1.5 text-[10px]">
                                <span class="px-1.5 py-0.5 rounded border font-mono ${getDocTypeBadgeClasses(inv.docType)}">${escapeHTML(getDocTypeShortLabel(inv.docType))}</span>
                                <span class="text-slate-500 tabular-nums">${formatDateShort(inv.docDate)}</span>
                                ${inv.aiStatus === 'ia' ? `<span class="px-1.5 py-0.5 rounded bg-cobalt/12 text-cobalt border border-cobalt/30 font-mono">IA</span>` : ''}
                                ${linkedBatch ? `<span class="px-1.5 py-0.5 rounded bg-emerald-fin/12 text-emerald-fin border border-emerald-fin/30 font-mono">${escapeHTML(linkedBatch.code)}</span>` : ''}
                              </div>
                            </div>
                            <div class="flex items-center gap-1.5 shrink-0">
                              <div class="text-right">
                                ${typeof inv.totalAmount === 'number' && !Number.isNaN(inv.totalAmount) ? `<div class="text-xs font-semibold tabular-nums ${amtColor}">${formatUSD(inv.totalAmount)}</div>` : ''}
                                <div class="text-[10px] text-slate-500 tabular-nums">${formatBytes(inv.sizeBytes)}</div>
                              </div>
                              <i data-lucide="chevron-right" class="w-4 h-4 text-slate-500"></i>
                            </div>
                          </button>
                        `;
                      }).join('')}
                    </div>
                  </section>
                `;
              }).join('')}
            </div>
          `}

          <p class="text-[10px] text-slate-500 text-center leading-relaxed px-2 pt-1">
            Almacenado localmente en este teléfono (IndexedDB). El respaldo en la nube (Firebase) y la lectura automática con IA se integrarán en las siguientes fases.
          </p>
        </div>
      `;
    }

    function renderCatalogCards() {
      return `
        <div class="card-surface divide-y divide-line/80 overflow-hidden">
          ${state.products.map(p => `
            <button type="button" data-edit-price="${p.id}" class="w-full px-3.5 py-3 flex items-center justify-between gap-3 text-left active:bg-elevated/60 transition-colors">
              <div class="min-w-0 flex-1">
                <div class="text-sm font-medium text-slate-100 truncate">${escapeHTML(p.name)}</div>
                <div class="text-[11px] text-slate-500 mt-0.5">${escapeHTML(p.category)}${p.stockTransit > 0 ? ` · <span class="text-amber-fin tabular-nums">${p.stockTransit} en camino</span>` : ''}</div>
              </div>
              <div class="flex items-center gap-2 shrink-0">
                <div class="text-right">
                  <div class="text-sm font-semibold text-slate-100 tabular-nums">${formatUSD(p.basePrice)}</div>
                  <div class="text-[10px] text-slate-500">Editar precio</div>
                </div>
                <i data-lucide="chevron-right" class="w-4 h-4 text-slate-500"></i>
              </div>
            </button>
          `).join('')}
        </div>
      `;
    }

    function renderBatchesCards() {
      if (state.batches.length === 0) {
        return `
          <div class="card-surface p-8 text-center">
            <i data-lucide="package" class="w-8 h-8 text-slate-600 mx-auto mb-2"></i>
            <p class="text-xs font-medium text-slate-300">Sin lotes registrados</p>
            <p class="text-[11px] text-slate-500 mt-1">Toca <strong>Registrar Nuevo Lote EE. UU.</strong> arriba cuando despaches mercancía.</p>
          </div>
        `;
      }

      return `
        <div class="space-y-2.5">
          ${state.batches.map(b => {
            const totalOrdered = b.items.reduce((a, i) => a + i.qtyOrdered, 0);
            const totalReceived = b.items.reduce((a, i) => a + i.qtyReceived, 0);
            const pct = totalOrdered > 0 ? Math.round((totalReceived / totalOrdered) * 100) : 0;
            const isTripActive = Boolean(state.activeTrip && state.activeTrip.batchId === b.id);
            const isEmptyTrip = totalOrdered === 0;
            const isComplete = !isEmptyTrip && totalReceived >= totalOrdered;
            const statusText = isTripActive
              ? 'Viaje Activo'
              : isEmptyTrip
                ? 'Sin ítems'
                : isComplete ? 'Recibido' : totalReceived > 0 ? 'Parcial' : 'En Tránsito';
            const statusCls = isTripActive
              ? 'bg-cobalt/15 text-cobalt border-cobalt/45'
              : isEmptyTrip
                ? 'bg-elevated text-slate-400 border-line'
                : isComplete
                  ? 'bg-emerald-fin/15 text-emerald-fin border-emerald-fin/30'
                  : totalReceived > 0
                    ? 'bg-cobalt/15 text-cobalt border-cobalt/35'
                    : 'bg-amber-fin/15 text-amber-fin border-amber-fin/30';
            const linkedInvs = getInvoicesForBatch(b);
            const isHL = highlightBatchId === b.id;

            return `
              <div data-batch-card="${escapeHTML(b.id)}" class="card-surface overflow-hidden ${isHL ? 'batch-highlight' : ''}">
                <div class="px-3.5 py-3 flex items-center justify-between gap-2 bg-elevated/40 border-b border-line">
                  <div class="min-w-0">
                    <div class="flex items-center gap-2">
                      <span class="font-display font-semibold text-xs text-slate-100">${escapeHTML(b.code)}</span>
                      <span class="text-[10px] px-1.5 py-0.5 rounded font-mono border ${statusCls}">${statusText}</span>
                    </div>
                    <div class="text-[11px] text-slate-400 truncate mt-0.5">${escapeHTML(b.supplier)}</div>
                  </div>
                  <div class="text-right shrink-0">
                    <div class="text-sm font-semibold text-slate-100 tabular-nums">${formatUSD(b.totalCost)}</div>
                    <div class="text-[10px] text-slate-500 tabular-nums">${formatDateShort(b.purchaseDate)}</div>
                  </div>
                </div>

                <div class="p-3.5 space-y-2.5">
                  <div>
                    <div class="flex items-center justify-between text-[11px] mb-1">
                      <span class="text-slate-400">${b.etaDate ? `ETA: ${formatDateShort(b.etaDate)}` : 'Progreso de llegada'}</span>
                      <span class="tabular-nums font-medium text-slate-200">${totalReceived}/${totalOrdered} uds (${pct}%)</span>
                    </div>
                    <div class="w-full h-1.5 rounded-full bg-base overflow-hidden">
                      <div class="h-full rounded-full ${isComplete ? 'bg-emerald-fin' : 'bg-cobalt'}" style="width: ${pct}%"></div>
                    </div>
                  </div>

                  <div class="divide-y divide-line/50">
                    ${b.items.map(it => {
                      const prod = state.products.find(p => p.id === it.productId);
                      const hasCost = typeof it.unitCost === 'number' && !Number.isNaN(it.unitCost);
                      const lineSub = hasCost ? (Number(it.qtyOrdered) || 0) * it.unitCost : 0;
                      return `
                        <div class="py-1.5 flex items-center justify-between gap-2 text-xs">
                          <div class="min-w-0">
                            <div class="text-slate-300 truncate">${escapeHTML(prod ? prod.name : it.productId)}</div>
                            ${hasCost ? `<div class="text-[10px] text-slate-500 tabular-nums">${formatUSD(it.unitCost)} c/u · Sub ${formatUSD(lineSub)}</div>` : ''}
                          </div>
                          <span class="tabular-nums text-slate-400 shrink-0"><strong class="text-slate-100">${it.qtyReceived}</strong>/${it.qtyOrdered}</span>
                        </div>
                      `;
                    }).join('')}
                  </div>

                  <div class="flex items-center justify-between gap-2 pt-2 border-t border-line/60">
                    <div class="flex flex-wrap items-center gap-1.5 min-w-0">
                      ${linkedInvs.map((inv, idx) => `
                        <button type="button" data-open-invoice="${escapeHTML(inv.id)}" data-return-batch="${escapeHTML(b.id)}" class="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-mono bg-cobalt/12 text-cobalt border border-cobalt/35 active:bg-cobalt/20">
                          <i data-lucide="file-image" class="w-3 h-3"></i>
                          <span>${linkedInvs.length > 1 ? `Factura ${idx + 1}` : 'Ver factura'}</span>
                        </button>
                      `).join('')}
                    </div>
                    <button type="button" data-attach-batch-inv="${escapeHTML(b.id)}" class="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-medium text-slate-300 bg-elevated border border-line active:border-cobalt/50 shrink-0">
                      <i data-lucide="camera" class="w-3 h-3 text-cobalt"></i>
                      <span>+ Factura</span>
                    </button>
                  </div>

                  ${!isComplete && !isEmptyTrip ? `
                    <button data-receive-batch="${b.id}" class="w-full touch-btn flex items-center justify-center gap-1.5 rounded-xl text-xs font-bold bg-cobalt text-[#07111C] active:bg-cobalt-hover">
                      <i data-lucide="package-check" class="w-4 h-4"></i>
                      <span>Recibir Batch</span>
                    </button>
                  ` : (isEmptyTrip && !isTripActive && linkedInvs.length === 0 ? `
                    <button type="button" data-delete-empty-batch="${escapeHTML(b.id)}" class="w-full touch-btn flex items-center justify-center gap-1.5 rounded-xl text-xs font-semibold bg-coral-fin/12 text-coral-fin border border-coral-fin/30 active:bg-coral-fin/20">
                      <i data-lucide="trash-2" class="w-4 h-4"></i>
                      <span>Eliminar lote vacío</span>
                    </button>
                  ` : '')}
                </div>
              </div>
            `;
          }).join('')}
        </div>
      `;
    }

    /* --- VIEW 3: VENTAS Y COBROS (BOFA GROUPED EXTRACT: PENDIENTES ARRIBA, PAGADAS ABAJO) --- */
    function renderSalesView() {
      const enriched = state.sales.map(s => {
        const balance = Math.max(0, Number((s.total - s.paidAmount).toFixed(2)));
        const isPaid = balance <= 0.01;
        const dueInfo = isPaid ? { label: 'Pagada', overdue: false, days: 999 } : getDueStatus(s.dueDate);
        return { ...s, balance, isPaid, dueInfo };
      });

      const filtered = enriched.filter(s => {
        if (uiState.salesStatus === 'pagadas' && !s.isPaid) return false;
        if (uiState.salesStatus === 'pendientes' && s.isPaid) return false;
        if (uiState.salesStatus === 'vencidas' && (s.isPaid || !s.dueInfo.overdue)) return false;
        if (uiState.salesSearch) {
          const q = uiState.salesSearch.toLowerCase();
          return s.clientName.toLowerCase().includes(q) || s.productName.toLowerCase().includes(q) || (s.deliveryNoteNumber || '').toLowerCase().includes(q);
        }
        return true;
      });

      const pendingList = filtered.filter(s => !s.isPaid).sort((a, b) => a.dueInfo.days - b.dueInfo.days);
      const paidList = filtered.filter(s => s.isPaid).sort((a, b) => (b.date || '').localeCompare(a.date || ''));

      return `
        <div class="space-y-3.5 reveal-item">
          <!-- 2-Tab Segmented Control: Ventas | Precios -->
          <div class="grid grid-cols-2 gap-1 rounded-xl bg-surface p-1 border border-line">
            <button type="button" data-sales-tab="ventas" class="touch-btn rounded-lg text-xs font-semibold transition-colors truncate px-2 ${
              uiState.salesTab === 'ventas' ? 'bg-elevated text-cobalt border border-line/80' : 'text-slate-400'
            }">Ventas (${state.sales.length})</button>
            <button type="button" data-sales-tab="precios" class="touch-btn rounded-lg text-xs font-semibold transition-colors truncate px-2 ${
              uiState.salesTab === 'precios' ? 'bg-elevated text-cobalt border border-line/80' : 'text-slate-400'
            }">Precios (${state.products.length})</button>
          </div>

          ${uiState.salesTab === 'precios' ? `
            <div class="flex items-center justify-between px-0.5">
              <h2 class="text-[11px] font-mono uppercase tracking-wider text-slate-400">Precios Base de Venta (USD)</h2>
              <button type="button" id="btn-new-product" class="inline-flex items-center gap-1 text-xs font-semibold text-cobalt active:opacity-80">
                <i data-lucide="plus" class="w-3.5 h-3.5"></i>
                <span>Nuevo</span>
              </button>
            </div>
            ${renderCatalogCards()}
          ` : `
          <!-- Status Chips -->
          <div class="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            ${[
              { id: 'todas', label: 'Todas' },
              { id: 'pendientes', label: 'Pendientes' },
              { id: 'vencidas', label: 'Vencidas' },
              { id: 'pagadas', label: 'Pagadas' },
            ].map(t => `
              <button type="button" data-sales-status="${t.id}" class="px-3.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap border transition-colors shrink-0 ${
                uiState.salesStatus === t.id
                  ? 'bg-cobalt/15 text-cobalt border-cobalt/45'
                  : 'bg-surface text-slate-400 border-line'
              }">${t.label}</button>
            `).join('')}
          </div>

          <div class="relative">
            <i data-lucide="search" class="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2"></i>
            <input id="sales-search-input" type="text" value="${escapeHTML(uiState.salesSearch)}" placeholder="Buscar cliente o producto..." class="input-field w-full pl-10 pr-3 text-sm" />
          </div>

          ${filtered.length === 0 ? `
            <div class="card-surface p-8 text-center text-xs text-slate-500">No hay ventas bajo este filtro.</div>
          ` : `
            ${pendingList.length > 0 ? `
              <section class="space-y-2">
                <div class="flex items-center justify-between px-0.5">
                  <h2 class="text-[11px] font-mono uppercase tracking-wider text-amber-fin">Por Cobrar (${pendingList.length})</h2>
                  <span class="text-[11px] font-semibold tabular-nums text-amber-fin">${formatUSD(pendingList.reduce((a, s) => a + s.balance, 0))}</span>
                </div>
                <div class="card-surface divide-y divide-line/80 overflow-hidden border-amber-fin/30">
                  ${pendingList.map(s => {
                    const pillCls = s.dueInfo.overdue
                      ? 'bg-coral-fin/15 text-coral-fin border-coral-fin/35'
                      : 'bg-amber-fin/15 text-amber-fin border-amber-fin/35';
                    return `
                      <div class="px-3.5 py-3 space-y-2.5">
                        <div class="flex items-start justify-between gap-2">
                          <div class="min-w-0">
                            <button data-open-client="${s.clientId}" class="text-sm font-semibold text-slate-100 text-left truncate block max-w-full">${escapeHTML(s.clientName)}</button>
                            <div class="text-xs text-slate-400 mt-0.5">${s.qty}x ${escapeHTML(s.productName)} <span class="text-slate-500 tabular-nums">@ ${formatUSD(s.unitPrice)}</span></div>
                          </div>
                          <div class="text-right shrink-0">
                            <div class="text-sm font-semibold tabular-nums ${s.dueInfo.overdue ? 'text-coral-fin' : 'text-amber-fin'}">${formatUSD(s.balance)}</div>
                            <span class="inline-block mt-0.5 text-[10px] px-1.5 py-0.5 rounded border font-mono ${pillCls}">${s.dueInfo.label}</span>
                          </div>
                        </div>
                        <div class="flex items-center justify-between gap-2">
                          <span class="text-[11px] text-slate-500 tabular-nums truncate">${s.deliveryNoteNumber ? `${escapeHTML(s.deliveryNoteNumber)} · ` : ''}${formatDateShort(s.date)} · ${formatUSD(s.total)}</span>
                          <div class="flex items-center gap-1.5 shrink-0">
                            <button type="button" data-collect-sale="${s.id}" class="min-h-[36px] px-3.5 rounded-lg text-xs font-bold bg-cobalt text-[#07111C] active:bg-cobalt-hover">
                              Abonar
                            </button>
                            <button type="button" data-sale-actions="${s.id}" class="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg bg-elevated text-slate-300 border border-line active:border-cobalt/60" aria-label="Más acciones de venta">
                              <i data-lucide="more-horizontal" class="w-4 h-4"></i>
                            </button>
                          </div>
                        </div>
                      </div>
                    `;
                  }).join('')}
                </div>
              </section>
            ` : ''}

            ${paidList.length > 0 ? `
              <section class="space-y-2">
                <div class="flex items-center justify-between px-0.5">
                  <h2 class="text-[11px] font-mono uppercase tracking-wider text-slate-400">Pagadas (${paidList.length})</h2>
                </div>
                <div class="card-surface divide-y divide-line/80 overflow-hidden">
                  ${paidList.map(s => `
                    <button type="button" data-note-sale="${s.id}" class="w-full px-3.5 py-3 flex items-center justify-between gap-2.5 text-left active:bg-elevated/50 transition-colors">
                      <div class="min-w-0">
                        <div class="text-xs font-semibold text-slate-100 truncate">${escapeHTML(s.clientName)}</div>
                        <div class="text-[11px] text-slate-400 truncate mt-0.5">${s.qty}x ${escapeHTML(s.productName)} · <span class="tabular-nums text-slate-500">${formatDateShort(s.date)}</span></div>
                      </div>
                      <div class="flex items-center gap-2 shrink-0">
                        <div class="text-right">
                          <div class="text-xs font-semibold text-emerald-fin tabular-nums">${formatUSD(s.total)}</div>
                          <div class="text-[10px] text-slate-500 font-mono">${s.deliveryNoteNumber ? `${escapeHTML(s.deliveryNoteNumber)}` : 'Pagada'}</div>
                        </div>
                        <i data-lucide="chevron-right" class="w-4 h-4 text-slate-500"></i>
                      </div>
                    </button>
                  `).join('')}
                </div>
              </section>
            ` : ''}
          `}
          `}
        </div>
      `;
    }

    /* --- VIEW 4: CLIENTES (BOFA FLAT DIRECTORY) --- */
    function renderClientsView() {
      const enriched = state.clients.map(c => ({ ...c, stats: getClientStats(c.id) }));
      const filtered = enriched.filter(c => {
        if (!uiState.clientsSearch) return true;
        const q = uiState.clientsSearch.toLowerCase();
        return c.name.toLowerCase().includes(q) || (c.phone || '').toLowerCase().includes(q) || (c.notes || '').toLowerCase().includes(q);
      });

      filtered.sort((a, b) => {
        if (uiState.clientsSort === 'revenue') return b.stats.totalBought - a.stats.totalBought;
        if (uiState.clientsSort === 'debt') return b.stats.balance - a.stats.balance;
        if (uiState.clientsSort === 'units') return b.stats.units - a.stats.units;
        return a.name.localeCompare(b.name);
      });

      return `
        <div class="space-y-3.5 reveal-item">
          <div class="space-y-2">
            <div class="relative">
              <i data-lucide="search" class="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2"></i>
              <input id="clients-search-input" type="text" value="${escapeHTML(uiState.clientsSearch)}" placeholder="Buscar cliente o teléfono..." class="input-field w-full pl-10 pr-3 text-sm" />
            </div>

            <div class="grid grid-cols-12 gap-2">
              <div class="col-span-7">
                <select id="clients-sort-select" data-hl-title="Ordenar clientes" class="input-field w-full text-xs">
                  <option value="revenue" ${uiState.clientsSort === 'revenue' ? 'selected' : ''}>Mayor facturación</option>
                  <option value="debt" ${uiState.clientsSort === 'debt' ? 'selected' : ''}>Mayor saldo pendiente</option>
                  <option value="units" ${uiState.clientsSort === 'units' ? 'selected' : ''}>Más unidades</option>
                  <option value="alpha" ${uiState.clientsSort === 'alpha' ? 'selected' : ''}>Alfabético (A-Z)</option>
                </select>
              </div>
              <button id="btn-new-client" class="col-span-5 touch-btn flex items-center justify-center gap-1.5 rounded-xl text-xs font-bold bg-cobalt text-[#07111C] active:bg-cobalt-hover">
                <i data-lucide="user-plus" class="w-4 h-4"></i>
                <span>Nuevo</span>
              </button>
            </div>
          </div>

          ${filtered.length === 0 ? `
            <div class="card-surface p-8 text-center text-xs text-slate-500">Sin clientes registrados aún.</div>
          ` : `
            <div class="card-surface divide-y divide-line/80 overflow-hidden">
              ${filtered.map(c => {
                const s = c.stats;
                const debtColor = s.balance <= 0.01 ? 'text-emerald-fin' : (s.hasOverdue ? 'text-coral-fin' : 'text-amber-fin');
                const statusTxt = s.balance <= 0.01 ? 'Al día' : `Debe ${formatUSD(s.balance)}`;

                return `
                  <div class="px-3.5 py-3 flex items-center justify-between gap-2.5">
                    <button type="button" data-open-client="${c.id}" class="min-w-0 flex-1 text-left active:opacity-80">
                      <div class="text-sm font-semibold text-slate-100 truncate">${escapeHTML(c.name)}</div>
                      <div class="text-[11px] text-slate-400 tabular-nums mt-0.5 truncate">
                        ${s.units} uds · ${s.count} compra(s) · <span class="text-slate-200 font-medium">${formatUSD(s.totalBought)}</span>
                      </div>
                    </button>

                    <div class="flex items-center gap-2 shrink-0">
                      <button type="button" data-open-client="${c.id}" class="text-right">
                        <div class="text-xs font-semibold tabular-nums ${debtColor}">${statusTxt}</div>
                        <div class="text-[10px] text-slate-500">Ver ficha</div>
                      </button>
                      ${s.balance > 0.01 ? `
                        <button type="button" data-wa-client="${c.id}" class="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg bg-emerald-fin/15 text-emerald-fin border border-emerald-fin/30" aria-label="Cobrar por WhatsApp">
                          <i data-lucide="message-circle" class="w-4 h-4"></i>
                        </button>
                      ` : `
                        <button type="button" data-open-client="${c.id}" class="p-1 text-slate-500" aria-label="Abrir ficha">
                          <i data-lucide="chevron-right" class="w-4 h-4"></i>
                        </button>
                      `}
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          `}
        </div>
      `;
    }

    /* --- VIEW 5: CIERRES DE PERIODO (COMPACT BOFA SUMMARY + BINANCE CHARTS) --- */
    function renderClosuresView() {
      const periods = getAvailablePeriods(uiState.closureMode);
      if (!periods.some(p => p.value === uiState.closurePeriod)) {
        uiState.closurePeriod = periods[0].value;
      }
      const data = getClosureData(uiState.closureMode, uiState.closurePeriod);
      const netColor = data.net >= 0 ? 'text-emerald-fin' : 'text-coral-fin';

      return `
        <div class="space-y-3.5 reveal-item">
          <!-- Period Mode Chips -->
          <div class="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            ${[
              { id: 'mensual', label: 'Mensual' },
              { id: 'trimestral', label: 'Trimestral' },
              { id: 'anual', label: 'Anual' },
              { id: 'todo', label: 'Todo' },
            ].map(m => `
              <button type="button" data-closure-mode="${m.id}" class="px-3.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap border transition-colors shrink-0 ${
                uiState.closureMode === m.id
                  ? 'bg-cobalt/15 text-cobalt border-cobalt/45'
                  : 'bg-surface text-slate-400 border-line'
              }">${m.label}</button>
            `).join('')}
          </div>

          <div class="flex items-center gap-2">
            ${uiState.closureMode !== 'todo' ? `
              <div class="flex-1">
                <select id="closure-period-select" data-hl-title="Seleccionar período" class="input-field w-full text-xs font-medium">
                  ${periods.map(p => `<option value="${p.value}" ${uiState.closurePeriod === p.value ? 'selected' : ''}>${p.label}</option>`).join('')}
                </select>
              </div>
            ` : '<div class="flex-1 text-xs text-slate-400 px-1">Histórico completo</div>'}

            <button id="btn-export-closure" class="touch-btn flex items-center justify-center gap-1.5 px-3.5 rounded-xl text-xs font-semibold bg-surface text-slate-100 border border-line shrink-0">
              <i data-lucide="file-spreadsheet" class="w-4 h-4 text-emerald-fin"></i>
              <span>Excel</span>
            </button>
          </div>

          <!-- Unified Compact KPI Summary Surface -->
          <section class="card-surface p-4 space-y-3">
            <div class="flex items-baseline justify-between gap-2">
              <div>
                <div class="text-[10px] font-mono uppercase tracking-wider text-slate-400">Utilidad Neta del Período</div>
                <div class="mt-1 text-2xl font-display font-bold tabular-nums ${netColor}">${formatUSD(data.net)}</div>
              </div>
              <div class="text-right tabular-nums">
                <div class="text-xs font-semibold ${netColor}">${data.margin.toFixed(1)}%</div>
                <div class="text-[10px] text-slate-500">Margen</div>
              </div>
            </div>

            <div class="grid grid-cols-3 gap-2 pt-3 border-t border-line text-xs tabular-nums">
              <div>
                <div class="text-[10px] text-slate-500">Ingresos</div>
                <div class="font-semibold text-emerald-fin mt-0.5">${formatUSD(data.income)}</div>
              </div>
              <div>
                <div class="text-[10px] text-slate-500">Mercancía Neta</div>
                <div class="font-semibold text-cobalt mt-0.5">${formatUSD(data.merchandiseExpenses)}</div>
              </div>
              <div>
                <div class="text-[10px] text-slate-500">Operativos</div>
                <div class="font-semibold text-coral-fin mt-0.5">${formatUSD(data.totalOpExpenses)}</div>
              </div>
            </div>

            <div class="flex items-center justify-between pt-2.5 border-t border-line/70 text-[11px] tabular-nums text-slate-400">
              <span>Op. EE. UU. <strong class="text-amber-fin">${formatUSD(data.opExpensesUSA)}</strong> · VZLA <strong class="text-slate-200">${formatUSD(data.opExpensesVZLA)}</strong></span>
              <span>Uds <strong class="text-amber-fin">${data.unitsImported}</strong>/<strong class="text-emerald-fin">${data.unitsSold}</strong></span>
            </div>
          </section>

          <!-- Bar Chart -->
          <div class="card-surface p-4">
            <h2 class="font-display font-semibold text-xs uppercase tracking-wider text-slate-400 mb-3">Ingresos vs. Gastos (USD)</h2>
            <div class="relative h-48 w-full">
              <canvas id="chart-bar-closure"></canvas>
            </div>
          </div>

          <!-- Doughnut Chart -->
          <div class="card-surface p-4">
            <h2 class="font-display font-semibold text-xs uppercase tracking-wider text-slate-400 mb-3">Distribución de Gastos</h2>
            <div class="relative h-44 w-full">
              <canvas id="chart-doughnut-closure"></canvas>
            </div>
          </div>

          <!-- Top Products Flat List -->
          <div class="card-surface overflow-hidden">
            <div class="px-4 py-2.5 border-b border-line">
              <h3 class="text-[11px] font-mono uppercase tracking-wider text-slate-400">Top Productos Vendidos</h3>
            </div>
            ${data.topProducts.length === 0 ? `
              <p class="p-4 text-xs text-slate-500 text-center">Sin ventas registradas en este período.</p>
            ` : `
              <div class="divide-y divide-line/70">
                ${data.topProducts.map(p => `
                  <div class="px-4 py-2.5 flex items-center justify-between text-xs">
                    <span class="text-slate-200 truncate pr-2">${escapeHTML(p.name)}</span>
                    <div class="flex items-center gap-3 tabular-nums shrink-0">
                      <span class="text-slate-400">${p.qty} uds</span>
                      <span class="text-emerald-fin font-semibold">${formatUSD(p.revenue)}</span>
                    </div>
                  </div>
                `).join('')}
              </div>
            `}
          </div>
        </div>
      `;
    }
    async function initClosureCharts() {
      const loaded = await ensureChartJS();
      if (!loaded || typeof Chart === 'undefined' || uiState.currentView !== 'cierres') return;
      destroyCharts();
      const data = getClosureData(uiState.closureMode, uiState.closurePeriod);

      const barCanvas = document.getElementById('chart-bar-closure');
      if (barCanvas) {
        chartInstances.bar = new Chart(barCanvas, {
          type: 'bar',
          data: {
            labels: data.chartLabels,
            datasets: [
              { label: 'Ingresos', data: data.chartIncome, backgroundColor: '#10B981', borderRadius: 5, barPercentage: 0.65 },
              { label: 'Gastos', data: data.chartExpense, backgroundColor: '#F43F5E', borderRadius: 5, barPercentage: 0.65 },
              { label: 'Neto', data: data.chartNet, type: 'line', borderColor: '#38BDF8', backgroundColor: '#38BDF8', borderWidth: 2, tension: 0.25, pointRadius: 3 },
            ],
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
              legend: { labels: { color: '#94A3B8', font: { family: 'IBM Plex Sans', size: 11 }, boxWidth: 10 } },
              tooltip: {
                backgroundColor: '#16263A', borderColor: '#233852', borderWidth: 1, titleColor: '#F1F5F9', bodyColor: '#CBD5E1',
                callbacks: { label: ctx => `${ctx.dataset.label}: ${formatUSD(ctx.parsed.y)}` },
              },
            },
            scales: {
              x: { grid: { color: 'rgba(35, 56, 82, 0.55)' }, ticks: { color: '#94A3B8', font: { family: 'IBM Plex Mono', size: 10 } } },
              y: { grid: { color: 'rgba(35, 56, 82, 0.55)' }, ticks: { color: '#94A3B8', font: { family: 'IBM Plex Mono', size: 10 }, callback: v => '$' + v } },
            },
          },
        });
      }

      const dCanvas = document.getElementById('chart-doughnut-closure');
      if (dCanvas) {
        const vals = [data.expCats['Mercancía Neta'], data.expCats['Operativo EE. UU.'], data.expCats['Operativo VZLA']];
        chartInstances.doughnut = new Chart(dCanvas, {
          type: 'doughnut',
          data: {
            labels: ['Mercancía Neta', 'Operativo EE. UU.', 'Operativo VZLA'],
            datasets: [{
              data: vals.every(v => v === 0) ? [1] : vals,
              backgroundColor: vals.every(v => v === 0) ? ['#233852'] : ['#38BDF8', '#10B981', '#F43F5E'],
              borderColor: '#0F1C2B', borderWidth: 2,
            }],
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            cutout: '64%',
            plugins: {
              legend: { position: 'bottom', labels: { color: '#94A3B8', font: { family: 'IBM Plex Sans', size: 11 }, boxWidth: 10, padding: 12 } },
              tooltip: {
                backgroundColor: '#16263A', borderColor: '#233852', borderWidth: 1,
                callbacks: { label: ctx => vals.every(v => v === 0) ? 'Sin gastos' : `${ctx.label}: ${formatUSD(ctx.parsed)}` },
              },
            },
          },
        });
      }
    }

    /* ==========================================================================
       6. QUICK SEARCH BOTTOM SHEET
       ========================================================================== */
    function openQuickSearch() {
      closeModal();
      const root = document.getElementById('search-root');
      const input = document.getElementById('search-input');
      root.classList.remove('hidden');
      root.classList.add('flex');
      attachSheetSwipeToDismiss(root.firstElementChild, closeQuickSearch, { centeredX: false });
      input.value = '';
      renderSearchResults('');
      setTimeout(() => input.focus(), 60);
    }

    function closeQuickSearch() {
      const root = document.getElementById('search-root');
      root.classList.add('hidden');
      root.classList.remove('flex');
    }

    function renderSearchResults(query) {
      const q = (query || '').trim().toLowerCase();
      const items = [];

      const actions = [
        { group: 'Acción', icon: 'plus', title: '+ Nueva Venta', subtitle: 'Registrar despacho y cobro en USD', run: () => openSaleModal() },
        { group: 'Acción', icon: 'minus-circle', title: '- Gasto Operativo', subtitle: 'Gasolina, courier, entregas o viáticos', run: () => openExpenseModal() },
        { group: 'Acción', icon: 'plane-takeoff', title: getActiveTrip() ? 'Finalizar Viaje EE. UU.' : '+ Iniciar Viaje EE. UU.', subtitle: getActiveTrip() ? 'Cerrar el viaje activo y conservar el lote' : 'Agrupar automáticamente las facturas del viaje', run: () => getActiveTrip() ? openEndTripModal() : openStartTripModal() },
        { group: 'Acción', icon: 'package-plus', title: '+ Nuevo Lote EE. UU.', subtitle: 'Cargar compra en tránsito', run: () => { uiState.currentView = 'inventario'; uiState.invTab = 'lotes'; renderApp(); openNewBatchModal(); } },
        { group: 'Acción', icon: 'camera', title: '+ Archivar Factura EE. UU.', subtitle: 'Guardar foto comprimida por distribuidor y mes', run: () => { uiState.currentView = 'inventario'; uiState.invTab = 'archivo'; renderApp(); openArchiveInvoiceModal(); } },
        { group: 'Acción', icon: 'file-spreadsheet', title: 'Exportar Excel (.xlsx)', subtitle: 'Descargar libro completo', run: () => exportFullExcel() },
      ];

      actions.forEach(a => {
        if (!q || a.title.toLowerCase().includes(q) || a.subtitle.toLowerCase().includes(q)) items.push(a);
      });

      state.clients.forEach(c => {
        if (q && (c.name.toLowerCase().includes(q) || (c.phone || '').toLowerCase().includes(q))) {
          const st = getClientStats(c.id);
          items.push({
            group: 'Cliente', icon: 'user', title: c.name,
            subtitle: `Facturado ${formatUSD(st.totalBought)} · ${st.balance > 0 ? 'Debe ' + formatUSD(st.balance) : 'Al día'}`,
            run: () => openClientDetailModal(c.id),
          });
        }
      });

      state.products.forEach(p => {
        if (q && p.name.toLowerCase().includes(q)) {
          items.push({
            group: 'Precio', icon: 'tag', title: p.name,
            subtitle: `Precio base: ${formatUSD(p.basePrice)}${p.stockTransit > 0 ? ` · ${p.stockTransit} en camino` : ''}`,
            run: () => { uiState.currentView = 'ventas'; uiState.salesTab = 'precios'; renderApp(); openEditPriceModal(p.id); },
          });
        }
      });

      if (q) {
        state.sales.forEach(s => {
          const noteCode = s.deliveryNoteNumber || '';
          if (s.clientName.toLowerCase().includes(q) || s.productName.toLowerCase().includes(q) || noteCode.toLowerCase().includes(q)) {
            items.push({
              group: noteCode || 'Venta', icon: noteCode ? 'file-text' : 'receipt',
              title: `${s.clientName} — ${s.qty}x ${s.productName}`,
              subtitle: `${formatUSD(s.total)} · ${formatDateShort(s.date)}`,
              run: () => openDeliveryNoteModal(s.id),
            });
          }
        });
      }

      if (q && invoiceCache.length > 0) {
        invoiceCache.forEach(inv => {
          const batch = inv.linkedBatchId ? state.batches.find(b => b.id === inv.linkedBatchId) : null;
          const hay = [inv.supplier, inv.invoiceNumber || '', inv.docType || '', inv.notes || '', batch ? batch.code : ''].join(' ').toLowerCase();
          if (hay.includes(q)) {
            items.push({
              group: 'Factura', icon: 'file-image',
              title: `${inv.supplier}${inv.invoiceNumber ? ` #${inv.invoiceNumber}` : ''}`,
              subtitle: `${getDocTypeShortLabel(inv.docType)} · ${formatDateShort(inv.docDate)}${typeof inv.totalAmount === 'number' ? ` · ${formatUSD(inv.totalAmount)}` : ''}`,
              run: () => openInvoiceDetailModal(inv.id),
            });
          }
        });
      }

      const list = items.slice(0, 12);
      const root = document.getElementById('search-results');
      if (list.length === 0) {
        root.innerHTML = `<div class="p-6 text-center text-xs text-slate-500">Sin resultados para "${escapeHTML(query)}"</div>`;
        return;
      }

      root.innerHTML = list.map((it, idx) => `
        <button data-s-idx="${idx}" class="w-full touch-target flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl text-left text-slate-200 active:bg-elevated">
          <div class="flex items-center gap-3 min-w-0">
            <i data-lucide="${it.icon}" class="w-4 h-4 text-cobalt shrink-0"></i>
            <div class="min-w-0">
              <div class="text-sm font-medium truncate">${escapeHTML(it.title)}</div>
              <div class="text-[11px] text-slate-400 truncate">${escapeHTML(it.subtitle)}</div>
            </div>
          </div>
          <span class="text-[10px] font-mono text-slate-500 shrink-0">${it.group}</span>
        </button>
      `).join('');

      lucide.createIcons({ nodes: [root] });
      root.querySelectorAll('[data-s-idx]').forEach(btn => {
        btn.addEventListener('click', () => {
          const item = list[parseInt(btn.dataset.sIdx, 10)];
          closeQuickSearch();
          if (item && item.run) item.run();
        });
      });
    }

    /* ==========================================================================
       7. 100% BOTTOM SHEET MODALS
       ========================================================================== */
    /* --- NATIVE SWIPE-DOWN TO DISMISS FOR ALL BOTTOM SHEETS (60fps GPU-ONLY) --- */
    function attachSheetSwipeToDismiss(sheetEl, onDismiss, { centeredX = false } = {}) {
      if (!sheetEl || sheetEl.dataset.swipeBound === '1') return;
      sheetEl.dataset.swipeBound = '1';

      const baseX = centeredX ? '-50%' : '0px';
      let startY = 0;
      let startX = 0;
      let startTime = 0;
      let currentDy = 0;
      let dragging = false;
      let tracking = false;
      let scrollEl = null;

      const findScrollableParent = target => {
        let el = target;
        while (el && el !== sheetEl) {
          if (el.scrollHeight > el.clientHeight + 2) {
            const ov = window.getComputedStyle(el).overflowY;
            if (ov === 'auto' || ov === 'scroll') return el;
          }
          el = el.parentElement;
        }
        return null;
      };

      const resetSheetStyles = () => {
        sheetEl.style.transition = '';
        sheetEl.style.transform = '';
      };

      const onStart = (clientX, clientY, target) => {
        if (!target) return;
        // Ignore interactive inputs/sliders so typing or date selection isn't hijacked
        if (target.closest('input, textarea, select')) return;
        scrollEl = findScrollableParent(target);
        if (scrollEl && scrollEl.scrollTop > 2) return;
        startX = clientX;
        startY = clientY;
        startTime = Date.now();
        currentDy = 0;
        dragging = false;
        tracking = true;
      };

      const onMove = (clientX, clientY, ev) => {
        if (!tracking) return;
        const dx = clientX - startX;
        const dy = clientY - startY;

        if (!dragging) {
          if (dy < 6) {
            if (dy < -8 || Math.abs(dx) > 12) tracking = false;
            return;
          }
          if (Math.abs(dx) > Math.abs(dy)) {
            tracking = false;
            return;
          }
          if (scrollEl && scrollEl.scrollTop > 2) {
            tracking = false;
            return;
          }
          dragging = true;
          sheetEl.style.transition = 'none';
        }

        if (dragging) {
          if (ev && ev.cancelable) ev.preventDefault();
          currentDy = Math.max(0, dy);
          sheetEl.style.transform = `translate3d(${baseX}, ${currentDy}px, 0)`;
        }
      };

      const onEnd = () => {
        if (!tracking) return;
        tracking = false;
        if (!dragging) return;
        dragging = false;

        const elapsed = Math.max(1, Date.now() - startTime);
        const velocity = currentDy / elapsed;
        const shouldClose = currentDy > 85 || (velocity > 0.45 && currentDy > 24);

        if (shouldClose) {
          sheetEl.style.transition = 'transform 180ms cubic-bezier(0.4, 0, 1, 1)';
          sheetEl.style.transform = `translate3d(${baseX}, 100%, 0)`;
          setTimeout(() => {
            resetSheetStyles();
            if (typeof onDismiss === 'function') onDismiss();
          }, 175);
        } else {
          sheetEl.style.transition = 'transform 220ms cubic-bezier(0.16, 1, 0.3, 1)';
          sheetEl.style.transform = `translate3d(${baseX}, 0, 0)`;
          setTimeout(resetSheetStyles, 225);
        }
      };

      // Touch events (iOS Safari + Android Chrome)
      sheetEl.addEventListener('touchstart', e => {
        if (e.touches.length !== 1) return;
        onStart(e.touches[0].clientX, e.touches[0].clientY, e.target);
      }, { passive: true });

      sheetEl.addEventListener('touchmove', e => {
        if (!tracking || e.touches.length !== 1) return;
        onMove(e.touches[0].clientX, e.touches[0].clientY, e);
      }, { passive: false });

      sheetEl.addEventListener('touchend', onEnd, { passive: true });
      sheetEl.addEventListener('touchcancel', onEnd, { passive: true });

      // Mouse drag fallback on desktop (dragging from top handle/header area)
      sheetEl.addEventListener('mousedown', e => {
        if (e.button !== 0) return;
        const rect = sheetEl.getBoundingClientRect();
        if (e.clientY - rect.top > 72) return;
        onStart(e.clientX, e.clientY, e.target);
        const moveHandler = ev => onMove(ev.clientX, ev.clientY, ev);
        const upHandler = () => {
          window.removeEventListener('mousemove', moveHandler);
          window.removeEventListener('mouseup', upHandler);
          onEnd();
        };
        window.addEventListener('mousemove', moveHandler);
        window.addEventListener('mouseup', upHandler);
      });
    }

    function openModal(html) {
      closeQuickSearch();
      closeActivePicker();
      const root = document.getElementById('modal-root');
      const box = document.getElementById('modal-box');
      box.innerHTML = `
        <div class="pt-2.5 pb-1 flex justify-center shrink-0">
          <div class="w-10 h-1 rounded-full bg-slate-600/70"></div>
        </div>
        ${html}
      `;
      root.classList.remove('hidden');
      root.classList.add('flex');
      lucide.createIcons({ nodes: [box] });
      enhanceCustomControls(box);
      attachSheetSwipeToDismiss(box, closeModal, { centeredX: false });
    }

    function closeModal() {
      closeActivePicker();
      if (archivePreviewBlobUrl) {
        try { URL.revokeObjectURL(archivePreviewBlobUrl); } catch (e) {}
        archivePreviewBlobUrl = null;
      }
      const root = document.getElementById('modal-root');
      root.classList.add('hidden');
      root.classList.remove('flex');
    }

    /* --- SHEET: QUICK SALE (+ Venta) --- */
    function openSaleModal() {
      const defaultProd = state.products[0];

      openModal(`
        <div class="px-4 py-3 border-b border-line flex items-center justify-between shrink-0">
          <h3 class="font-display font-semibold text-base text-slate-100">Registrar Venta</h3>
          <button type="button" data-close-modal="true" class="p-2 text-slate-400 hover:text-slate-100" aria-label="Cerrar"><i data-lucide="x" class="w-5 h-5"></i></button>
        </div>
        <form id="form-sale" class="flex-1 flex flex-col min-h-0">
          <div class="p-4 space-y-4 overflow-y-auto flex-1">
            <div>
              <div class="flex items-center justify-between mb-1.5">
                <label class="text-xs font-medium text-slate-400">Cliente</label>
                <button type="button" id="toggle-inline-client" class="text-xs text-cobalt font-medium">+ Crear nuevo</button>
              </div>
              <div id="sale-client-wrap">
                <select id="sale-client-select" data-hl-title="Seleccionar cliente" class="input-field w-full text-sm">
                  ${state.clients.length === 0 ? '<option value="">Sin clientes — crea uno arriba</option>' : ''}
                  ${state.clients.map(c => `<option value="${c.id}">${escapeHTML(c.name)}</option>`).join('')}
                </select>
              </div>
              <div id="inline-client-box" class="hidden mt-2 p-3 rounded-xl bg-elevated border border-line space-y-2.5">
                <input id="inline-cli-name" type="text" placeholder="Nombre del nuevo cliente" class="input-field w-full px-3 text-sm" />
                <input id="inline-cli-phone" type="tel" inputmode="tel" placeholder="WhatsApp (ej. +584145550192)" class="input-field w-full px-3 text-sm tabular-nums" />
              </div>
            </div>

            <div>
              <label class="block text-xs font-medium text-slate-400 mb-1.5">Producto</label>
              <select id="sale-product" data-hl-title="Seleccionar producto" class="input-field w-full text-sm" required>
                ${state.products.map(p => `
                  <option value="${p.id}" ${defaultProd && p.id === defaultProd.id ? 'selected' : ''}>
                    ${escapeHTML(p.name)} (${formatUSD(p.basePrice)})
                  </option>
                `).join('')}
              </select>

            </div>

            <!-- Quantity Stepper (-1/+1) -->
            <div>
              <label class="block text-xs font-medium text-slate-400 mb-1.5">Cantidad</label>
              <div class="flex items-center">
                <button type="button" id="qty-minus" class="touch-target px-4 bg-elevated border border-line rounded-l-xl text-slate-200 font-mono text-sm">-1</button>
                <input id="sale-qty" type="number" inputmode="numeric" min="1" value="1" class="input-field w-full text-center rounded-none border-x-0 tabular-nums text-base font-semibold" required />
                <button type="button" id="qty-plus" class="touch-target px-4 bg-elevated border border-line rounded-r-xl text-slate-200 font-mono text-sm">+1</button>
              </div>
            </div>

            <!-- Unit Price Stepper (-5/+5) -->
            <div>
              <div class="flex items-center justify-between mb-1.5">
                <label class="text-xs font-medium text-slate-400">Precio Unitario (USD)</label>
                <span id="sale-price-badge" class="text-[11px] font-mono text-amber-fin hidden"></span>
              </div>
              <div class="flex items-center">
                <button type="button" id="price-minus" class="touch-target px-4 bg-elevated border border-line rounded-l-xl text-slate-200 font-mono text-sm">-5</button>
                <input id="sale-unit-price" type="number" inputmode="decimal" step="0.01" min="0" value="${defaultProd ? defaultProd.basePrice : 0}" class="input-field w-full text-center rounded-none border-x-0 text-base font-semibold tabular-nums" required />
                <button type="button" id="price-plus" class="touch-target px-4 bg-elevated border border-line rounded-r-xl text-slate-200 font-mono text-sm">+5</button>
              </div>
            </div>

            <div class="grid grid-cols-2 gap-3">
              <div>
                <label class="block text-xs font-medium text-slate-400 mb-1.5">Modalidad</label>
                <select id="sale-pay-mode" data-hl-title="Modalidad de pago" class="input-field w-full text-sm">
                  <option value="full">Contado</option>
                  <option value="credit">Crédito / Abono</option>
                </select>
              </div>
              <div>
                <label class="block text-xs font-medium text-slate-400 mb-1.5">Fecha</label>
                <input id="sale-date" type="date" value="${todayISO()}" data-hl-title="Fecha de venta" class="input-field w-full text-sm tabular-nums" required />
              </div>
            </div>

            <div id="sale-credit-fields" class="hidden grid grid-cols-2 gap-3 p-3 rounded-xl bg-elevated border border-line">
              <div>
                <label class="block text-xs font-medium text-slate-400 mb-1.5">Abonado Hoy</label>
                <input id="sale-paid-now" type="number" inputmode="decimal" step="0.01" min="0" value="0" class="input-field w-full px-3 text-sm tabular-nums" />
              </div>
              <div>
                <label class="block text-xs font-medium text-slate-400 mb-1.5">Fecha Pactada</label>
                <input id="sale-due-date" type="date" value="${todayISO()}" data-hl-title="Fecha pactada de pago" data-hl-preset="due" class="input-field w-full text-sm tabular-nums" />
              </div>
            </div>
          </div>

          <!-- Fixed Sticky Action Footer -->
          <div class="px-4 py-3.5 border-t border-line bg-base/70 flex items-center justify-between gap-3 shrink-0">
            <div>
              <div class="text-[11px] text-slate-400">Total Venta</div>
              <div id="sale-total-preview" class="text-xl font-semibold text-emerald-fin tabular-nums">${formatUSD(defaultProd ? defaultProd.basePrice : 0)}</div>
            </div>
            <button type="submit" id="btn-submit-sale" class="touch-target px-6 rounded-xl text-sm font-semibold bg-cobalt text-[#07111C] active:bg-cobalt-hover">Guardar Venta</button>
          </div>
        </form>
      `);

      let creatingInline = state.clients.length === 0;
      const selCli = document.getElementById('sale-client-select');
      const selCliWrap = document.getElementById('sale-client-wrap');
      const inlineBox = document.getElementById('inline-client-box');
      const toggleBtn = document.getElementById('toggle-inline-client');

      function updateInlineUI() {
        inlineBox.classList.toggle('hidden', !creatingInline);
        if (selCliWrap) selCliWrap.classList.toggle('hidden', creatingInline);
        toggleBtn.textContent = creatingInline ? 'Elegir existente' : '+ Crear nuevo';
      }
      updateInlineUI();
      toggleBtn.addEventListener('click', () => { creatingInline = !creatingInline; updateInlineUI(); });

      const selProd = document.getElementById('sale-product');
      const inpQty = document.getElementById('sale-qty');
      const inpPrice = document.getElementById('sale-unit-price');
      const badge = document.getElementById('sale-price-badge');
      const totalEl = document.getElementById('sale-total-preview');
      const payMode = document.getElementById('sale-pay-mode');
      const creditBox = document.getElementById('sale-credit-fields');

      function syncSaleForm(resetPrice = false) {
        const prod = state.products.find(p => p.id === selProd.value);
        if (!prod) return;
        if (resetPrice) inpPrice.value = prod.basePrice;
        const qty = Math.max(1, parseInt(inpQty.value || 1, 10));
        const price = Math.max(0, Number(inpPrice.value) || 0);
        totalEl.textContent = formatUSD(qty * price);

        const diff = price - prod.basePrice;
        if (Math.abs(diff) > 0.001) {
          badge.textContent = diff < 0 ? `${formatUSD(diff)}/u desc.` : `+${formatUSD(diff)}/u`;
          badge.classList.remove('hidden');
        } else {
          badge.classList.add('hidden');
        }
      }

      selProd.addEventListener('change', () => syncSaleForm(true));
      inpQty.addEventListener('input', () => syncSaleForm(false));
      inpPrice.addEventListener('input', () => syncSaleForm(false));
      document.getElementById('qty-minus').addEventListener('click', () => { inpQty.value = Math.max(1, (parseInt(inpQty.value, 10) || 1) - 1); syncSaleForm(false); });
      document.getElementById('qty-plus').addEventListener('click', () => { inpQty.value = (parseInt(inpQty.value, 10) || 1) + 1; syncSaleForm(false); });
      document.getElementById('price-minus').addEventListener('click', () => { inpPrice.value = Math.max(0, (Number(inpPrice.value) || 0) - 5); syncSaleForm(false); });
      document.getElementById('price-plus').addEventListener('click', () => { inpPrice.value = (Number(inpPrice.value) || 0) + 5; syncSaleForm(false); });
      payMode.addEventListener('change', () => creditBox.classList.toggle('hidden', payMode.value === 'full'));
      syncSaleForm(false);

      document.getElementById('form-sale').addEventListener('submit', e => {
        e.preventDefault();
        let clientId = selCli.value;
        if (creatingInline) {
          const newName = document.getElementById('inline-cli-name').value.trim();
          const newPhone = document.getElementById('inline-cli-phone').value.trim();
          if (!newName) { showToast('Ingresa el nombre del cliente', 'error'); return; }
          const newCli = { id: uid('cli'), name: newName, phone: newPhone, notes: '' };
          state.clients.unshift(newCli);
          clientId = newCli.id;
        }
        const res = registerSale({
          productId: selProd.value,
          qty: parseInt(inpQty.value, 10),
          unitPrice: Number(inpPrice.value),
          clientId,
          paymentMode: payMode.value,
          paidNow: document.getElementById('sale-paid-now').value,
          dueDate: document.getElementById('sale-due-date').value,
          date: document.getElementById('sale-date').value,
        });
        if (!res.ok) { showToast(res.error, 'error'); return; }
        renderApp();
        if (res.sale) openSaleSavedModal(res.sale);
        else { closeModal(); showToast('Venta registrada'); }
      });
    }

    /* --- SHEET: QUICK EXPENSE (- Gasto Operativo rápido: EE. UU. / VZLA) --- */
    function openExpenseModal() {
      const presetsByCat = {
        'Operativo EE. UU.': [
          { label: 'Envío / Courier', desc: 'Envío aéreo / courier EE. UU. → VZLA' },
          { label: 'Traslado EE. UU.', desc: 'Gasolina / Uber búsqueda mercancía EE. UU.' },
          { label: 'Viáticos EE. UU.', desc: 'Comida / estadía operativa en EE. UU.' },
          { label: 'Otros EE. UU.', desc: 'Gasto operativo menor EE. UU.' },
        ],
        'Operativo VZLA': [
          { label: 'Gasolina VZLA', desc: 'Gasolina entregas locales Venezuela' },
          { label: 'Entrega Local', desc: 'Flete / delivery local Venezuela' },
          { label: 'Almuerzo Op.', desc: 'Almuerzo / viáticos operativos VZLA' },
          { label: 'Otros VZLA', desc: 'Gasto operativo menor Venezuela' },
        ],
      };

      let opOrigin = 'usa'; // 'usa' | 'vzla'

      openModal(`
        <div class="px-4 py-3 border-b border-line flex items-center justify-between shrink-0">
          <h3 class="font-display font-semibold text-base text-slate-100">Gasto Operativo</h3>
          <button type="button" data-close-modal="true" class="p-2 text-slate-400 hover:text-slate-100" aria-label="Cerrar"><i data-lucide="x" class="w-5 h-5"></i></button>
        </div>
        <form id="form-expense" class="flex-1 flex flex-col min-h-0">
          <div class="p-4 space-y-4 overflow-y-auto flex-1">
            <!-- Origen Operativo (EE. UU. vs Venezuela) -->
            <div>
              <label class="block text-xs font-medium text-slate-400 mb-1.5">Origen del Gasto</label>
              <div class="grid grid-cols-2 gap-2">
                <button type="button" id="exp-orig-usa" class="touch-btn rounded-xl text-xs font-semibold border transition-colors">
                  EE. UU. (Logística)
                </button>
                <button type="button" id="exp-orig-vzla" class="touch-btn rounded-xl text-xs font-semibold border transition-colors">
                  Venezuela (Local)
                </button>
              </div>
            </div>

            <!-- Atajos dinámicos de 2 toques -->
            <div>
              <div class="text-[11px] font-medium text-slate-400 mb-2">Atajos rápidos</div>
              <div id="exp-presets-grid" class="grid grid-cols-2 gap-2"></div>
            </div>

            <div class="grid grid-cols-2 gap-3">
              <div>
                <label class="block text-xs font-medium text-slate-400 mb-1.5">Monto (USD)</label>
                <input id="exp-amount" type="number" inputmode="decimal" step="0.01" min="0.01" placeholder="0.00" class="input-field w-full px-3 text-base font-semibold tabular-nums" required autofocus />
              </div>
              <div>
                <label class="block text-xs font-medium text-slate-400 mb-1.5">Fecha</label>
                <input id="exp-date" type="date" value="${todayISO()}" data-hl-title="Fecha del gasto" class="input-field w-full text-sm tabular-nums" required />
              </div>
            </div>

            <div>
              <label class="block text-xs font-medium text-slate-400 mb-1.5">Descripción</label>
              <input id="exp-desc" type="text" placeholder="Ej. Gasolina, delivery, courier..." class="input-field w-full px-3 text-sm" required />
            </div>
          </div>

          <div class="px-4 py-3.5 border-t border-line bg-base/70 grid grid-cols-2 gap-2.5 shrink-0">
            <button type="button" data-close-modal="true" class="touch-target rounded-xl text-sm font-medium bg-elevated text-slate-300 border border-line">Cancelar</button>
            <button type="submit" id="btn-submit-exp" class="touch-target rounded-xl text-sm font-semibold bg-coral-fin text-white">Guardar Gasto</button>
          </div>
        </form>
      `);

      const btnOrigUSA = document.getElementById('exp-orig-usa');
      const btnOrigVZLA = document.getElementById('exp-orig-vzla');
      const presetsGrid = document.getElementById('exp-presets-grid');

      function getSelectedExpCategory() {
        return opOrigin === 'vzla' ? 'Operativo VZLA' : 'Operativo EE. UU.';
      }

      function syncExpenseModalUI() {
        btnOrigUSA.className = `touch-btn rounded-xl text-xs font-semibold border transition-colors ${
          opOrigin === 'usa' ? 'bg-amber-fin/15 text-amber-fin border-amber-fin/50' : 'bg-elevated text-slate-400 border-line'
        }`;
        btnOrigVZLA.className = `touch-btn rounded-xl text-xs font-semibold border transition-colors ${
          opOrigin === 'vzla' ? 'bg-coral-fin/15 text-coral-fin border-coral-fin/50' : 'bg-elevated text-slate-400 border-line'
        }`;

        const cat = getSelectedExpCategory();
        const list = presetsByCat[cat] || [];
        presetsGrid.innerHTML = list.map((pr, idx) => `
          <button type="button" data-exp-preset="${idx}" class="touch-btn px-2.5 rounded-xl text-xs font-medium bg-elevated text-slate-200 border border-line active:border-cobalt active:text-cobalt truncate">
            ${escapeHTML(pr.label)}
          </button>
        `).join('');

        presetsGrid.querySelectorAll('[data-exp-preset]').forEach(btn => {
          btn.addEventListener('click', () => {
            const p = list[parseInt(btn.dataset.expPreset, 10)];
            if (p) {
              document.getElementById('exp-desc').value = p.desc;
              document.getElementById('exp-amount').focus();
            }
          });
        });
      }

      btnOrigUSA.addEventListener('click', () => { opOrigin = 'usa'; syncExpenseModalUI(); });
      btnOrigVZLA.addEventListener('click', () => { opOrigin = 'vzla'; syncExpenseModalUI(); });
      syncExpenseModalUI();

      document.getElementById('form-expense').addEventListener('submit', e => {
        e.preventDefault();
        const cat = getSelectedExpCategory();
        registerExpense({
          amount: document.getElementById('exp-amount').value,
          date: document.getElementById('exp-date').value,
          category: cat,
          description: document.getElementById('exp-desc').value,
        });
        closeModal();
        showToast(`Gasto ${cat} registrado`);
        renderApp();
      });
    }
    function openQuickPhoneModal(clientId, saleId, mode = 'reminder') {
      const client = state.clients.find(c => c.id === clientId);
      if (!client) return;
      const isNote = mode === 'note';
      openModal(`
        <div class="px-4 py-3 border-b border-line flex items-center justify-between shrink-0">
          <h3 class="font-display font-semibold text-base text-slate-100">Agregar WhatsApp</h3>
          <button type="button" data-close-modal="true" class="p-2 text-slate-400" aria-label="Cerrar"><i data-lucide="x" class="w-5 h-5"></i></button>
        </div>
        <form id="form-quick-phone" class="p-4 space-y-4">
          <p class="text-xs text-slate-400"><strong>${escapeHTML(client.name)}</strong> no tiene teléfono guardado. Ingrésalo con código de país:</p>
          <input id="quick-phone-inp" type="tel" inputmode="tel" placeholder="Ej. +584145550192" class="input-field w-full px-3 text-sm tabular-nums" required autofocus />
          <div class="grid grid-cols-2 gap-2.5 pt-2">
            <button type="button" data-close-modal="true" class="touch-target rounded-xl text-sm bg-elevated text-slate-300 border border-line">Cancelar</button>
            <button type="submit" class="touch-target rounded-xl text-sm bg-emerald-fin text-slate-950 font-semibold">Guardar y Abrir</button>
          </div>
          ${isNote && saleId ? `
            <button type="button" id="btn-wa-note-pick" class="w-full touch-btn rounded-xl text-xs font-medium bg-surface text-slate-300 border border-line">
              Elegir contacto directo en WhatsApp
            </button>
          ` : ''}
        </form>
      `);
      const pickBtn = document.getElementById('btn-wa-note-pick');
      if (pickBtn) {
        pickBtn.addEventListener('click', () => {
          const note = buildDeliveryNoteData(saleId);
          if (note) window.open(`https://wa.me/?text=${encodeURIComponent(buildDeliveryNoteText(note))}`, '_blank', 'noopener,noreferrer');
          openDeliveryNoteModal(saleId);
        });
      }
      document.getElementById('form-quick-phone').addEventListener('submit', e => {
        e.preventDefault();
        client.phone = document.getElementById('quick-phone-inp').value.trim();
        saveState();
        renderApp();
        if (isNote && saleId) {
          openDeliveryNoteModal(saleId);
          launchWhatsAppDeliveryNote(saleId);
        } else {
          closeModal();
          launchWhatsAppReminder({ clientId, saleId });
        }
      });
    }

    function openSaleSavedModal(sale) {
      const balance = Math.max(0, Number(((Number(sale.total) || 0) - (Number(sale.paidAmount) || 0)).toFixed(2)));
      const noteCode = ensureDeliveryNoteNumber(sale);
      openModal(`
        <div class="px-4 py-3 border-b border-line flex items-center justify-between shrink-0">
          <div class="flex items-center gap-2">
            <i data-lucide="check-circle-2" class="w-5 h-5 text-emerald-fin"></i>
            <h3 class="font-display font-semibold text-base text-slate-100">Venta Registrada</h3>
          </div>
          <button type="button" data-close-modal="true" class="p-2 text-slate-400" aria-label="Cerrar"><i data-lucide="x" class="w-5 h-5"></i></button>
        </div>
        <div class="p-4 space-y-4">
          <div class="p-3.5 rounded-xl bg-elevated border border-line space-y-2">
            <div class="flex items-center justify-between gap-2">
              <span class="text-sm font-semibold text-slate-100 truncate">${escapeHTML(sale.clientName)}</span>
              <span class="text-[10px] font-mono px-2 py-0.5 rounded bg-cobalt/15 text-cobalt border border-cobalt/35 shrink-0">${escapeHTML(noteCode)}</span>
            </div>
            <div class="text-xs text-slate-400">${sale.qty}x ${escapeHTML(sale.productName)} · <span class="tabular-nums text-slate-200">${formatUSD(sale.total)}</span></div>
            ${balance > 0.01 ? `<div class="text-[11px] text-amber-fin tabular-nums">Saldo pendiente: ${formatUSD(balance)}</div>` : `<div class="text-[11px] text-emerald-fin">Pagada al contado</div>`}
          </div>
          <div class="grid grid-cols-2 gap-2.5">
            <button type="button" data-close-modal="true" class="touch-target rounded-xl text-sm font-medium bg-elevated text-slate-200 border border-line">Listo</button>
            <button type="button" id="btn-saved-open-note" class="touch-target flex items-center justify-center gap-1.5 rounded-xl text-sm font-bold bg-cobalt text-[#07111C] active:bg-cobalt-hover">
              <i data-lucide="file-text" class="w-4 h-4"></i>
              <span>Nota de Entrega</span>
            </button>
          </div>
        </div>
      `);
      document.getElementById('btn-saved-open-note').addEventListener('click', () => openDeliveryNoteModal(sale.id));
    }

    function openDeliveryNoteModal(saleId, returnToClientId = null) {
      const note = buildDeliveryNoteData(saleId);
      if (!note) return;

      const docHTML = buildDeliveryNoteHTML(note);
      const printRoot = document.getElementById('print-note-root');
      if (printRoot) printRoot.innerHTML = docHTML;

      openModal(`
        <div class="px-4 py-3 border-b border-line flex items-center justify-between gap-2 shrink-0">
          <div class="flex items-center gap-2 min-w-0">
            ${returnToClientId ? `
              <button type="button" id="btn-note-back" class="p-1.5 -ml-1 rounded-lg text-slate-400 active:text-slate-100" aria-label="Volver">
                <i data-lucide="chevron-left" class="w-5 h-5"></i>
              </button>
            ` : ''}
            <h3 class="font-display font-semibold text-base text-slate-100 truncate">Nota de Entrega</h3>
            <span class="text-[10px] font-mono px-2 py-0.5 rounded bg-cobalt/15 text-cobalt border border-cobalt/35 shrink-0">${escapeHTML(note.code)}</span>
          </div>
          <div class="flex items-center gap-1 shrink-0">
            <button type="button" id="btn-note-header-cfg" class="p-2 rounded-xl bg-elevated text-slate-300 border border-line" aria-label="Configurar cabecera">
              <i data-lucide="sliders-horizontal" class="w-4 h-4 text-cobalt"></i>
            </button>
            <button type="button" data-close-modal="true" class="p-2 text-slate-400" aria-label="Cerrar"><i data-lucide="x" class="w-5 h-5"></i></button>
          </div>
        </div>

        <div class="p-4 overflow-y-auto flex-1 bg-base/80">
          ${docHTML}
        </div>

        <div class="px-4 py-3.5 border-t border-line bg-surface space-y-2 shrink-0">
          <button type="button" id="btn-dn-pdf" class="w-full touch-target flex items-center justify-center gap-2 rounded-xl text-sm font-bold bg-cobalt text-[#07111C] active:bg-cobalt-hover">
            <i data-lucide="file-down" class="w-4 h-4"></i>
            <span>Descargar PDF</span>
          </button>
          <div class="grid grid-cols-4 gap-1.5">
            <button type="button" id="btn-dn-print" class="touch-btn flex flex-col items-center justify-center gap-0.5 rounded-xl text-[10px] font-semibold bg-elevated text-slate-100 border border-line active:border-cobalt/50">
              <i data-lucide="printer" class="w-3.5 h-3.5 text-cobalt"></i>
              <span>Imprimir</span>
            </button>
            <button type="button" id="btn-dn-wa" class="touch-btn flex flex-col items-center justify-center gap-0.5 rounded-xl text-[10px] font-semibold bg-emerald-fin/15 text-emerald-fin border border-emerald-fin/30 active:bg-emerald-fin/25">
              <i data-lucide="message-circle" class="w-3.5 h-3.5"></i>
              <span>WhatsApp</span>
            </button>
            <button type="button" id="btn-dn-share" class="touch-btn flex flex-col items-center justify-center gap-0.5 rounded-xl text-[10px] font-semibold bg-elevated text-slate-100 border border-line active:border-cobalt/50">
              <i data-lucide="share-2" class="w-3.5 h-3.5 text-cobalt"></i>
              <span>Compartir</span>
            </button>
            <button type="button" id="btn-dn-copy" class="touch-btn flex flex-col items-center justify-center gap-0.5 rounded-xl text-[10px] font-semibold bg-elevated text-slate-100 border border-line active:border-cobalt/50">
              <i data-lucide="copy" class="w-3.5 h-3.5 text-slate-300"></i>
              <span>Copiar</span>
            </button>
          </div>
        </div>
      `);

      const backBtn = document.getElementById('btn-note-back');
      if (backBtn && returnToClientId) backBtn.addEventListener('click', () => openClientDetailModal(returnToClientId));

      document.getElementById('btn-note-header-cfg').addEventListener('click', () => {
        openDeliveryNoteSettingsModal(() => openDeliveryNoteModal(saleId, returnToClientId));
      });
      document.getElementById('btn-dn-pdf').addEventListener('click', () => downloadDeliveryNotePDF(saleId));
      document.getElementById('btn-dn-print').addEventListener('click', () => printDeliveryNote(saleId));
      document.getElementById('btn-dn-wa').addEventListener('click', () => launchWhatsAppDeliveryNote(saleId));
      document.getElementById('btn-dn-share').addEventListener('click', () => shareDeliveryNote(saleId));
      document.getElementById('btn-dn-copy').addEventListener('click', async () => {
        const ok = await copyTextToClipboard(buildDeliveryNoteText(note));
        showToast(ok ? `Nota ${note.code} copiada` : 'No se pudo copiar', ok ? 'success' : 'error');
      });
    }

    function openDeliveryNoteSettingsModal(onDoneCallback = null) {
      ensureSettings(state);
      const s = state.settings;
      const nextCode = formatDeliveryNoteCode(s.nextDeliveryNoteSeq);
      openModal(`
        <div class="px-4 py-3 border-b border-line flex items-center justify-between shrink-0">
          <h3 class="font-display font-semibold text-base text-slate-100">Cabecera de Notas</h3>
          <button type="button" id="btn-cfg-close" class="p-2 text-slate-400" aria-label="Cerrar"><i data-lucide="x" class="w-5 h-5"></i></button>
        </div>
        <form id="form-note-settings" novalidate class="flex-1 flex flex-col min-h-0">
          <div class="p-4 space-y-3.5 overflow-y-auto flex-1">
            <div class="px-3 py-2.5 rounded-xl bg-elevated border border-line flex items-center justify-between text-xs">
              <span class="text-slate-400">Próximo correlativo automático</span>
              <span class="font-mono font-semibold text-cobalt">${escapeHTML(nextCode)}</span>
            </div>
            <div>
              <label class="block text-xs font-medium text-slate-400 mb-1.5">Nombre comercial / Emisor</label>
              <input id="cfg-biz-name" type="text" value="${escapeHTML(s.businessName)}" placeholder="Ej. EliOS / Distribuidora" class="input-field w-full px-3 text-sm" />
            </div>
            <div>
              <label class="block text-xs font-medium text-slate-400 mb-1.5">Subtítulo / RIF o descripción</label>
              <input id="cfg-biz-tag" type="text" value="${escapeHTML(s.businessTagline)}" placeholder="Ej. Consolas y accesorios · Envíos nacionales" class="input-field w-full px-3 text-sm" />
            </div>
            <div class="grid grid-cols-2 gap-3">
              <div>
                <label class="block text-xs font-medium text-slate-400 mb-1.5">Teléfono / WhatsApp</label>
                <input id="cfg-biz-phone" type="tel" inputmode="tel" value="${escapeHTML(s.businessPhone)}" placeholder="Ej. +584145550192" class="input-field w-full px-3 text-sm tabular-nums" />
              </div>
              <div>
                <label class="block text-xs font-medium text-slate-400 mb-1.5">Ciudad (opcional)</label>
                <input id="cfg-biz-city" type="text" value="${escapeHTML(s.businessCity)}" placeholder="Ej. Caracas / Maracay" class="input-field w-full px-3 text-sm" />
              </div>
            </div>
            <div>
              <label class="block text-xs font-medium text-slate-400 mb-1.5">Nota de garantía / pie de página</label>
              <textarea id="cfg-biz-footer" rows="2" placeholder="Ej. Garantía y observaciones según acuerdo comercial." class="input-field w-full px-3 py-2.5 text-sm resize-none">${escapeHTML(s.deliveryFooter)}</textarea>
            </div>
          </div>
          <div class="px-4 py-3.5 border-t border-line bg-base/70 grid grid-cols-2 gap-2.5 shrink-0">
            <button type="button" id="btn-cfg-cancel" class="touch-target rounded-xl text-sm bg-elevated text-slate-300 border border-line">Cancelar</button>
            <button type="submit" class="touch-target rounded-xl text-sm font-bold bg-cobalt text-[#07111C]">Guardar</button>
          </div>
        </form>
      `);

      const handleCancel = () => {
        if (typeof onDoneCallback === 'function') onDoneCallback();
        else closeModal();
      };
      document.getElementById('btn-cfg-close').addEventListener('click', handleCancel);
      document.getElementById('btn-cfg-cancel').addEventListener('click', handleCancel);

      document.getElementById('form-note-settings').addEventListener('submit', e => {
        e.preventDefault();
        state.settings.businessName = document.getElementById('cfg-biz-name').value.trim() || 'EliOS';
        state.settings.businessTagline = document.getElementById('cfg-biz-tag').value.trim();
        state.settings.businessPhone = document.getElementById('cfg-biz-phone').value.trim();
        state.settings.businessCity = document.getElementById('cfg-biz-city').value.trim();
        state.settings.deliveryFooter = document.getElementById('cfg-biz-footer').value.trim();
        saveState();
        showToast('Cabecera de notas guardada');
        if (typeof onDoneCallback === 'function') onDoneCallback();
        else closeModal();
      });
    }

    function openClientDetailModal(clientId) {
      const client = state.clients.find(c => c.id === clientId);
      if (!client) return;
      const st = getClientStats(clientId);
      const history = state.sales.filter(s => s.clientId === clientId).sort((a, b) => b.date.localeCompare(a.date));

      openModal(`
        <div class="px-4 py-3 border-b border-line flex items-center justify-between gap-2 shrink-0">
          <div class="min-w-0">
            <h3 class="font-display font-semibold text-base text-slate-100 truncate">${escapeHTML(client.name)}</h3>
            <div class="text-xs text-slate-400 mt-0.5 tabular-nums truncate">${client.phone ? escapeHTML(client.phone) : 'Sin teléfono'}</div>
          </div>
          <div class="flex items-center gap-1 shrink-0">
            <button type="button" id="btn-edit-client-inner" class="p-2.5 rounded-xl bg-elevated text-slate-300 border border-line" aria-label="Editar cliente">
              <i data-lucide="pencil" class="w-4 h-4"></i>
            </button>
            <button type="button" data-close-modal="true" class="p-2 text-slate-400" aria-label="Cerrar"><i data-lucide="x" class="w-5 h-5"></i></button>
          </div>
        </div>

        <div class="p-4 space-y-4 overflow-y-auto flex-1">
          ${client.notes ? `<p class="text-xs text-slate-400 bg-elevated/60 p-3 rounded-xl border border-line">${escapeHTML(client.notes)}</p>` : ''}

          <div class="grid grid-cols-2 gap-2.5">
            <div class="p-3 rounded-xl bg-elevated border border-line">
              <div class="text-[10px] uppercase text-slate-500">Total Comprado</div>
              <div class="text-sm font-semibold text-slate-100 tabular-nums mt-0.5">${formatUSD(st.totalBought)}</div>
            </div>
            <div class="p-3 rounded-xl bg-elevated border border-line">
              <div class="text-[10px] uppercase text-slate-500">Saldo Pendiente</div>
              <div class="text-sm font-semibold ${st.balance > 0 ? 'text-amber-fin' : 'text-emerald-fin'} tabular-nums mt-0.5">${formatUSD(st.balance)}</div>
            </div>
            <div class="p-3 rounded-xl bg-elevated border border-line">
              <div class="text-[10px] uppercase text-slate-500">Unidades</div>
              <div class="text-sm font-semibold text-slate-200 tabular-nums mt-0.5">${st.units} uds</div>
            </div>
            <div class="p-3 rounded-xl bg-elevated border border-line">
              <div class="text-[10px] uppercase text-slate-500">Ticket Prom.</div>
              <div class="text-sm font-semibold text-slate-200 tabular-nums mt-0.5">${formatUSD(st.avgTicket)}</div>
            </div>
          </div>

          ${st.balance > 0.01 ? `
            <button type="button" id="btn-wa-client-inner" class="w-full touch-target flex items-center justify-center gap-2 rounded-xl text-sm bg-emerald-fin text-slate-950 font-semibold">
              <i data-lucide="message-circle" class="w-4 h-4"></i>
              <span>Cobrar ${formatUSD(st.balance)} por WhatsApp</span>
            </button>
          ` : ''}

          <div>
            <h4 class="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2.5">Historial (${history.length})</h4>
            ${history.length === 0 ? `<p class="text-xs text-slate-500 py-4 text-center">Sin compras registradas.</p>` : `
              <div class="space-y-2">
                ${history.map(s => {
                  const bal = Math.max(0, s.total - s.paidAmount);
                  const isPaid = bal <= 0.01;
                  return `
                    <div class="p-3 rounded-xl bg-elevated/60 border border-line flex items-center justify-between gap-2">
                      <div class="min-w-0 flex-1">
                        <div class="text-sm font-medium text-slate-100 truncate">${s.qty}x ${escapeHTML(s.productName)}</div>
                        <div class="text-[11px] text-slate-500 tabular-nums mt-0.5 truncate">${s.deliveryNoteNumber ? `${escapeHTML(s.deliveryNoteNumber)} · ` : ''}${formatDateShort(s.date)} · ${formatUSD(s.total)}</div>
                      </div>
                      <div class="flex items-center gap-1.5 shrink-0">
                        <button type="button" data-note-inner="${s.id}" class="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg bg-surface text-cobalt border border-line active:border-cobalt/60" aria-label="Nota de entrega">
                          <i data-lucide="file-text" class="w-3.5 h-3.5"></i>
                        </button>
                        ${isPaid ? `<span class="text-[10px] px-2 py-0.5 rounded bg-emerald-fin/15 text-emerald-fin border border-emerald-fin/30 font-mono">Pagado</span>` : `
                          <button type="button" data-collect-inner="${s.id}" class="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-cobalt text-[#07111C]">Abonar ${formatUSD(bal)}</button>
                        `}
                      </div>
                    </div>
                  `;
                }).join('')}
              </div>
            `}
          </div>
        </div>
      `);

      document.getElementById('btn-edit-client-inner').addEventListener('click', () => openClientFormModal(clientId));
      const waBtn = document.getElementById('btn-wa-client-inner');
      if (waBtn) waBtn.addEventListener('click', () => launchWhatsAppReminder({ clientId }));
      document.querySelectorAll('[data-collect-inner]').forEach(b => b.addEventListener('click', () => openCollectModal(b.dataset.collectInner)));
      document.querySelectorAll('[data-note-inner]').forEach(b => b.addEventListener('click', () => openDeliveryNoteModal(b.dataset.noteInner, clientId)));
    }

    function openClientFormModal(editId = null) {
      const existing = editId ? state.clients.find(c => c.id === editId) : null;
      openModal(`
        <div class="px-4 py-3 border-b border-line flex items-center justify-between shrink-0">
          <h3 class="font-display font-semibold text-base text-slate-100">${existing ? 'Editar Cliente' : 'Nuevo Cliente'}</h3>
          <button type="button" data-close-modal="true" class="p-2 text-slate-400"><i data-lucide="x" class="w-5 h-5"></i></button>
        </div>
        <form id="form-client" class="flex-1 flex flex-col min-h-0">
          <div class="p-4 space-y-4 overflow-y-auto flex-1">
            <div>
              <label class="block text-xs font-medium text-slate-400 mb-1.5">Nombre / Tienda</label>
              <input id="cli-name" type="text" value="${escapeHTML(existing ? existing.name : '')}" placeholder="Ej. Carlos Mendoza" class="input-field w-full px-3 text-sm" required autofocus />
            </div>
            <div>
              <label class="block text-xs font-medium text-slate-400 mb-1.5">Teléfono WhatsApp</label>
              <input id="cli-phone" type="tel" inputmode="tel" value="${escapeHTML(existing ? existing.phone : '')}" placeholder="Ej. +584145550192" class="input-field w-full px-3 text-sm tabular-nums" />
            </div>
            <div>
              <label class="block text-xs font-medium text-slate-400 mb-1.5">Nota / Referencia</label>
              <input id="cli-notes" type="text" value="${escapeHTML(existing ? existing.notes : '')}" placeholder="Ej. Revendedor, paga por Zelle..." class="input-field w-full px-3 text-sm" />
            </div>
          </div>
          <div class="px-4 py-3.5 border-t border-line bg-base/70 grid grid-cols-2 gap-2.5 shrink-0">
            <button type="button" data-close-modal="true" class="touch-target rounded-xl text-sm bg-elevated text-slate-300 border border-line">Cancelar</button>
            <button type="submit" class="touch-target rounded-xl text-sm font-semibold bg-cobalt text-[#07111C]">${existing ? 'Guardar' : 'Crear'}</button>
          </div>
        </form>
      `);
      document.getElementById('form-client').addEventListener('submit', e => {
        e.preventDefault();
        const name = document.getElementById('cli-name').value.trim();
        const phone = document.getElementById('cli-phone').value.trim();
        const notes = document.getElementById('cli-notes').value.trim();
        if (existing) {
          existing.name = name; existing.phone = phone; existing.notes = notes;
          state.sales.forEach(s => { if (s.clientId === existing.id) s.clientName = name; });
          showToast('Cliente actualizado');
        } else {
          state.clients.unshift({ id: uid('cli'), name, phone, notes });
          showToast('Cliente registrado');
        }
        saveState(); closeModal(); renderApp();
      });
    }

    function openCollectModal(saleId) {
      const sale = state.sales.find(s => s.id === saleId);
      if (!sale) return;
      const remaining = Number((sale.total - sale.paidAmount).toFixed(2));
      openModal(`
        <div class="px-4 py-3 border-b border-line flex items-center justify-between shrink-0">
          <h3 class="font-display font-semibold text-base text-slate-100">Registrar Abono</h3>
          <button type="button" data-close-modal="true" class="p-2 text-slate-400"><i data-lucide="x" class="w-5 h-5"></i></button>
        </div>
        <form id="form-collect" class="flex-1 flex flex-col min-h-0">
          <div class="p-4 space-y-4 overflow-y-auto flex-1">
            <div class="p-3.5 rounded-xl bg-elevated border border-line">
              <div class="text-sm font-semibold text-slate-100">${escapeHTML(sale.clientName)}</div>
              <div class="text-xs text-slate-400 mt-0.5">${sale.qty}x ${escapeHTML(sale.productName)}</div>
              <div class="mt-2 flex items-center justify-between text-xs pt-2 border-t border-line">
                <span class="text-slate-400">Pendiente:</span>
                <span class="text-base font-semibold text-amber-fin tabular-nums">${formatUSD(remaining)}</span>
              </div>
            </div>
            <div class="grid grid-cols-2 gap-3">
              <div>
                <label class="block text-xs font-medium text-slate-400 mb-1.5">Monto (USD)</label>
                <input id="collect-amount" type="number" inputmode="decimal" step="0.01" min="0.01" max="${remaining}" value="${remaining}" class="input-field w-full px-3 text-sm font-semibold tabular-nums" required />
              </div>
              <div>
                <label class="block text-xs font-medium text-slate-400 mb-1.5">Fecha</label>
                <input id="collect-date" type="date" value="${todayISO()}" data-hl-title="Fecha del abono" class="input-field w-full text-sm tabular-nums" required />
              </div>
            </div>
            <div>
              <label class="block text-xs font-medium text-slate-400 mb-1.5">Nota (opcional)</label>
              <input id="collect-note" type="text" placeholder="Ej. Zelle, Efectivo USD..." class="input-field w-full px-3 text-sm" />
            </div>
          </div>
          <div class="px-4 py-3.5 border-t border-line bg-base/70 grid grid-cols-2 gap-2.5 shrink-0">
            <button type="button" data-close-modal="true" class="touch-target rounded-xl text-sm bg-elevated text-slate-300 border border-line">Cancelar</button>
            <button type="submit" class="touch-target rounded-xl text-sm bg-emerald-fin text-slate-950 font-semibold">Confirmar Cobro</button>
          </div>
        </form>
      `);
      document.getElementById('form-collect').addEventListener('submit', e => {
        e.preventDefault();
        if (registerPaymentOnSale(saleId, document.getElementById('collect-amount').value, document.getElementById('collect-date').value, document.getElementById('collect-note').value)) {
          closeModal(); showToast('Cobro aplicado al balance'); renderApp();
        }
      });
    }

    function openNewProductModal() {
      openModal(`
        <div class="px-4 py-3 border-b border-line flex items-center justify-between shrink-0">
          <h3 class="font-display font-semibold text-base text-slate-100">Nuevo Producto</h3>
          <button type="button" data-close-modal="true" class="p-2 text-slate-400"><i data-lucide="x" class="w-5 h-5"></i></button>
        </div>
        <form id="form-new-product" class="flex-1 flex flex-col min-h-0">
          <div class="p-4 space-y-4 overflow-y-auto flex-1">
            <div>
              <label class="block text-xs font-medium text-slate-400 mb-1.5">Nombre del Producto</label>
              <input id="prod-name" type="text" placeholder="Ej. PS5 Pro 2TB" class="input-field w-full px-3 text-sm" required />
            </div>
            <div class="grid grid-cols-2 gap-3">
              <div>
                <label class="block text-xs font-medium text-slate-400 mb-1.5">Categoría</label>
                <select id="prod-cat" data-hl-title="Categoría" class="input-field w-full text-sm">
                  <option value="Consola">Consola</option>
                  <option value="Control">Control</option>
                  <option value="Accesorio">Accesorio</option>
                </select>
              </div>
              <div>
                <label class="block text-xs font-medium text-slate-400 mb-1.5">Precio Base (USD)</label>
                <input id="prod-price" type="number" inputmode="decimal" step="0.01" min="0" class="input-field w-full px-3 text-sm tabular-nums" required />
              </div>
            </div>

          </div>
          <div class="px-4 py-3.5 border-t border-line bg-base/70 grid grid-cols-2 gap-2.5 shrink-0">
            <button type="button" data-close-modal="true" class="touch-target rounded-xl text-sm bg-elevated text-slate-300 border border-line">Cancelar</button>
            <button type="submit" class="touch-target rounded-xl text-sm font-semibold bg-cobalt text-[#07111C]">Agregar</button>
          </div>
        </form>
      `);
      document.getElementById('form-new-product').addEventListener('submit', e => {
        e.preventDefault();
        state.products.push({
          id: uid('prod'),
          name: document.getElementById('prod-name').value.trim(),
          category: document.getElementById('prod-cat').value,
          basePrice: Number(document.getElementById('prod-price').value) || 0,
          stockAvailable: 0,
          stockTransit: 0,
        });
        saveState(); closeModal(); showToast('Producto añadido'); renderApp();
      });
    }

    function openEditPriceModal(prodId) {
      const prod = state.products.find(p => p.id === prodId);
      if (!prod) return;
      openModal(`
        <div class="px-4 py-3 border-b border-line flex items-center justify-between shrink-0">
          <h3 class="font-display font-semibold text-base text-slate-100">Editar Producto</h3>
          <button type="button" data-close-modal="true" class="p-2 text-slate-400"><i data-lucide="x" class="w-5 h-5"></i></button>
        </div>
        <form id="form-edit-price" class="p-4 space-y-4">
          <div class="text-sm font-semibold text-slate-100">${escapeHTML(prod.name)}</div>
          <div>
            <label class="block text-xs font-medium text-slate-400 mb-1.5">Precio Base de Referencia (USD)</label>
            <input id="edit-base-price" type="number" inputmode="decimal" step="0.01" min="0" value="${prod.basePrice}" class="input-field w-full px-3 text-base font-semibold tabular-nums" required autofocus />
          </div>
          <div class="grid grid-cols-2 gap-2.5 pt-2">
            <button type="button" data-close-modal="true" class="touch-target rounded-xl text-sm bg-elevated text-slate-300 border border-line">Cancelar</button>
            <button type="submit" class="touch-target rounded-xl text-sm font-semibold bg-cobalt text-[#07111C]">Actualizar</button>
          </div>
        </form>
      `);
      document.getElementById('form-edit-price').addEventListener('submit', e => {
        e.preventDefault();
        prod.basePrice = Number(document.getElementById('edit-base-price').value) || 0;
        saveState(); closeModal(); showToast('Precio base actualizado'); renderApp();
      });
    }

    function openNewBatchModal(prefill = null) {
      const pf = prefill && typeof prefill === 'object' ? prefill : {};
      const pfSupplier = pf.supplier ? String(pf.supplier) : '';
      const pfDate = pf.purchaseDate || todayISO();
      const pfLinkedInvoiceId = pf.linkedInvoiceId || null;
      const pfInvoiceLabel = pf.invoiceLabel || '';
      const pfItems = Array.isArray(pf.items) ? pf.items : [];

      openModal(`
        <div class="px-4 py-3 border-b border-line flex items-center justify-between shrink-0">
          <h3 class="font-display font-semibold text-base text-slate-100">Nuevo Lote EE. UU.</h3>
          <button type="button" data-close-modal="true" class="p-2 text-slate-400" aria-label="Cerrar"><i data-lucide="x" class="w-5 h-5"></i></button>
        </div>
        <form id="form-new-batch" novalidate class="flex-1 flex flex-col min-h-0">
          <div class="p-4 space-y-4 overflow-y-auto flex-1">
            ${pfLinkedInvoiceId ? `
              <div class="px-3 py-2 rounded-xl bg-cobalt/12 border border-cobalt/35 text-xs text-cobalt flex items-center gap-2">
                <i data-lucide="file-image" class="w-4 h-4 shrink-0"></i>
                <span class="truncate">Vinculado a factura: <strong>${escapeHTML(pfInvoiceLabel || 'Archivo')}</strong></span>
              </div>
            ` : ''}

            <!-- Inline EliOS validation banner (replaces native browser popups) -->
            <div id="batch-form-error" class="hidden p-3 rounded-xl bg-coral-fin/12 border border-coral-fin/40 text-coral-fin text-xs flex items-start gap-2">
              <i data-lucide="alert-circle" class="w-4 h-4 shrink-0 mt-0.5"></i>
              <span id="batch-form-error-text"></span>
            </div>

            <div>
              <label class="block text-xs font-medium text-slate-400 mb-1.5">Proveedor / Nota</label>
              <input id="batch-supplier" type="text" value="${escapeHTML(pfSupplier)}" placeholder="Ej. Miami Wholesale Tech" class="input-field w-full px-3 text-sm" />
            </div>

            <div class="grid grid-cols-2 gap-3">
              <div>
                <label class="block text-xs font-medium text-slate-400 mb-1.5">Fecha Compra</label>
                <input id="batch-date" type="date" value="${escapeHTML(pfDate)}" data-hl-title="Fecha de compra" class="input-field w-full text-sm tabular-nums" />
              </div>
              <div>
                <label class="block text-xs font-medium text-slate-400 mb-1.5">ETA (Estimada)</label>
                <input id="batch-eta" type="date" data-hl-title="Fecha estimada (ETA)" data-hl-placeholder="Elegir ETA" data-hl-clearable="true" data-hl-preset="due" class="input-field w-full text-sm tabular-nums" />
              </div>
            </div>

            <div>
              <div class="flex items-center justify-between mb-2">
                <label class="text-xs font-medium text-slate-400">Productos en este Lote</label>
                <button type="button" id="btn-add-batch-row" class="inline-flex items-center gap-1 text-xs text-cobalt font-semibold active:opacity-80">
                  <i data-lucide="plus" class="w-3.5 h-3.5"></i>
                  <span>Añadir ítem</span>
                </button>
              </div>
              <div id="batch-items-container" class="space-y-2.5"></div>
            </div>

            <label class="flex items-start gap-2.5 p-3 rounded-xl bg-elevated border border-line cursor-pointer">
              <input id="batch-auto-exp" type="checkbox" checked class="mt-0.5 rounded border-slate-600 text-cobalt bg-base" />
              <span class="text-xs text-slate-300">Registrar automáticamente el total calculado como <strong>Mercancía Neta</strong></span>
            </label>
          </div>

          <!-- Sticky live-calculated total footer (matches Registrar Venta pattern) -->
          <div class="px-4 py-3.5 border-t border-line bg-base/70 flex items-center justify-between gap-3 shrink-0">
            <div class="min-w-0">
              <div class="text-[11px] text-slate-400">Total del Lote <span id="batch-units-preview" class="text-slate-500 tabular-nums">· 0 uds</span></div>
              <div id="batch-total-preview" class="text-xl font-semibold text-cobalt tabular-nums">$0.00</div>
            </div>
            <button type="submit" class="touch-target px-6 rounded-xl text-sm font-bold bg-cobalt text-[#07111C] active:bg-cobalt-hover shrink-0">Crear Lote</button>
          </div>
        </form>
      `);

      const rowsContainer = document.getElementById('batch-items-container');
      const errorBox = document.getElementById('batch-form-error');
      const errorText = document.getElementById('batch-form-error-text');
      const totalPreview = document.getElementById('batch-total-preview');
      const unitsPreview = document.getElementById('batch-units-preview');
      const supplierInp = document.getElementById('batch-supplier');
      const dateInp = document.getElementById('batch-date');

      function hideErrorBanner() {
        errorBox.classList.add('hidden');
        errorText.textContent = '';
      }

      function showErrorBanner(msg) {
        errorText.textContent = msg;
        errorBox.classList.remove('hidden');
        lucide.createIcons({ nodes: [errorBox] });
      }

      function clearFieldError(el) {
        if (!el) return;
        el.classList.remove('input-error');
        if (el._hlInstance && el._hlInstance.trigger) {
          el._hlInstance.trigger.classList.remove('input-error');
        }
      }

      function markFieldError(el) {
        if (!el) return null;
        if (el._hlInstance && el._hlInstance.trigger) {
          el._hlInstance.trigger.classList.add('input-error');
          return el._hlInstance.trigger;
        }
        el.classList.add('input-error');
        return el;
      }

      function updateRemoveButtons() {
        const rows = rowsContainer.querySelectorAll('.batch-item-row');
        const single = rows.length <= 1;
        rows.forEach(r => {
          const btn = r.querySelector('.remove-row-btn');
          if (!btn) return;
          btn.disabled = single;
          btn.classList.toggle('opacity-30', single);
        });
      }

      function recalcBatchTotals() {
        let grandTotal = 0;
        let totalUnits = 0;
        rowsContainer.querySelectorAll('.batch-item-row').forEach(r => {
          const qtyVal = parseInt(r.querySelector('.batch-qty-inp').value, 10);
          const costRaw = r.querySelector('.batch-cost-inp').value.trim();
          const costVal = costRaw === '' ? NaN : Number(costRaw);
          const subEl = r.querySelector('.batch-row-subtotal');

          const validQty = !Number.isNaN(qtyVal) && qtyVal > 0;
          const validCost = !Number.isNaN(costVal) && costVal >= 0;

          if (validQty) totalUnits += qtyVal;
          if (validQty && validCost) {
            const sub = Number((qtyVal * costVal).toFixed(2));
            grandTotal += sub;
            subEl.textContent = formatUSD(sub);
            subEl.className = 'h-[46px] flex items-center justify-end text-xs font-semibold tabular-nums text-cobalt truncate batch-row-subtotal';
          } else {
            subEl.textContent = '—';
            subEl.className = 'h-[46px] flex items-center justify-end text-xs font-medium tabular-nums text-slate-500 truncate batch-row-subtotal';
          }
        });
        totalPreview.textContent = formatUSD(grandTotal);
        unitsPreview.textContent = `· ${totalUnits} ud${totalUnits === 1 ? '' : 's'}`;
      }

      function addRow(itemPrefill = null) {
        const ip = itemPrefill && typeof itemPrefill === 'object' ? itemPrefill : null;
        const ipProdId = ip && ip.productId && state.products.some(p => p.id === ip.productId) ? ip.productId : '';
        const ipQty = ip && typeof ip.qty === 'number' && ip.qty > 0 ? String(Math.round(ip.qty)) : '';
        const ipCost = ip && typeof ip.unitCost === 'number' && ip.unitCost >= 0 ? String(ip.unitCost) : '';
        const ipDesc = ip && ip.description ? String(ip.description) : '';
        const isUnmatched = Boolean(ip && ipDesc && !ipProdId);

        const row = document.createElement('div');
        row.className = 'p-3 rounded-xl bg-elevated/55 border border-line space-y-2.5 batch-item-row';
        row.innerHTML = `
          ${isUnmatched ? `
            <div class="unmatched-hint flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-amber-fin/12 border border-amber-fin/35 text-[10px]">
              <span class="text-amber-fin truncate">Detectado: <strong>${escapeHTML(ipDesc)}</strong></span>
              <button type="button" class="quick-create-prod-btn shrink-0 px-2 py-0.5 rounded bg-cobalt text-[#07111C] font-bold">+ Crear</button>
            </div>
          ` : ''}
          <div class="flex items-center gap-2">
            <div class="flex-1 min-w-0">
              <select data-hl-title="Seleccionar producto" class="input-field w-full text-xs batch-prod-sel">
                <option value="" disabled ${!ipProdId ? 'selected' : ''}>Seleccionar producto...</option>
                ${state.products.map(p => `<option value="${p.id}" ${ipProdId === p.id ? 'selected' : ''}>${escapeHTML(p.name)}</option>`).join('')}
              </select>
            </div>
            <button type="button" class="touch-btn min-w-[40px] flex items-center justify-center rounded-lg text-slate-500 active:text-coral-fin active:bg-coral-fin/10 remove-row-btn" aria-label="Quitar ítem">
              <i data-lucide="trash-2" class="w-4 h-4"></i>
            </button>
          </div>
          <div class="grid grid-cols-12 gap-2 items-end">
            <div class="col-span-3">
              <label class="block text-[10px] uppercase tracking-wider text-slate-500 mb-1">Cant.</label>
              <input type="number" inputmode="numeric" min="1" placeholder="0" value="${escapeHTML(ipQty)}" class="input-field w-full px-2 text-center text-sm tabular-nums batch-qty-inp" />
            </div>
            <div class="col-span-5">
              <label class="block text-[10px] uppercase tracking-wider text-slate-500 mb-1">Costo c/u (USD)</label>
              <input type="number" inputmode="decimal" step="0.01" min="0" placeholder="0.00" value="${escapeHTML(ipCost)}" class="input-field w-full px-2.5 text-sm tabular-nums batch-cost-inp" />
            </div>
            <div class="col-span-4 text-right">
              <label class="block text-[10px] uppercase tracking-wider text-slate-500 mb-1">Subtotal</label>
              <div class="h-[46px] flex items-center justify-end text-xs font-medium tabular-nums text-slate-500 truncate batch-row-subtotal">—</div>
            </div>
          </div>
        `;

        const prodSel = row.querySelector('.batch-prod-sel');
        const qtyInp = row.querySelector('.batch-qty-inp');
        const costInp = row.querySelector('.batch-cost-inp');
        const quickCreateBtn = row.querySelector('.quick-create-prod-btn');
        if (quickCreateBtn) {
          quickCreateBtn.addEventListener('click', () => {
            const newProdName = ipDesc.trim();
            if (!newProdName) return;
            const inferredCat = /control|dualsense|dualshock/i.test(newProdName)
              ? 'Control'
              : (/cable|hdmi|cargador|dock|base|audifono|headset/i.test(newProdName) ? 'Accesorio' : 'Consola');
            const costNum = Number(costInp.value) || 0;
            const newProd = {
              id: uid('prod'),
              name: newProdName,
              category: inferredCat,
              basePrice: costNum > 0 ? Number(costNum.toFixed(2)) : 0,
              stockAvailable: 0,
              stockTransit: 0,
            };
            state.products.push(newProd);
            saveState();
            // Add new option to all batch product selectors inside the modal
            rowsContainer.querySelectorAll('.batch-prod-sel').forEach(sel => {
              const opt = document.createElement('option');
              opt.value = newProd.id;
              opt.textContent = newProd.name;
              sel.appendChild(opt);
            });
            prodSel.value = newProd.id;
            refreshHLControl(prodSel);
            clearFieldError(prodSel);
            hideErrorBanner();
            const hint = row.querySelector('.unmatched-hint');
            if (hint) hint.remove();
            showToast(`Producto creado: ${newProd.name}`);
          });
        }

        row.querySelector('.remove-row-btn').addEventListener('click', () => {
          if (rowsContainer.children.length > 1) {
            row.remove();
            updateRemoveButtons();
            recalcBatchTotals();
          }
        });

        prodSel.addEventListener('change', () => {
          clearFieldError(prodSel);
          hideErrorBanner();
        });
        qtyInp.addEventListener('input', () => {
          clearFieldError(qtyInp);
          hideErrorBanner();
          recalcBatchTotals();
        });
        costInp.addEventListener('input', () => {
          clearFieldError(costInp);
          hideErrorBanner();
          recalcBatchTotals();
        });

        rowsContainer.appendChild(row);
        lucide.createIcons({ nodes: [row] });
        enhanceCustomControls(row);
        updateRemoveButtons();
        recalcBatchTotals();
      }

      supplierInp.addEventListener('input', () => {
        clearFieldError(supplierInp);
        hideErrorBanner();
      });
      dateInp.addEventListener('change', () => {
        clearFieldError(dateInp);
        hideErrorBanner();
      });

      if (pfItems.length > 0) {
        pfItems.forEach(it => addRow(it));
      } else {
        addRow();
      }
      document.getElementById('btn-add-batch-row').addEventListener('click', () => addRow());

      document.getElementById('form-new-batch').addEventListener('submit', e => {
        e.preventDefault();
        hideErrorBanner();
        clearFieldError(supplierInp);
        clearFieldError(dateInp);

        let firstInvalidEl = null;
        let firstErrorMsg = '';

        const supplier = supplierInp.value.trim();
        if (!supplier) {
          firstInvalidEl = firstInvalidEl || markFieldError(supplierInp);
          markFieldError(supplierInp);
          firstErrorMsg = firstErrorMsg || 'Ingresa el proveedor o nota del lote.';
        }

        const purchaseDate = dateInp.value;
        if (!purchaseDate) {
          const trg = markFieldError(dateInp);
          firstInvalidEl = firstInvalidEl || trg;
          firstErrorMsg = firstErrorMsg || 'Selecciona la fecha de compra.';
        }

        const items = [];
        const rows = Array.from(rowsContainer.querySelectorAll('.batch-item-row'));
        rows.forEach((r, idx) => {
          const prodSel = r.querySelector('.batch-prod-sel');
          const qtyInp = r.querySelector('.batch-qty-inp');
          const costInp = r.querySelector('.batch-cost-inp');
          clearFieldError(prodSel);
          clearFieldError(qtyInp);
          clearFieldError(costInp);

          const pid = prodSel.value;
          const qtyRaw = qtyInp.value.trim();
          const qty = Number(qtyRaw);
          const costRaw = costInp.value.trim();
          const unitCost = Number(costRaw);

          const num = idx + 1;
          if (!pid) {
            const trg = markFieldError(prodSel);
            firstInvalidEl = firstInvalidEl || trg;
            firstErrorMsg = firstErrorMsg || `Ítem #${num}: selecciona un producto.`;
          }
          if (qtyRaw === '' || !Number.isInteger(qty) || qty < 1) {
            const trg = markFieldError(qtyInp);
            firstInvalidEl = firstInvalidEl || trg;
            firstErrorMsg = firstErrorMsg || `Ítem #${num}: ingresa una cantidad válida (mín. 1).`;
          }
          if (costRaw === '' || Number.isNaN(unitCost) || unitCost < 0) {
            const trg = markFieldError(costInp);
            firstInvalidEl = firstInvalidEl || trg;
            firstErrorMsg = firstErrorMsg || `Ítem #${num}: ingresa el costo unitario en USD.`;
          }

          if (pid && qtyRaw !== '' && Number.isInteger(qty) && qty >= 1 && costRaw !== '' && !Number.isNaN(unitCost) && unitCost >= 0) {
            items.push({
              id: uid('bi'),
              productId: pid,
              qtyOrdered: qty,
              unitCost: Number(unitCost.toFixed(2)),
            });
          }
        });

        if (firstErrorMsg) {
          showErrorBanner(firstErrorMsg);
          showToast(firstErrorMsg, 'error');
          if (firstInvalidEl && typeof firstInvalidEl.scrollIntoView === 'function') {
            firstInvalidEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }
          return;
        }

        if (items.length === 0) {
          showErrorBanner('Agrega al menos un producto válido al lote.');
          showToast('Agrega al menos un producto válido', 'error');
          return;
        }

        const createdBatch = createBatch({
          supplier,
          purchaseDate,
          etaDate: document.getElementById('batch-eta').value,
          items,
          autoExpense: document.getElementById('batch-auto-exp').checked,
          linkedInvoiceId: pfLinkedInvoiceId,
        });
        if (pfLinkedInvoiceId && createdBatch) {
          linkInvoiceToBatch(pfLinkedInvoiceId, createdBatch.id).then(() => {
            if (uiState.currentView === 'inventario') renderApp();
          });
        }
        closeModal();
        showToast(pfLinkedInvoiceId ? 'Lote creado y vinculado a factura' : 'Lote registrado en tránsito');
        uiState.currentView = 'inventario';
        uiState.invTab = 'lotes';
        renderApp();
      });
    }
    function openReceiveBatchModal(batchId) {
      const batch = state.batches.find(b => b.id === batchId);
      if (!batch) return;
      openModal(`
        <div class="px-4 py-3 border-b border-line flex items-center justify-between shrink-0">
          <div>
            <h3 class="font-display font-semibold text-base text-slate-100">Recibir ${escapeHTML(batch.code)}</h3>
            <p class="text-xs text-slate-400">Unidades recibidas en este despacho</p>
          </div>
          <button type="button" data-close-modal="true" class="p-2 text-slate-400"><i data-lucide="x" class="w-5 h-5"></i></button>
        </div>
        <form id="form-receive-batch" class="flex-1 flex flex-col min-h-0">
          <div class="p-4 space-y-2.5 overflow-y-auto flex-1">
            ${batch.items.map((it, idx) => {
              const pending = it.qtyOrdered - it.qtyReceived;
              if (pending <= 0) return '';
              const prod = state.products.find(p => p.id === it.productId);
              const lineKey = it.id || `${it.productId}__${idx}`;
              const costNote = typeof it.unitCost === 'number' ? ` · ${formatUSD(it.unitCost)} c/u` : '';
              return `
                <div class="flex items-center justify-between gap-3 p-3 rounded-xl bg-elevated border border-line">
                  <div class="min-w-0">
                    <div class="text-sm font-medium text-slate-100 truncate">${escapeHTML(prod ? prod.name : it.productId)}</div>
                    <div class="text-xs text-slate-400 tabular-nums">Pendientes: <strong class="text-amber-fin">${pending}</strong>${costNote}</div>
                  </div>
                  <input type="number" inputmode="numeric" min="0" max="${pending}" value="${pending}" data-rec-key="${escapeHTML(lineKey)}" class="input-field w-20 px-2 text-sm text-center tabular-nums" />
                </div>
              `;
            }).join('')}
          </div>
          <div class="px-4 py-3.5 border-t border-line bg-base/70 grid grid-cols-2 gap-2.5 shrink-0">
            <button type="button" data-close-modal="true" class="touch-target rounded-xl text-sm bg-elevated text-slate-300 border border-line">Cancelar</button>
            <button type="submit" class="touch-target rounded-xl text-sm bg-emerald-fin text-slate-950 font-semibold">Confirmar Llegada</button>
          </div>
        </form>
      `);
      document.getElementById('form-receive-batch').addEventListener('submit', e => {
        e.preventDefault();
        const map = {};
        document.querySelectorAll('[data-rec-key]').forEach(inp => { map[inp.dataset.recKey] = parseInt(inp.value, 10) || 0; });
        const moved = receiveBatchUnits(batchId, map);
        closeModal();
        if (moved > 0) { showToast(`${moved} unidad(es) marcadas como recibidas`); renderApp(); }
      });
    }

    /* --- TRIP MODALS (INICIAR / FINALIZAR VIAJE EE. UU.) --- */
    function openStartTripModal() {
      const defaultName = `Viaje EE. UU. ${formatMonthLabel(todayISO().slice(0, 7))}`;
      openModal(`
        <div class="px-4 py-3 border-b border-line flex items-center justify-between shrink-0">
          <div class="flex items-center gap-2">
            <i data-lucide="plane-takeoff" class="w-4 h-4 text-cobalt"></i>
            <h3 class="font-display font-semibold text-base text-slate-100">Iniciar Viaje EE. UU.</h3>
          </div>
          <button type="button" data-close-modal="true" class="p-2 text-slate-400" aria-label="Cerrar"><i data-lucide="x" class="w-5 h-5"></i></button>
        </div>
        <form id="form-start-trip" novalidate class="flex-1 flex flex-col min-h-0">
          <div class="p-4 space-y-4 overflow-y-auto flex-1">
            <div class="p-3 rounded-xl bg-elevated/70 border border-line text-xs text-slate-300 leading-relaxed">
              Se creará un <strong>Lote de Viaje</strong> activo. Todas las facturas que escanees o subas mientras dure el viaje se vincularán automáticamente a ese lote.
            </div>
            <div>
              <label class="block text-xs font-medium text-slate-400 mb-1.5">Nombre del Viaje</label>
              <input id="trip-name-inp" type="text" value="${escapeHTML(defaultName)}" placeholder="Ej. Viaje Miami Dic 2026" class="input-field w-full px-3 text-sm" required autofocus />
            </div>
            <div class="grid grid-cols-2 gap-3">
              <div>
                <label class="block text-xs font-medium text-slate-400 mb-1.5">Fecha Inicio</label>
                <input id="trip-start-date" type="date" value="${todayISO()}" data-hl-title="Fecha de inicio" class="input-field w-full text-sm tabular-nums" />
              </div>
              <div>
                <label class="block text-xs font-medium text-slate-400 mb-1.5">ETA VZLA (opc.)</label>
                <input id="trip-eta-date" type="date" data-hl-title="ETA estimada" data-hl-placeholder="Opcional" data-hl-clearable="true" data-hl-preset="due" class="input-field w-full text-sm tabular-nums" />
              </div>
            </div>
            <div>
              <label class="block text-xs font-medium text-slate-400 mb-1.5">Nota (opcional)</label>
              <input id="trip-notes-inp" type="text" placeholder="Ej. Compra consolas y controles" class="input-field w-full px-3 text-sm" />
            </div>
          </div>
          <div class="px-4 py-3.5 border-t border-line bg-base/70 grid grid-cols-2 gap-2.5 shrink-0">
            <button type="button" data-close-modal="true" class="touch-target rounded-xl text-sm bg-elevated text-slate-300 border border-line">Cancelar</button>
            <button type="submit" class="touch-target rounded-xl text-sm font-bold bg-cobalt text-[#07111C] active:bg-cobalt-hover">Iniciar Viaje</button>
          </div>
        </form>
      `);
      document.getElementById('form-start-trip').addEventListener('submit', e => {
        e.preventDefault();
        const name = document.getElementById('trip-name-inp').value.trim();
        if (!name) { showToast('Ingresa un nombre para el viaje', 'error'); return; }
        const res = startUSATrip({
          name,
          startDate: document.getElementById('trip-start-date').value || todayISO(),
          etaDate: document.getElementById('trip-eta-date').value || '',
          notes: document.getElementById('trip-notes-inp').value.trim(),
        });
        closeModal();
        showToast(`Viaje activo (${res.batch.code}) — tus facturas se agruparán aquí`);
        renderApp();
      });
    }

    function openEndTripModal() {
      const active = getActiveTrip();
      if (!active) return;
      const { trip, batch } = active;
      const linkedInvs = getInvoicesForBatch(batch);
      const totalUnits = batch.items.reduce((a, i) => a + (Number(i.qtyOrdered) || 0), 0);
      openModal(`
        <div class="px-4 py-3 border-b border-line flex items-center justify-between shrink-0">
          <h3 class="font-display font-semibold text-base text-slate-100">Finalizar Viaje</h3>
          <button type="button" data-close-modal="true" class="p-2 text-slate-400" aria-label="Cerrar"><i data-lucide="x" class="w-5 h-5"></i></button>
        </div>
        <div class="p-4 space-y-4">
          <div class="p-3.5 rounded-xl bg-elevated border border-line space-y-1.5">
            <div class="text-[10px] font-mono uppercase text-cobalt">${escapeHTML(batch.code)}</div>
            <div class="text-sm font-semibold text-slate-100">${escapeHTML(trip.name)}</div>
            <div class="text-xs text-slate-400 tabular-nums">
              ${linkedInvs.length} factura(s) · ${totalUnits} unidad(es) · <strong class="text-slate-100">${formatUSD(batch.totalCost)}</strong>
            </div>
          </div>
          <p class="text-xs text-slate-400 leading-relaxed">
            ${totalUnits === 0 && (Number(batch.totalCost) || 0) <= 0 && linkedInvs.length === 0
              ? `Este viaje no tiene facturas ni productos cargados. Al cerrarlo se descartará automáticamente para no dejar un lote vacío en <strong>0/0 uds</strong>.`
              : `Al finalizar el viaje, el lote <strong>${escapeHTML(batch.code)}</strong> quedará guardado en <strong>Lotes</strong> para que marques las unidades recibidas al llegar a Venezuela.`}
          </p>
          <div class="grid grid-cols-2 gap-2.5">
            <button type="button" data-close-modal="true" class="touch-target rounded-xl text-sm bg-elevated text-slate-300 border border-line">Seguir activo</button>
            <button type="button" id="btn-confirm-end-trip" class="touch-target rounded-xl text-sm font-bold bg-emerald-fin text-slate-950">${totalUnits === 0 && linkedInvs.length === 0 ? 'Descartar Viaje' : 'Finalizar Viaje'}</button>
          </div>
        </div>
      `);
      document.getElementById('btn-confirm-end-trip').addEventListener('click', () => {
        const done = endUSATrip();
        closeModal();
        if (done) showToast(done.discarded ? 'Viaje vacío descartado' : `Viaje finalizado · ${done.batchCode} guardado en Lotes`, done.discarded ? 'info' : 'success');
        renderApp();
      });
    }

    /* --- PHASE 10: AI SETTINGS MODAL (LOCAL API KEY ONLY — NEVER HARDCODED) --- */
    function openAISettingsModal(onDoneCallback = null) {
      const cfg = loadAIConfig();
      const maskedNote = cfg.apiKey ? `Configurada (${cfg.apiKey.slice(0, 6)}…${cfg.apiKey.slice(-4)})` : 'Sin configurar';

      openModal(`
        <div class="px-4 py-3 border-b border-line flex items-center justify-between shrink-0">
          <div class="flex items-center gap-2">
            <i data-lucide="sparkles" class="w-4 h-4 text-cobalt"></i>
            <h3 class="font-display font-semibold text-base text-slate-100">Escaneo con IA (Local)</h3>
          </div>
          <button type="button" id="btn-ai-cfg-close" class="p-2 text-slate-400" aria-label="Cerrar"><i data-lucide="x" class="w-5 h-5"></i></button>
        </div>
        <form id="form-ai-settings" novalidate class="flex-1 flex flex-col min-h-0">
          <div class="p-4 space-y-3.5 overflow-y-auto flex-1">
            <div id="ai-test-banner" class="hidden p-3 rounded-xl text-xs flex items-start gap-2 border"></div>

            <div class="p-3 rounded-xl bg-elevated/70 border border-line text-[11px] text-slate-300 leading-relaxed">
              Tu clave se guarda <strong>únicamente en este teléfono</strong> (<span class="font-mono text-slate-200">localStorage</span>) y <strong>no</strong> se incluye al exportar respaldos JSON.
            </div>

            <div>
              <label class="block text-xs font-medium text-slate-400 mb-1.5">Proveedor / Endpoint</label>
              <select id="ai-provider-sel" data-hl-title="Proveedor de IA" class="input-field w-full text-xs">
                <option value="gemini" ${cfg.provider === 'gemini' ? 'selected' : ''}>Gemini Developer API (AI Studio)</option>
                <option value="vertex" ${cfg.provider === 'vertex' ? 'selected' : ''}>Vertex AI Express Mode (Google Cloud)</option>
                <option value="proxy" ${cfg.provider === 'proxy' ? 'selected' : ''}>Backend / Proxy propio (Fase 10B)</option>
              </select>
            </div>

            <div id="ai-key-wrap" class="${cfg.provider === 'proxy' ? 'hidden' : ''} space-y-1.5">
              <div class="flex items-center justify-between">
                <label class="text-xs font-medium text-slate-400">API Key Local</label>
                <span class="text-[10px] font-mono ${cfg.apiKey ? 'text-emerald-fin' : 'text-slate-500'}">${escapeHTML(maskedNote)}</span>
              </div>
              <div class="flex items-center gap-2">
                <input id="ai-key-inp" type="password" value="${escapeHTML(cfg.apiKey)}" placeholder="Pega tu API Key aquí..." class="input-field flex-1 px-3 text-xs font-mono" autocomplete="off" spellcheck="false" />
                <button type="button" id="btn-ai-toggle-eye" class="touch-target rounded-xl bg-elevated border border-line text-slate-300 flex items-center justify-center shrink-0" aria-label="Mostrar u ocultar clave">
                  <i data-lucide="eye" class="w-4 h-4"></i>
                </button>
              </div>
              <p class="text-[10px] text-slate-500 leading-relaxed">
                Si tu clave empieza por <span class="font-mono">AQ.</span> o <span class="font-mono">AIza</span>, prueba primero Gemini Developer API; si devuelve 401/403, cambia a Vertex AI Express Mode.
              </p>
            </div>

            <div id="ai-proxy-wrap" class="${cfg.provider === 'proxy' ? '' : 'hidden'}">
              <label class="block text-xs font-medium text-slate-400 mb-1.5">URL del Proxy / Cloud Function</label>
              <input id="ai-proxy-inp" type="url" value="${escapeHTML(cfg.proxyUrl)}" placeholder="https://tu-worker.workers.dev/scan" class="input-field w-full px-3 text-xs font-mono" autocomplete="off" />
            </div>

            <div id="ai-model-wrap" class="${cfg.provider === 'proxy' ? 'hidden' : ''} space-y-3">
              <div class="space-y-2">
                <label class="block text-xs font-medium text-slate-400">Modelo principal</label>
                <input id="ai-model-inp" type="text" value="${escapeHTML(cfg.model)}" placeholder="gemini-3.8-flash" class="input-field w-full px-3 text-xs font-mono" autocomplete="off" />
                <div class="flex flex-wrap gap-1.5">
                  ${['gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-3.6-flash'].map(m => `
                    <button type="button" data-ai-model-chip="${m}" class="px-2.5 py-1 rounded-lg text-[10px] font-mono bg-elevated border border-line text-slate-300 active:border-cobalt active:text-cobalt">${m}</button>
                  `).join('')}
                </div>
              </div>
              <div class="space-y-2">
                <label class="block text-xs font-medium text-slate-400">Modelo de respaldo (fallback automático si hay 503/429/timeout)</label>
                <input id="ai-fallback-inp" type="text" value="${escapeHTML(cfg.fallbackModel || '')}" placeholder="gemini-3.5-flash-lite" class="input-field w-full px-3 text-xs font-mono" autocomplete="off" />
                <div class="flex flex-wrap gap-1.5">
                  ${['gemini-3.5-flash-lite', 'gemini-3.6-flash', 'gemini-3.8-flash'].map(m => `
                    <button type="button" data-ai-fallback-chip="${m}" class="px-2.5 py-1 rounded-lg text-[10px] font-mono bg-elevated border border-line text-slate-300 active:border-cobalt active:text-cobalt">${m}</button>
                  `).join('')}
                </div>
              </div>
            </div>

            <label class="flex items-start gap-2.5 p-3 rounded-xl bg-elevated border border-line cursor-pointer">
              <input id="ai-autoscan-chk" type="checkbox" ${cfg.autoScan ? 'checked' : ''} class="mt-0.5 rounded border-slate-600 text-cobalt bg-base" />
              <span class="text-xs text-slate-300">Auto-escanear y rellenar los campos apenas tome o suba una foto</span>
            </label>

            <div class="grid grid-cols-2 gap-2">
              <button type="button" id="btn-ai-test" class="touch-btn flex items-center justify-center gap-1.5 rounded-xl text-xs font-semibold bg-surface text-cobalt border border-cobalt/40 active:bg-elevated">
                <i data-lucide="zap" class="w-3.5 h-3.5"></i>
                <span>Probar conexión</span>
              </button>
              <button type="button" id="btn-ai-clear" class="touch-btn flex items-center justify-center gap-1.5 rounded-xl text-xs font-medium bg-coral-fin/10 text-coral-fin border border-coral-fin/30">
                <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
                <span>Borrar clave</span>
              </button>
            </div>
          </div>

          <div class="px-4 py-3.5 border-t border-line bg-base/70 grid grid-cols-2 gap-2.5 shrink-0">
            <button type="button" id="btn-ai-cfg-cancel" class="touch-target rounded-xl text-sm bg-elevated text-slate-300 border border-line">Cancelar</button>
            <button type="submit" class="touch-target rounded-xl text-sm font-bold bg-cobalt text-[#07111C] active:bg-cobalt-hover">Guardar</button>
          </div>
        </form>
      `);

      const provSel = document.getElementById('ai-provider-sel');
      const keyWrap = document.getElementById('ai-key-wrap');
      const proxyWrap = document.getElementById('ai-proxy-wrap');
      const modelWrap = document.getElementById('ai-model-wrap');
      const keyInp = document.getElementById('ai-key-inp');
      const proxyInp = document.getElementById('ai-proxy-inp');
      const modelInp = document.getElementById('ai-model-inp');
      const fallbackInp = document.getElementById('ai-fallback-inp');
      const autoChk = document.getElementById('ai-autoscan-chk');
      const banner = document.getElementById('ai-test-banner');
      const eyeBtn = document.getElementById('btn-ai-toggle-eye');

      const showBanner = (msg, ok) => {
        banner.className = `p-3 rounded-xl text-xs flex items-start gap-2 border ${
          ok ? 'bg-emerald-fin/12 border-emerald-fin/40 text-emerald-fin' : 'bg-coral-fin/12 border-coral-fin/40 text-coral-fin'
        }`;
        banner.innerHTML = `<i data-lucide="${ok ? 'check-circle-2' : 'alert-circle'}" class="w-4 h-4 shrink-0 mt-0.5"></i><span class="leading-relaxed break-words">${escapeHTML(msg)}</span>`;
        lucide.createIcons({ nodes: [banner] });
      };

      const syncProviderUI = () => {
        const isProxy = provSel.value === 'proxy';
        keyWrap.classList.toggle('hidden', isProxy);
        modelWrap.classList.toggle('hidden', isProxy);
        proxyWrap.classList.toggle('hidden', !isProxy);
      };
      provSel.addEventListener('change', syncProviderUI);

      eyeBtn.addEventListener('click', () => {
        const isPwd = keyInp.type === 'password';
        keyInp.type = isPwd ? 'text' : 'password';
        eyeBtn.innerHTML = `<i data-lucide="${isPwd ? 'eye-off' : 'eye'}" class="w-4 h-4"></i>`;
        lucide.createIcons({ nodes: [eyeBtn] });
      });

      document.querySelectorAll('[data-ai-model-chip]').forEach(btn => {
        btn.addEventListener('click', () => { modelInp.value = btn.dataset.aiModelChip; });
      });
      document.querySelectorAll('[data-ai-fallback-chip]').forEach(btn => {
        btn.addEventListener('click', () => { if (fallbackInp) fallbackInp.value = btn.dataset.aiFallbackChip; });
      });

      document.getElementById('btn-ai-test').addEventListener('click', async () => {
        const testCfg = {
          provider: provSel.value,
          apiKey: keyInp.value.trim(),
          proxyUrl: proxyInp.value.trim(),
          model: modelInp.value.trim() || AI_DEFAULT_MODEL,
          fallbackModel: fallbackInp ? fallbackInp.value.trim() : '',
          autoScan: autoChk.checked,
        };
        const tBtn = document.getElementById('btn-ai-test');
        tBtn.disabled = true;
        tBtn.classList.add('opacity-60');
        showBanner('Probando conexión con la IA...', true);
        try {
          const reply = await testAIConnection(testCfg);
          saveAIConfig(testCfg);
          showBanner(`Conexión exitosa y clave guardada (${testCfg.provider} · ${testCfg.model}): "${reply.slice(0, 40)}"`, true);
          showToast('Conexión IA verificada y guardada');
        } catch (err) {
          showBanner(err && err.message ? err.message : 'Error probando conexión', false);
        } finally {
          tBtn.disabled = false;
          tBtn.classList.remove('opacity-60');
        }
      });

      document.getElementById('btn-ai-clear').addEventListener('click', () => {
        clearAIConfigKey();
        keyInp.value = '';
        proxyInp.value = '';
        showBanner('API Key y proxy borrados de este teléfono.', true);
        showToast('Clave borrada', 'info');
      });

      const handleCancel = () => {
        if (typeof onDoneCallback === 'function') onDoneCallback();
        else closeModal();
      };
      document.getElementById('btn-ai-cfg-close').addEventListener('click', handleCancel);
      document.getElementById('btn-ai-cfg-cancel').addEventListener('click', handleCancel);

      document.getElementById('form-ai-settings').addEventListener('submit', async e => {
        e.preventDefault();
        saveAIConfig({
          provider: provSel.value,
          apiKey: keyInp.value.trim(),
          proxyUrl: proxyInp.value.trim(),
          model: modelInp.value.trim() || AI_DEFAULT_MODEL,
          fallbackModel: fallbackInp ? fallbackInp.value.trim() : '',
          autoScan: autoChk.checked,
        });
        let cloudSynced = false;
        if (typeof window.syncAIConfigToCloud === 'function') {
          const res = await window.syncAIConfigToCloud();
          cloudSynced = Boolean(res && res.cloud);
        }
        showToast(cloudSynced ? 'API Key guardada y sincronizada en la nube' : 'API Key guardada en este dispositivo');
        if (typeof onDoneCallback === 'function') onDoneCallback();
        else { closeModal(); renderApp({ noReveal: true }); }
      });
    }

    /* --- PHASE 9A + 10: ARCHIVE INVOICE MODAL (CAPTURE / AI AUTO-FILL / EDIT) --- */
    function openArchiveInvoiceModal({ imageData = null, editInvoiceId = null, prefillBatchId = null, draft = null, aiResult = null, aiError = null } = {}) {
      const existing = editInvoiceId ? invoiceCache.find(x => x.id === editInvoiceId) : null;
      const batchPrefill = (!existing && prefillBatchId) ? state.batches.find(b => b.id === prefillBatchId) : null;

      // Priority: aiResult > draft > existing > batchPrefill > defaults
      const curSupplier = (aiResult && aiResult.supplier) ? aiResult.supplier : (draft ? draft.supplier : (existing ? existing.supplier : (batchPrefill ? batchPrefill.supplier : '')));
      const curDocType = (aiResult && aiResult.docType) ? aiResult.docType : (draft ? draft.docType : (existing ? existing.docType : 'Mercancía Neta'));
      const curDate = (aiResult && aiResult.docDate) ? aiResult.docDate : (draft ? draft.docDate : (existing ? existing.docDate : (batchPrefill ? batchPrefill.purchaseDate : todayISO())));
      const curInvNum = (aiResult && aiResult.invoiceNumber !== undefined) ? aiResult.invoiceNumber : (draft ? draft.invoiceNumber : (existing ? (existing.invoiceNumber || '') : ''));
      const curTotal = (aiResult && typeof aiResult.totalAmount === 'number') ? String(aiResult.totalAmount) : (draft ? draft.totalAmount : (existing && typeof existing.totalAmount === 'number' ? String(existing.totalAmount) : ''));
      const curNotes = (aiResult && aiResult.notes !== undefined) ? aiResult.notes : (draft ? draft.notes : (existing ? (existing.notes || '') : ''));
      const activeTripInfo = !existing ? getActiveTrip() : null;
      const activeTripBatchId = activeTripInfo ? activeTripInfo.batch.id : '';
      const suggestedBatchId = (aiResult && !prefillBatchId && !existing && !activeTripBatchId) ? (aiResult.suggestedBatchId || '') : '';
      const curBatchId = draft && draft.linkedBatchId ? draft.linkedBatchId : (existing ? (existing.linkedBatchId || '') : (prefillBatchId || activeTripBatchId || suggestedBatchId || ''));

      const curItems = aiResult && Array.isArray(aiResult.items)
        ? aiResult.items
        : (draft && Array.isArray(draft.extractedItems)
            ? draft.extractedItems
            : (existing && Array.isArray(existing.extractedItems) ? existing.extractedItems : []));
      const curAiStatus = aiResult ? 'ia' : (draft && draft.aiStatus ? draft.aiStatus : (existing ? (existing.aiStatus || 'manual') : 'manual'));
      const curShipping = aiResult && typeof aiResult.shippingOrFees === 'number' && aiResult.shippingOrFees > 0 ? aiResult.shippingOrFees : null;
      const curConfidence = aiResult ? aiResult.confidence : (existing && existing.aiMeta ? existing.aiMeta.confidence : null);
      const curModel = aiResult ? aiResult.modelUsed : (existing && existing.aiMeta ? existing.aiMeta.model : null);

      if (archivePreviewBlobUrl) {
        try { URL.revokeObjectURL(archivePreviewBlobUrl); } catch (e) {}
        archivePreviewBlobUrl = null;
      }
      let previewUrl = '';
      if (imageData) {
        if (imageData.imageBlob instanceof Blob) {
          archivePreviewBlobUrl = URL.createObjectURL(imageData.imageBlob);
          previewUrl = archivePreviewBlobUrl;
        } else {
          previewUrl = imageData.thumbDataUrl || '';
        }
      } else if (existing) {
        previewUrl = getInvoiceImageUrl(existing);
      }
      const hasPhoto = Boolean(imageData || existing);
      const sizeInfo = imageData
        ? `${formatBytes(imageData.originalSizeBytes)} → ${formatBytes(imageData.sizeBytes)}`
        : (existing ? `${formatBytes(existing.sizeBytes)} · ${existing.width || '?'}×${existing.height || '?'}` : '');

      const suppliers = getKnownSuppliers();
      const autoCheckCreateBatch = Boolean(!existing && curDocType === 'Mercancía Neta' && !curBatchId && curItems.length > 0);
      const unmatchedCount = curItems.filter(it => !it.productId).length;

      openModal(`
        <div class="px-4 py-3 border-b border-line flex items-center justify-between shrink-0">
          <h3 class="font-display font-semibold text-base text-slate-100">${existing ? 'Editar Factura' : 'Archivar Factura EE. UU.'}</h3>
          <button type="button" data-close-modal="true" class="p-2 text-slate-400" aria-label="Cerrar"><i data-lucide="x" class="w-5 h-5"></i></button>
        </div>
        <form id="form-archive-invoice" novalidate class="flex-1 flex flex-col min-h-0">
          <div class="p-4 space-y-3.5 overflow-y-auto flex-1">
            <!-- Inline EliOS validation banner -->
            <div id="inv-form-error" class="hidden p-3 rounded-xl bg-coral-fin/12 border border-coral-fin/40 text-coral-fin text-xs flex items-start gap-2">
              <i data-lucide="alert-circle" class="w-4 h-4 shrink-0 mt-0.5"></i>
              <span id="inv-form-error-text"></span>
            </div>

            <!-- AI Result / Error Banner -->
            ${aiResult ? `
              <div class="p-3 rounded-xl bg-emerald-fin/10 border border-emerald-fin/35 text-xs space-y-1.5">
                <div class="flex items-center justify-between gap-2">
                  <span class="inline-flex items-center gap-1.5 font-semibold text-emerald-fin">
                    <i data-lucide="sparkles" class="w-3.5 h-3.5"></i>
                    <span>Datos completados con IA</span>
                  </span>
                  <span class="text-[10px] font-mono px-1.5 py-0.5 rounded bg-elevated border border-line text-slate-300">Confianza ${escapeHTML(curConfidence || 'media')}</span>
                </div>
                <p class="text-[11px] text-slate-300 leading-snug">Revisa los montos y fechas antes de guardar.${suggestedBatchId ? ` Sugerimos vincular a <strong>${escapeHTML(aiResult.suggestedBatchCode)}</strong>.` : ''}</p>
              </div>
            ` : aiError ? `
              <div class="p-3 rounded-xl bg-amber-fin/12 border border-amber-fin/40 text-xs space-y-2">
                <div class="flex items-start gap-2 text-amber-fin">
                  <i data-lucide="alert-triangle" class="w-4 h-4 shrink-0 mt-0.5"></i>
                  <span class="leading-snug break-words">${escapeHTML(aiError)}</span>
                </div>
                <div class="flex items-center gap-2">
                  <button type="button" id="btn-inv-ai-retry" class="px-2.5 py-1 rounded-lg text-[10px] font-bold bg-cobalt text-[#07111C]">Reintentar IA</button>
                  <button type="button" id="btn-inv-ai-cfg-inline" class="px-2.5 py-1 rounded-lg text-[10px] font-medium bg-elevated text-slate-200 border border-line">Configurar IA</button>
                </div>
              </div>
            ` : ''}

            <!-- Image Preview / Capture Box -->
            <div class="space-y-2">
              ${hasPhoto ? `
                <div class="inv-preview-box">
                  <img id="inv-preview-img" src="${previewUrl}" alt="Vista previa de factura" />
                </div>
                <div class="flex items-center justify-between gap-2 text-[11px]">
                  <span class="font-mono text-emerald-fin truncate">${escapeHTML(sizeInfo)}</span>
                  <div class="flex items-center gap-1.5 shrink-0">
                    <button type="button" id="btn-inv-scan-ai" class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-cobalt text-[#07111C] text-[10px] font-bold active:bg-cobalt-hover">
                      <i data-lucide="sparkles" class="w-3 h-3"></i>
                      <span>${curAiStatus === 'ia' ? 'Re-leer IA' : 'Leer con IA'}</span>
                    </button>
                    ${canUseLiveCamera()
                      ? `<button type="button" id="btn-inv-retake-cam" class="px-2 py-1 rounded-lg bg-elevated text-slate-200 border border-line text-[10px] font-medium">Cámara</button>`
                      : `<label for="invoice-camera-input" id="lbl-inv-retake-cam" class="px-2 py-1 rounded-lg bg-elevated text-slate-200 border border-line text-[10px] font-medium cursor-pointer">Cámara</label>`
                    }
                    <label for="invoice-gallery-input" id="lbl-inv-retake-gal" class="px-2 py-1 rounded-lg bg-elevated text-slate-200 border border-line text-[10px] font-medium cursor-pointer">Galería</label>
                  </div>
                </div>
              ` : `
                <div id="inv-photo-drop" class="p-4 rounded-xl bg-elevated/60 border border-dashed border-line text-center space-y-2.5">
                  <i data-lucide="camera" class="w-7 h-7 text-cobalt mx-auto"></i>
                  <p class="text-xs text-slate-300">Adjunta la foto de la factura o nota de entrega</p>
                  <div class="grid grid-cols-2 gap-2">
                    ${canUseLiveCamera()
                      ? `<button type="button" id="btn-inv-retake-cam" class="touch-btn flex items-center justify-center gap-1.5 rounded-xl text-xs font-bold bg-cobalt text-[#07111C]"><i data-lucide="camera" class="w-4 h-4"></i><span>Cámara</span></button>`
                      : `<label for="invoice-camera-input" id="lbl-inv-retake-cam" class="touch-btn flex items-center justify-center gap-1.5 rounded-xl text-xs font-bold bg-cobalt text-[#07111C] cursor-pointer"><i data-lucide="camera" class="w-4 h-4"></i><span>Cámara</span></label>`
                    }
                    <label for="invoice-gallery-input" id="lbl-inv-retake-gal" class="touch-btn flex items-center justify-center gap-1.5 rounded-xl text-xs font-semibold bg-surface text-slate-100 border border-line cursor-pointer">
                      <i data-lucide="image-plus" class="w-4 h-4 text-cobalt"></i>
                      <span>Galería</span>
                    </label>
                  </div>
                </div>
              `}
            </div>

            <!-- Detected Items Preview (from AI) -->
            ${curItems.length > 0 ? `
              <div class="p-3 rounded-xl bg-elevated/60 border border-cobalt/30 space-y-1.5">
                <div class="flex items-center justify-between text-[10px] font-mono uppercase tracking-wider">
                  <span class="text-cobalt">Productos detectados (${curItems.length})</span>
                  ${unmatchedCount > 0 ? `<span class="text-amber-fin">${unmatchedCount} nuevo(s)</span>` : `<span class="text-emerald-fin">Todos mapeados</span>`}
                </div>
                <div class="divide-y divide-line/60">
                  ${curItems.map(it => {
                    const matched = it.productId ? state.products.find(p => p.id === it.productId) : null;
                    return `
                      <div class="py-1.5 flex items-center justify-between gap-2 text-[11px]">
                        <div class="min-w-0">
                          <div class="text-slate-200 truncate">${it.qty ? `<strong>${it.qty}x</strong> ` : ''}${escapeHTML(it.description)}</div>
                          <div class="text-[10px] ${matched ? 'text-emerald-fin' : 'text-amber-fin'} truncate">
                            ${matched ? `→ ${escapeHTML(matched.name)}` : 'Sin coincidencia (podrás crearlo en el lote)'}
                          </div>
                        </div>
                        <span class="tabular-nums text-slate-200 font-semibold shrink-0">${typeof it.unitCost === 'number' ? `${formatUSD(it.unitCost)} c/u` : (typeof it.lineTotal === 'number' ? formatUSD(it.lineTotal) : '—')}</span>
                      </div>
                    `;
                  }).join('')}
                </div>
              </div>
            ` : ''}

            <!-- Distribuidor + Quick-fill chips -->
            <div>
              <label class="block text-xs font-medium text-slate-400 mb-1.5">Distribuidor / Emisor</label>
              <input id="inv-supplier" type="text" value="${escapeHTML(curSupplier)}" placeholder="Ej. Miami Wholesale Tech" class="input-field w-full px-3 text-sm" />
              ${suppliers.length > 0 ? `
                <div class="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-2">
                  ${suppliers.slice(0, 6).map(sup => `
                    <button type="button" data-inv-sup-chip="${escapeHTML(sup)}" class="px-2.5 py-1 rounded-lg text-[10px] font-medium bg-elevated text-slate-300 border border-line whitespace-nowrap shrink-0 active:border-cobalt active:text-cobalt">
                      ${escapeHTML(sup)}
                    </button>
                  `).join('')}
                </div>
              ` : ''}
            </div>

            <div class="grid grid-cols-2 gap-3">
              <div>
                <label class="block text-xs font-medium text-slate-400 mb-1.5">Tipo de Documento</label>
                <select id="inv-doc-type" data-hl-title="Tipo de documento" class="input-field w-full text-xs">
                  ${INVOICE_DOC_TYPES.map(dt => `<option value="${escapeHTML(dt)}" ${curDocType === dt ? 'selected' : ''}>${escapeHTML(dt)}</option>`).join('')}
                </select>
              </div>
              <div>
                <label class="block text-xs font-medium text-slate-400 mb-1.5">Fecha</label>
                <input id="inv-doc-date" type="date" value="${escapeHTML(curDate)}" data-hl-title="Fecha de factura" class="input-field w-full text-xs tabular-nums" />
              </div>
            </div>

            <div class="grid grid-cols-2 gap-3">
              <div>
                <label class="block text-xs font-medium text-slate-400 mb-1.5">N.º Factura (opc.)</label>
                <input id="inv-number" type="text" value="${escapeHTML(curInvNum)}" placeholder="Ej. INV-4021" class="input-field w-full px-3 text-xs tabular-nums" />
              </div>
              <div>
                <label class="block text-xs font-medium text-slate-400 mb-1.5">Total USD (opc.)</label>
                <input id="inv-total" type="number" inputmode="decimal" step="0.01" min="0" value="${escapeHTML(curTotal)}" placeholder="0.00" class="input-field w-full px-3 text-xs tabular-nums" />
              </div>
            </div>

            ${activeTripInfo && curBatchId === activeTripBatchId ? `
              <div class="p-3 rounded-xl bg-cobalt/12 border border-cobalt/40 text-xs space-y-2">
                <div class="flex items-center gap-2 text-cobalt font-semibold">
                  <i data-lucide="plane" class="w-4 h-4 shrink-0"></i>
                  <span class="truncate">Viaje activo: ${escapeHTML(activeTripInfo.trip.name)} (${escapeHTML(activeTripInfo.batch.code)})</span>
                </div>
                <label class="flex items-start gap-2 cursor-pointer text-slate-200">
                  <input id="inv-append-trip-chk" type="checkbox" ${curDocType === 'Mercancía Neta' ? 'checked' : ''} class="mt-0.5 rounded border-slate-600 text-cobalt bg-base" />
                  <span class="text-[11px] leading-snug">Sumar automáticamente ${curItems.length > 0 ? `los <strong>${curItems.length} ítem(s)</strong>` : 'el monto'} de esta factura al lote del viaje y registrar en <strong>Mercancía Neta</strong></span>
                </label>
              </div>
            ` : ''}

            <div>
              <label class="block text-xs font-medium text-slate-400 mb-1.5">Vincular a Lote (opc.)</label>
              <select id="inv-batch-link" data-hl-title="Vincular a Lote" class="input-field w-full text-xs">
                <option value="" ${!curBatchId ? 'selected' : ''}>Sin vincular</option>
                ${state.batches.map(b => `<option value="${escapeHTML(b.id)}" ${curBatchId === b.id ? 'selected' : ''}>${escapeHTML(b.code)} — ${escapeHTML(b.supplier)}</option>`).join('')}
              </select>
            </div>

            <div>
              <label class="block text-xs font-medium text-slate-400 mb-1.5">Nota / Productos (opc.)</label>
              <textarea id="inv-notes" rows="2" placeholder="Ej. 5x PS5 Slim Disco, 10x DualSense..." class="input-field w-full px-3 py-2 text-xs resize-none">${escapeHTML(curNotes)}</textarea>
            </div>

            ${(!existing && curShipping && curDocType === 'Mercancía Neta') ? `
              <label class="flex items-start gap-2.5 p-3 rounded-xl bg-amber-fin/10 border border-amber-fin/35 cursor-pointer">
                <input id="inv-shipping-exp-chk" type="checkbox" class="mt-0.5 rounded border-slate-600 text-cobalt bg-base" />
                <span class="text-xs text-slate-200">Registrar también <strong>${formatUSD(curShipping)}</strong> en <strong>Operativo EE. UU.</strong> (envío/tax detectado; omite si ya lo cargaste)</span>
              </label>
            ` : ''}

            ${!existing ? `
              <label id="inv-op-exp-wrap" class="flex items-start gap-2.5 p-3 rounded-xl bg-coral-fin/10 border border-coral-fin/35 cursor-pointer ${getOperativeCategoryForDocType(curDocType) ? '' : 'hidden'}">
                <input id="inv-op-exp-chk" type="checkbox" ${getOperativeCategoryForDocType(curDocType) ? 'checked' : ''} class="mt-0.5 rounded border-slate-600 text-cobalt bg-base" />
                <span id="inv-op-exp-label" class="text-xs text-slate-200">Registrar automáticamente en <strong>${escapeHTML(getOperativeCategoryForDocType(curDocType) || 'Operativo EE. UU.')}</strong> (se reflejará en Cuentas y Cierres)</span>
              </label>

              <label id="inv-create-batch-wrap" class="flex items-start gap-2.5 p-3 rounded-xl bg-elevated border border-line cursor-pointer ${curDocType === 'Mercancía Neta' && !curBatchId ? '' : 'hidden'}">
                <input id="inv-create-batch-chk" type="checkbox" ${autoCheckCreateBatch ? 'checked' : ''} class="mt-0.5 rounded border-slate-600 text-cobalt bg-base" />
                <span class="text-xs text-slate-300">Abrir <strong>Nuevo Lote</strong> prellenado${curItems.length > 0 ? ` con los <strong>${curItems.length} ítem(s)</strong> detectados` : ' con estos datos'} al guardar</span>
              </label>
            ` : ''}
          </div>

          <div class="px-4 py-3.5 border-t border-line bg-base/70 grid grid-cols-2 gap-2.5 shrink-0">
            <button type="button" data-close-modal="true" class="touch-target rounded-xl text-sm font-medium bg-elevated text-slate-300 border border-line">Cancelar</button>
            <button type="submit" id="btn-inv-save" class="touch-target rounded-xl text-sm font-bold bg-cobalt text-[#07111C] active:bg-cobalt-hover">${existing ? 'Guardar Cambios' : 'Guardar en Archivo'}</button>
          </div>
        </form>
      `);

      const errBox = document.getElementById('inv-form-error');
      const errTxt = document.getElementById('inv-form-error-text');
      const supInp = document.getElementById('inv-supplier');
      const typeSel = document.getElementById('inv-doc-type');
      const dateInp = document.getElementById('inv-doc-date');
      const numInp = document.getElementById('inv-number');
      const totalInp = document.getElementById('inv-total');
      const batchSel = document.getElementById('inv-batch-link');
      const notesInp = document.getElementById('inv-notes');
      const photoDrop = document.getElementById('inv-photo-drop');
      const opExpWrap = document.getElementById('inv-op-exp-wrap');
      const opExpChk = document.getElementById('inv-op-exp-chk');
      const opExpLabel = document.getElementById('inv-op-exp-label');
      const createBatchWrap = document.getElementById('inv-create-batch-wrap');
      const createBatchChk = document.getElementById('inv-create-batch-chk');
      const shipExpChk = document.getElementById('inv-shipping-exp-chk');
      const saveBtn = document.getElementById('btn-inv-save');

      const getCurrentDraft = () => ({
        supplier: supInp.value,
        docType: typeSel.value,
        docDate: dateInp.value,
        invoiceNumber: numInp.value,
        totalAmount: totalInp.value,
        linkedBatchId: batchSel.value,
        notes: notesInp.value,
        aiStatus: curAiStatus,
        extractedItems: curItems,
      });

      const showErr = msg => {
        errTxt.textContent = msg;
        errBox.classList.remove('hidden');
        lucide.createIcons({ nodes: [errBox] });
        showToast(msg, 'error');
      };
      const clearErr = el => {
        errBox.classList.add('hidden');
        errTxt.textContent = '';
        if (el) {
          el.classList.remove('input-error');
          if (el._hlInstance && el._hlInstance.trigger) el._hlInstance.trigger.classList.remove('input-error');
        }
      };

      const runAIScanFromModal = async () => {
        const savedDraft = getCurrentDraft();
        if (!isAIConfigured()) {
          openAISettingsModal(() => openArchiveInvoiceModal({ imageData, editInvoiceId, prefillBatchId, draft: savedDraft }));
          return;
        }
        const imgSource = imageData
          ? (imageData.imageBlob || imageData.thumbDataUrl)
          : (existing ? (getInvoiceBlob(existing) || existing.imageDataUrl || existing.thumbDataUrl) : null);
        if (!imgSource) { showErr('No hay imagen para analizar.'); return; }

        setInvoiceProcessing(true, 'Analizando factura con IA...', 'Extrayendo distribuidor, fecha, total y productos');
        try {
          const result = await extractInvoiceWithAI(imgSource);
          setInvoiceProcessing(false);
          showToast(`IA completó los datos (${result.items.length} ítem(s))`);
          openArchiveInvoiceModal({ imageData, editInvoiceId, prefillBatchId, draft: savedDraft, aiResult: result });
        } catch (err) {
          console.error('Error en lectura IA:', err);
          setInvoiceProcessing(false);
          openArchiveInvoiceModal({ imageData, editInvoiceId, prefillBatchId, draft: savedDraft, aiError: err && err.message ? err.message : 'Error leyendo la imagen con IA.' });
        }
      };

      const scanBtn = document.getElementById('btn-inv-scan-ai');
      if (scanBtn) scanBtn.addEventListener('click', runAIScanFromModal);
      const retryBtn = document.getElementById('btn-inv-ai-retry');
      if (retryBtn) retryBtn.addEventListener('click', runAIScanFromModal);
      const cfgInlineBtn = document.getElementById('btn-inv-ai-cfg-inline');
      if (cfgInlineBtn) cfgInlineBtn.addEventListener('click', () => {
        const savedDraft = getCurrentDraft();
        openAISettingsModal(() => openArchiveInvoiceModal({ imageData, editInvoiceId, prefillBatchId, draft: savedDraft }));
      });

      const syncDocTypeOptions = () => {
        const opCat = getOperativeCategoryForDocType(typeSel.value);
        if (opExpWrap) {
          const wasHidden = opExpWrap.classList.contains('hidden');
          opExpWrap.classList.toggle('hidden', !opCat);
          if (opCat) {
            if (wasHidden && opExpChk) opExpChk.checked = true;
            const amtVal = Number(totalInp.value);
            const amtTxt = !Number.isNaN(amtVal) && amtVal > 0 ? ` <strong>${formatUSD(amtVal)}</strong>` : '';
            if (opExpLabel) opExpLabel.innerHTML = `Registrar automáticamente${amtTxt} en <strong>${escapeHTML(opCat)}</strong> (se reflejará en Cuentas y Cierres)`;
          } else if (opExpChk) {
            opExpChk.checked = false;
          }
        }
        if (createBatchWrap) {
          const show = typeSel.value === 'Mercancía Neta' && !batchSel.value;
          createBatchWrap.classList.toggle('hidden', !show);
          if (!show && createBatchChk) createBatchChk.checked = false;
        }
      };

      typeSel.addEventListener('change', syncDocTypeOptions);
      batchSel.addEventListener('change', syncDocTypeOptions);
      totalInp.addEventListener('input', syncDocTypeOptions);
      syncDocTypeOptions();
      supInp.addEventListener('input', () => clearErr(supInp));
      dateInp.addEventListener('change', () => clearErr(dateInp));

      document.querySelectorAll('[data-inv-sup-chip]').forEach(btn => {
        btn.addEventListener('click', () => {
          supInp.value = btn.dataset.invSupChip;
          clearErr(supInp);
        });
      });

      const previewImg = document.getElementById('inv-preview-img');
      if (previewImg && imageData && imageData.thumbDataUrl) {
        previewImg.addEventListener('error', () => {
          if (previewImg.src !== imageData.thumbDataUrl) previewImg.src = imageData.thumbDataUrl;
        }, { once: true });
      }

      const makeRetakeCallback = savedDraft => async compressed => {
        const cfg = loadAIConfig();
        if (isAIConfigured() && cfg.autoScan) {
          setInvoiceProcessing(true, 'Analizando nueva foto...', 'Extrayendo datos con IA');
          try {
            const res = await extractInvoiceWithAI(compressed.imageBlob || compressed.thumbDataUrl);
            setInvoiceProcessing(false);
            openArchiveInvoiceModal({ imageData: compressed, editInvoiceId, prefillBatchId: savedDraft.linkedBatchId || null, draft: savedDraft, aiResult: res });
          } catch (err) {
            setInvoiceProcessing(false);
            openArchiveInvoiceModal({ imageData: compressed, editInvoiceId, prefillBatchId: savedDraft.linkedBatchId || null, draft: savedDraft, aiError: err.message });
          }
        } else {
          openArchiveInvoiceModal({ imageData: compressed, editInvoiceId, prefillBatchId: savedDraft.linkedBatchId || null, draft: savedDraft });
        }
      };
      const camBtn = document.getElementById('btn-inv-retake-cam');
      const camLbl = document.getElementById('lbl-inv-retake-cam');
      const galLbl = document.getElementById('lbl-inv-retake-gal');
      if (camBtn) {
        camBtn.addEventListener('click', () => {
          const savedDraft = getCurrentDraft();
          openLiveCameraModal(makeRetakeCallback(savedDraft), { editInvoiceId, draft: savedDraft });
        });
      }
      if (camLbl) {
        camLbl.addEventListener('click', () => {
          const savedDraft = getCurrentDraft();
          prepareInvoicePickContext(makeRetakeCallback(savedDraft), { editInvoiceId, draft: savedDraft });
        });
      }
      if (galLbl) {
        galLbl.addEventListener('click', () => {
          const savedDraft = getCurrentDraft();
          prepareInvoicePickContext(makeRetakeCallback(savedDraft), { editInvoiceId, draft: savedDraft });
        });
      }

      document.getElementById('form-archive-invoice').addEventListener('submit', async e => {
        e.preventDefault();
        clearErr(supInp);
        clearErr(dateInp);
        if (photoDrop) photoDrop.classList.remove('border-coral-fin');

        if (!hasPhoto) {
          if (photoDrop) photoDrop.classList.add('border-coral-fin');
          showErr('Adjunta una foto o imagen de la factura.');
          return;
        }
        const supplier = supInp.value.trim();
        if (!supplier) {
          supInp.classList.add('input-error');
          showErr('Ingresa el nombre del distribuidor o emisor.');
          supInp.focus();
          return;
        }
        const docDate = dateInp.value;
        if (!docDate) {
          if (dateInp._hlInstance && dateInp._hlInstance.trigger) dateInp._hlInstance.trigger.classList.add('input-error');
          showErr('Selecciona la fecha del documento.');
          return;
        }

        const totalRaw = totalInp.value.trim();
        const totalNum = totalRaw === '' ? null : Number(totalRaw);
        if (totalRaw !== '' && (Number.isNaN(totalNum) || totalNum < 0)) {
          totalInp.classList.add('input-error');
          showErr('El monto total debe ser un número válido.');
          return;
        }

        const docType = typeSel.value || 'Mercancía Neta';
        const invoiceNumber = numInp.value.trim();
        const linkedBatchId = batchSel.value || null;
        const notes = notesInp.value.trim();
        const shouldOpenBatch = Boolean(createBatchChk && createBatchChk.checked && docType === 'Mercancía Neta' && !linkedBatchId);
        const shouldLogShipping = Boolean(shipExpChk && shipExpChk.checked && curShipping && curShipping > 0);
        const opExpenseCat = getOperativeCategoryForDocType(docType);
        const shouldLogOperative = Boolean(!existing && opExpChk && opExpChk.checked && opExpenseCat && totalNum !== null && totalNum > 0);

        const prevBatchId = existing ? (existing.linkedBatchId || null) : null;
        const record = {
          id: existing ? existing.id : uid('inv'),
          supplier,
          supplierKey: normalizeSupplierKey(supplier),
          docType,
          docDate,
          monthKey: docDate.slice(0, 7),
          invoiceNumber,
          totalAmount: totalNum !== null ? Number(totalNum.toFixed(2)) : null,
          linkedBatchId,
          notes,
          fileName: imageData ? imageData.fileName : (existing.fileName || 'factura.jpg'),
          mimeType: 'image/jpeg',
          sizeBytes: imageData ? imageData.sizeBytes : (existing.sizeBytes || 0),
          originalSizeBytes: imageData ? imageData.originalSizeBytes : (existing.originalSizeBytes || existing.sizeBytes || 0),
          width: imageData ? imageData.width : (existing.width || 0),
          height: imageData ? imageData.height : (existing.height || 0),
          imageBlob: imageData ? imageData.imageBlob : (existing.imageBlob || null),
          imageDataUrl: imageData ? null : (existing.imageDataUrl || null),
          thumbDataUrl: imageData ? imageData.thumbDataUrl : (existing.thumbDataUrl || ''),
          createdAt: existing ? (existing.createdAt || new Date().toISOString()) : new Date().toISOString(),
          aiStatus: curAiStatus,
          aiMeta: curAiStatus === 'ia' ? { confidence: curConfidence || 'media', shippingOrFees: curShipping, model: curModel || '' } : null,
          extractedItems: curItems,
        };

        saveBtn.disabled = true;
        saveBtn.classList.add('opacity-60');
        try {
          await idbPutInvoice(record);
          if (shouldLogShipping) {
            registerExpense({
              amount: curShipping,
              description: `Envío / fees factura ${invoiceNumber ? `#${invoiceNumber} ` : ''}— ${supplier}`,
              category: 'Operativo EE. UU.',
              date: docDate,
            });
          }
          if (shouldLogOperative) {
            registerExpense({
              amount: totalNum,
              description: `${docType === 'Courier / Envío' ? 'Courier / Envío' : opExpenseCat} ${invoiceNumber ? `#${invoiceNumber} ` : ''}— ${supplier}`,
              category: opExpenseCat,
              date: docDate,
            });
          }
          // Sync bidirectional batch link cleanly
          if (prevBatchId && prevBatchId !== linkedBatchId) {
            const oldB = state.batches.find(b => b.id === prevBatchId);
            if (oldB && oldB.linkedInvoiceId === record.id) {
              delete oldB.linkedInvoiceId;
              saveState();
            }
          }
          const appendTripChk = document.getElementById('inv-append-trip-chk');
          if (linkedBatchId) {
            const newB = state.batches.find(b => b.id === linkedBatchId);
            if (newB && !newB.linkedInvoiceId) {
              newB.linkedInvoiceId = record.id;
              saveState();
            }
            if (!existing && appendTripChk && appendTripChk.checked && docType === 'Mercancía Neta') {
              appendInvoiceToTripBatch(linkedBatchId, {
                items: curItems,
                totalAmount: record.totalAmount,
                supplier: record.supplier,
                docDate: record.docDate,
                invoiceNumber: record.invoiceNumber,
                autoExpense: true,
              });
            }
          }

          if (shouldOpenBatch) {
            showToast(record.extractedItems.length > 0 ? `Lote prellenado con ${record.extractedItems.length} ítem(s)` : 'Factura archivada — completa el lote');
            uiState.currentView = 'inventario';
            uiState.invTab = 'lotes';
            renderApp();
            openNewBatchModal({
              supplier: record.supplier,
              purchaseDate: record.docDate,
              linkedInvoiceId: record.id,
              invoiceLabel: `${record.supplier}${record.invoiceNumber ? ` #${record.invoiceNumber}` : ''}`,
              items: record.extractedItems,
            });
            return;
          }

          closeModal();
          showToast(existing ? 'Factura actualizada' : (shouldLogOperative ? `Factura archivada y registrada en ${opExpenseCat}` : `Factura archivada (${formatBytes(record.sizeBytes)})`));
          uiState.currentView = 'inventario';
          if (!prefillBatchId) uiState.invTab = 'archivo';
          renderApp();
        } catch (err) {
          console.error('Error guardando factura en IndexedDB:', err);
          saveBtn.disabled = false;
          saveBtn.classList.remove('opacity-60');
          showErr('No se pudo guardar la foto localmente (verifica espacio disponible).');
        }
      });
    }

    /* --- PHASE 9A + 10: INVOICE DETAIL & ZOOMABLE VIEWER --- */
    function openInvoiceDetailModal(invoiceId, returnToBatchId = null) {
      const inv = invoiceCache.find(x => x.id === invoiceId);
      if (!inv) { showToast('Factura no encontrada', 'error'); return; }
      const imgUrl = getInvoiceImageUrl(inv);
      const linkedBatch = inv.linkedBatchId ? state.batches.find(b => b.id === inv.linkedBatchId) : null;
      const amtColor = inv.docType === 'Mercancía Neta' ? 'text-cobalt' : inv.docType === 'Courier / Envío' ? 'text-amber-fin' : (inv.docType === 'Operativo EE. UU.' || inv.docType === 'Operativo VZLA') ? 'text-coral-fin' : 'text-slate-100';
      const extItems = Array.isArray(inv.extractedItems) ? inv.extractedItems : [];

      openModal(`
        <div class="px-4 py-3 border-b border-line flex items-center justify-between gap-2 shrink-0">
          <div class="flex items-center gap-2 min-w-0">
            ${returnToBatchId ? `
              <button type="button" id="btn-inv-back-batch" class="p-1.5 -ml-1 rounded-lg text-slate-400 active:text-slate-100" aria-label="Volver al lote">
                <i data-lucide="chevron-left" class="w-5 h-5"></i>
              </button>
            ` : ''}
            <div class="min-w-0">
              <h3 class="font-display font-semibold text-sm text-slate-100 truncate">${escapeHTML(inv.supplier)}</h3>
              <div class="text-[10px] font-mono text-slate-400 truncate">${inv.invoiceNumber ? `#${escapeHTML(inv.invoiceNumber)} · ` : ''}${formatDateShort(inv.docDate)}</div>
            </div>
          </div>
          <button type="button" data-close-modal="true" class="p-2 text-slate-400 shrink-0" aria-label="Cerrar"><i data-lucide="x" class="w-5 h-5"></i></button>
        </div>

        <div class="p-4 space-y-3.5 overflow-y-auto flex-1">
          <!-- Zoomable Image Viewer -->
          <div class="space-y-1.5">
            <div id="inv-viewer-stage" class="inv-viewer-stage is-fit">
              <img src="${imgUrl}" alt="Factura ${escapeHTML(inv.supplier)}" />
            </div>
            <div class="flex items-center justify-between text-[10px] text-slate-500">
              <span class="tabular-nums">${formatBytes(inv.sizeBytes)}${inv.width && inv.height ? ` · ${inv.width}×${inv.height}` : ''}</span>
              <div class="flex items-center gap-3">
                <button type="button" id="btn-inv-detail-ai" class="inline-flex items-center gap-1 text-cobalt font-medium">
                  <i data-lucide="sparkles" class="w-3.5 h-3.5"></i>
                  <span>${inv.aiStatus === 'ia' ? 'Re-leer IA' : 'Leer con IA'}</span>
                </button>
                <button type="button" id="btn-inv-toggle-zoom" class="inline-flex items-center gap-1 text-slate-300 font-medium">
                  <i data-lucide="zoom-in" class="w-3.5 h-3.5"></i>
                  <span id="inv-zoom-label">Ampliar</span>
                </button>
              </div>
            </div>
          </div>

          <!-- Metadata Grid -->
          <div class="grid grid-cols-2 gap-2 text-xs">
            <div class="p-2.5 rounded-xl bg-elevated border border-line">
              <div class="text-[10px] uppercase text-slate-500">Tipo</div>
              <div class="mt-1 flex items-center gap-1.5 flex-wrap">
                <span class="inline-block text-[10px] px-1.5 py-0.5 rounded border font-mono ${getDocTypeBadgeClasses(inv.docType)}">${escapeHTML(inv.docType)}</span>
                ${inv.aiStatus === 'ia' ? `<span class="text-[9px] px-1.5 py-0.5 rounded bg-cobalt/15 text-cobalt border border-cobalt/35 font-mono">IA</span>` : ''}
              </div>
            </div>
            <div class="p-2.5 rounded-xl bg-elevated border border-line">
              <div class="text-[10px] uppercase text-slate-500">Monto</div>
              <div class="mt-1 font-semibold tabular-nums ${amtColor}">${typeof inv.totalAmount === 'number' && !Number.isNaN(inv.totalAmount) ? formatUSD(inv.totalAmount) : 'No indicado'}</div>
            </div>
          </div>

          ${extItems.length > 0 ? `
            <div class="p-3 rounded-xl bg-elevated/60 border border-cobalt/30 space-y-1.5">
              <div class="text-[10px] font-mono uppercase tracking-wider text-cobalt">Productos detectados (${extItems.length})</div>
              <div class="divide-y divide-line/60">
                ${extItems.map(it => `
                  <div class="py-1 flex items-center justify-between gap-2 text-[11px]">
                    <span class="text-slate-200 truncate">${it.qty ? `<strong>${it.qty}x</strong> ` : ''}${escapeHTML(it.description)}</span>
                    <span class="tabular-nums text-slate-300 shrink-0">${typeof it.unitCost === 'number' ? `${formatUSD(it.unitCost)} c/u` : '—'}</span>
                  </div>
                `).join('')}
              </div>
            </div>
          ` : ''}

          ${inv.notes ? `
            <div class="p-3 rounded-xl bg-elevated/60 border border-line text-xs text-slate-300 leading-relaxed whitespace-pre-line">
              <div class="text-[10px] uppercase text-slate-500 mb-1">Nota / Productos</div>
              ${escapeHTML(inv.notes)}
            </div>
          ` : ''}

          <!-- Bidirectional Batch Link / Bridge to Lote -->
          ${linkedBatch ? `
            <button type="button" id="btn-inv-goto-batch" class="w-full touch-btn px-3.5 rounded-xl bg-emerald-fin/12 border border-emerald-fin/35 flex items-center justify-between gap-2 text-left">
              <div class="min-w-0">
                <div class="text-[10px] uppercase font-mono text-emerald-fin">Vinculada a Lote</div>
                <div class="text-xs font-semibold text-slate-100 truncate">${escapeHTML(linkedBatch.code)} · ${escapeHTML(linkedBatch.supplier)}</div>
              </div>
              <i data-lucide="chevron-right" class="w-4 h-4 text-emerald-fin shrink-0"></i>
            </button>
          ` : `
            <button type="button" id="btn-inv-create-batch" class="w-full touch-btn px-3.5 rounded-xl bg-cobalt/12 border border-cobalt/35 flex items-center justify-center gap-2 text-xs font-semibold text-cobalt active:bg-cobalt/20">
              <i data-lucide="package-plus" class="w-4 h-4"></i>
              <span>Crear Lote desde esta Factura${extItems.length > 0 ? ` (${extItems.length})` : ''}</span>
            </button>
          `}
        </div>

        <div class="px-4 py-3 border-t border-line bg-surface grid grid-cols-4 gap-1.5 shrink-0">
          <button type="button" id="btn-inv-share" class="touch-btn flex flex-col items-center justify-center gap-0.5 rounded-xl text-[10px] font-semibold bg-elevated text-slate-100 border border-line">
            <i data-lucide="share-2" class="w-3.5 h-3.5 text-cobalt"></i>
            <span>Compartir</span>
          </button>
          <button type="button" id="btn-inv-download" class="touch-btn flex flex-col items-center justify-center gap-0.5 rounded-xl text-[10px] font-semibold bg-elevated text-slate-100 border border-line">
            <i data-lucide="download" class="w-3.5 h-3.5 text-emerald-fin"></i>
            <span>Descargar</span>
          </button>
          <button type="button" id="btn-inv-edit" class="touch-btn flex flex-col items-center justify-center gap-0.5 rounded-xl text-[10px] font-semibold bg-elevated text-slate-100 border border-line">
            <i data-lucide="pencil" class="w-3.5 h-3.5 text-amber-fin"></i>
            <span>Editar</span>
          </button>
          <button type="button" id="btn-inv-delete" class="touch-btn flex flex-col items-center justify-center gap-0.5 rounded-xl text-[10px] font-semibold bg-coral-fin/12 text-coral-fin border border-coral-fin/30">
            <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
            <span>Eliminar</span>
          </button>
        </div>
      `);

      const stage = document.getElementById('inv-viewer-stage');
      const zoomBtn = document.getElementById('btn-inv-toggle-zoom');
      const zoomLbl = document.getElementById('inv-zoom-label');
      const toggleZoom = () => {
        const zoomed = stage.classList.toggle('is-zoomed');
        stage.classList.toggle('is-fit', !zoomed);
        if (zoomLbl) zoomLbl.textContent = zoomed ? 'Ajustar' : 'Ampliar';
      };
      if (zoomBtn) zoomBtn.addEventListener('click', toggleZoom);
      if (stage) stage.addEventListener('click', toggleZoom);

      const detailAiBtn = document.getElementById('btn-inv-detail-ai');
      if (detailAiBtn) {
        detailAiBtn.addEventListener('click', async () => {
          if (!isAIConfigured()) {
            openAISettingsModal(() => openInvoiceDetailModal(inv.id, returnToBatchId));
            return;
          }
          const src = getInvoiceBlob(inv) || inv.imageDataUrl || inv.thumbDataUrl;
          if (!src) { showToast('Imagen no disponible', 'error'); return; }
          setInvoiceProcessing(true, 'Analizando factura con IA...', 'Leyendo distribuidor, fecha, total y productos');
          try {
            const res = await extractInvoiceWithAI(src);
            setInvoiceProcessing(false);
            showToast(`IA completó los datos (${res.items.length} ítem(s))`);
            openArchiveInvoiceModal({ editInvoiceId: inv.id, aiResult: res });
          } catch (err) {
            setInvoiceProcessing(false);
            openArchiveInvoiceModal({ editInvoiceId: inv.id, aiError: err && err.message ? err.message : 'Error leyendo factura con IA.' });
          }
        });
      }

      const backBtn = document.getElementById('btn-inv-back-batch');
      if (backBtn) backBtn.addEventListener('click', () => {
        closeModal();
        uiState.currentView = 'inventario';
        uiState.invTab = 'lotes';
        highlightBatchId = returnToBatchId;
        renderApp();
        const el = document.querySelector(`[data-batch-card="${returnToBatchId}"]`);
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        setTimeout(() => { highlightBatchId = null; }, 2200);
      });

      const gotoBatchBtn = document.getElementById('btn-inv-goto-batch');
      if (gotoBatchBtn && linkedBatch) {
        gotoBatchBtn.addEventListener('click', () => {
          closeModal();
          uiState.currentView = 'inventario';
          uiState.invTab = 'lotes';
          highlightBatchId = linkedBatch.id;
          renderApp();
          const el = document.querySelector(`[data-batch-card="${linkedBatch.id}"]`);
          if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
          setTimeout(() => { highlightBatchId = null; }, 2200);
        });
      }

      const createBatchBtn = document.getElementById('btn-inv-create-batch');
      if (createBatchBtn) {
        createBatchBtn.addEventListener('click', () => {
          openNewBatchModal({
            supplier: inv.supplier,
            purchaseDate: inv.docDate,
            linkedInvoiceId: inv.id,
            invoiceLabel: `${inv.supplier}${inv.invoiceNumber ? ` #${inv.invoiceNumber}` : ''}`,
            items: extItems,
          });
        });
      }

      document.getElementById('btn-inv-share').addEventListener('click', () => shareInvoiceImage(inv.id));
      document.getElementById('btn-inv-download').addEventListener('click', () => downloadInvoiceImage(inv.id));
      document.getElementById('btn-inv-edit').addEventListener('click', () => openArchiveInvoiceModal({ editInvoiceId: inv.id }));
      document.getElementById('btn-inv-delete').addEventListener('click', () => {
        openConfirmModal('Eliminar factura', `Se borrará la foto archivada de "${inv.supplier}" de este teléfono. Esta acción no se puede deshacer.`, async () => {
          try {
            await idbDeleteInvoice(inv.id);
            state.batches.forEach(b => {
              if (b.linkedInvoiceId === inv.id) {
                delete b.linkedInvoiceId;
                saveState();
              }
            });
            showToast('Factura eliminada del archivo');
            renderApp();
          } catch (err) {
            showToast('No se pudo eliminar la factura', 'error');
          }
        });
      });
    }

    function openPWAGuideModal() {
      openModal(`
        <div class="px-4 py-3 border-b border-line flex items-center justify-between shrink-0">
          <h3 class="font-display font-semibold text-base text-slate-100">Instalar en Teléfono</h3>
          <button type="button" data-close-modal="true" class="p-2 text-slate-400"><i data-lucide="x" class="w-5 h-5"></i></button>
        </div>
        <div class="p-4 space-y-3.5 overflow-y-auto text-sm text-slate-300">
          ${isStandalonePWA ? `
            <div class="p-3.5 rounded-xl bg-emerald-fin/15 border border-emerald-fin/35 text-emerald-fin text-xs font-medium flex items-center gap-2">
              <i data-lucide="check-circle-2" class="w-4 h-4 shrink-0"></i>
              <span>EliOS ya está instalada en modo app.</span>
            </div>
          ` : `
            <p class="text-xs text-slate-400 leading-relaxed">Agrega <strong>EliOS</strong> a tu pantalla de inicio para abrirla a pantalla completa como una app nativa (100% local).</p>
          `}
          <div class="p-3.5 rounded-xl bg-elevated border border-line space-y-1.5">
            <div class="font-semibold text-slate-100 text-xs flex items-center gap-2">
              <i data-lucide="compass" class="w-4 h-4 text-cobalt"></i>
              <span>iPhone (Safari)</span>
            </div>
            <ol class="list-decimal list-inside text-xs text-slate-400 space-y-1">
              <li>Toca <strong>Compartir</strong> en la barra inferior.</li>
              <li>Elige <strong>"Agregar a inicio"</strong> y confirma.</li>
            </ol>
          </div>
          <div class="p-3.5 rounded-xl bg-elevated border border-line space-y-1.5">
            <div class="font-semibold text-slate-100 text-xs flex items-center gap-2">
              <i data-lucide="chrome" class="w-4 h-4 text-emerald-fin"></i>
              <span>Android (Chrome)</span>
            </div>
            <ol class="list-decimal list-inside text-xs text-slate-400 space-y-1">
              <li>Toca el menú (<strong>⋮</strong>) arriba a la derecha.</li>
              <li>Selecciona <strong>"Instalar aplicación"</strong> o <strong>"Agregar a pantalla principal"</strong>.</li>
            </ol>
          </div>
        </div>
      `);
    }

    function openLedgerItemModal(type, id, parentId) {
      const feed = getLedgerFeed();
      const item = feed.find(x => x.id === id && x.type === type);
      if (!item) return;
      const isSale = item.type === 'venta';
      const amtCls = isSale ? 'text-emerald-fin' : (normalizeExpenseCategory(item.category) === 'Mercancía Neta' ? 'text-cobalt' : 'text-coral-fin');
      const catLabel = isSale ? item.subtitle : normalizeExpenseCategory(item.category);

      openModal(`
        <div class="px-4 py-3 border-b border-line flex items-center justify-between shrink-0">
          <h3 class="font-display font-semibold text-base text-slate-100">Detalle del Movimiento</h3>
          <button type="button" data-close-modal="true" class="p-2 text-slate-400" aria-label="Cerrar"><i data-lucide="x" class="w-5 h-5"></i></button>
        </div>
        <div class="p-4 space-y-4">
          <div class="p-3.5 rounded-xl bg-elevated border border-line space-y-1.5">
            <div class="text-[10px] font-mono uppercase tracking-wider text-slate-400">${escapeHTML(catLabel)} · ${formatDateShort(item.date)}</div>
            <div class="text-sm font-semibold text-slate-100">${escapeHTML(item.title)}</div>
            <div class="text-xl font-display font-bold tabular-nums pt-1 ${amtCls}">${isSale ? '+' : '-'}${formatUSD(item.amount)}</div>
          </div>

          <div class="space-y-2">
            ${isSale && parentId ? `
              <button type="button" id="btn-ledger-open-note" class="w-full touch-target flex items-center justify-center gap-2 rounded-xl text-sm font-semibold bg-elevated text-slate-100 border border-line active:border-cobalt/50">
                <i data-lucide="file-text" class="w-4 h-4 text-cobalt"></i>
                <span>Ver Nota de Entrega</span>
              </button>
            ` : ''}
            <button type="button" id="btn-ledger-delete" class="w-full touch-target flex items-center justify-center gap-2 rounded-xl text-sm font-semibold bg-coral-fin/12 text-coral-fin border border-coral-fin/30 active:bg-coral-fin/20">
              <i data-lucide="trash-2" class="w-4 h-4"></i>
              <span>Eliminar movimiento</span>
            </button>
          </div>
        </div>
      `);

      const noteBtn = document.getElementById('btn-ledger-open-note');
      if (noteBtn) noteBtn.addEventListener('click', () => openDeliveryNoteModal(parentId));
      document.getElementById('btn-ledger-delete').addEventListener('click', () => {
        openConfirmModal('Eliminar movimiento', '¿Deseas eliminar este movimiento del flujo de caja?', () => {
          deleteLedgerEntry(type, id, parentId);
          showToast('Movimiento eliminado');
          renderApp();
        });
      });
    }

    function openSaleActionsModal(saleId) {
      const sale = state.sales.find(s => s.id === saleId);
      if (!sale) return;
      const balance = Math.max(0, Number((sale.total - sale.paidAmount).toFixed(2)));
      const noteCode = ensureDeliveryNoteNumber(sale);
      openModal(`
        <div class="px-4 py-3 border-b border-line flex items-center justify-between shrink-0">
          <div class="min-w-0">
            <h3 class="font-display font-semibold text-base text-slate-100 truncate">${escapeHTML(sale.clientName)}</h3>
            <div class="text-[11px] text-slate-400 truncate mt-0.5">${sale.qty}x ${escapeHTML(sale.productName)} · Saldo ${formatUSD(balance)}</div>
          </div>
          <button type="button" data-close-modal="true" class="p-2 text-slate-400 shrink-0" aria-label="Cerrar"><i data-lucide="x" class="w-5 h-5"></i></button>
        </div>
        <div class="p-4 space-y-2.5">
          <button type="button" id="btn-sa-note" class="w-full touch-target px-4 flex items-center justify-between rounded-xl bg-elevated border border-line text-left active:border-cobalt/60">
            <div class="flex items-center gap-3">
              <i data-lucide="file-text" class="w-4 h-4 text-cobalt shrink-0"></i>
              <span class="text-sm font-medium text-slate-100">Nota de Entrega (${escapeHTML(noteCode)})</span>
            </div>
            <i data-lucide="chevron-right" class="w-4 h-4 text-slate-500"></i>
          </button>
          <button type="button" id="btn-sa-wa" class="w-full touch-target px-4 flex items-center justify-between rounded-xl bg-emerald-fin/12 border border-emerald-fin/30 text-left active:bg-emerald-fin/20">
            <div class="flex items-center gap-3">
              <i data-lucide="message-circle" class="w-4 h-4 text-emerald-fin shrink-0"></i>
              <span class="text-sm font-semibold text-emerald-fin">Cobrar por WhatsApp</span>
            </div>
            <i data-lucide="chevron-right" class="w-4 h-4 text-emerald-fin"></i>
          </button>
          <button type="button" id="btn-sa-client" class="w-full touch-target px-4 flex items-center justify-between rounded-xl bg-elevated border border-line text-left active:border-cobalt/60">
            <div class="flex items-center gap-3">
              <i data-lucide="user" class="w-4 h-4 text-slate-300 shrink-0"></i>
              <span class="text-sm font-medium text-slate-100">Ver ficha del cliente</span>
            </div>
            <i data-lucide="chevron-right" class="w-4 h-4 text-slate-500"></i>
          </button>
        </div>
      `);
      document.getElementById('btn-sa-note').addEventListener('click', () => openDeliveryNoteModal(saleId));
      document.getElementById('btn-sa-wa').addEventListener('click', () => { closeModal(); launchWhatsAppReminder({ clientId: sale.clientId, saleId }); });
      document.getElementById('btn-sa-client').addEventListener('click', () => openClientDetailModal(sale.clientId));
    }

    function openConfirmModal(title, message, onConfirm) {
      openModal(`
        <div class="px-4 py-3 border-b border-line flex items-center justify-between shrink-0">
          <h3 class="font-display font-semibold text-base text-slate-100">${escapeHTML(title)}</h3>
          <button type="button" data-close-modal="true" class="p-2 text-slate-400"><i data-lucide="x" class="w-5 h-5"></i></button>
        </div>
        <div class="p-4 space-y-5">
          <p class="text-sm text-slate-300 leading-relaxed">${escapeHTML(message)}</p>
          <div class="grid grid-cols-2 gap-2.5">
            <button type="button" data-close-modal="true" class="touch-target rounded-xl text-sm bg-elevated text-slate-300 border border-line">Cancelar</button>
            <button type="button" id="btn-confirm-yes" class="touch-target rounded-xl text-sm font-semibold bg-coral-fin text-white">Confirmar</button>
          </div>
        </div>
      `);
      document.getElementById('btn-confirm-yes').addEventListener('click', () => { closeModal(); onConfirm(); });
    }

    function openDataModal() {
      openModal(`
        <div class="px-4 py-3 border-b border-line flex items-center justify-between shrink-0">
          <h3 class="font-display font-semibold text-base text-slate-100">Datos y Ajustes</h3>
          <button type="button" data-close-modal="true" class="p-2 text-slate-400"><i data-lucide="x" class="w-5 h-5"></i></button>
        </div>
        <div class="p-4 space-y-2.5 overflow-y-auto">
          <button id="btn-install-inside" class="w-full touch-target flex items-center justify-between p-3.5 rounded-xl bg-cobalt/15 border border-cobalt/35 text-left">
            <div>
              <div class="text-sm font-semibold text-slate-100">${isStandalonePWA ? 'App Instalada' : 'Instalar en Teléfono'}</div>
              <div class="text-xs text-slate-400 mt-0.5">Guía iOS / Android a pantalla completa</div>
            </div>
            <i data-lucide="smartphone" class="w-4 h-4 text-cobalt shrink-0"></i>
          </button>

          <button id="btn-security-settings" class="w-full touch-target flex items-center justify-between p-3.5 rounded-xl bg-elevated border border-line text-left">
            <div>
              <div class="text-sm font-medium text-slate-100">Seguridad, Face ID y Empleado</div>
              <div class="text-xs text-slate-400 mt-0.5">${authState.passkey ? 'Face ID activo · PIN y roles' : 'Configurar Face ID, PIN y bloqueo'}</div>
            </div>
            <i data-lucide="scan-face" class="w-4 h-4 text-emerald-fin shrink-0"></i>
          </button>

          <button id="btn-note-settings" class="w-full touch-target flex items-center justify-between p-3.5 rounded-xl bg-elevated border border-line text-left">
            <div>
              <div class="text-sm font-medium text-slate-100">Cabecera de Notas de Entrega</div>
              <div class="text-xs text-slate-400 mt-0.5">Nombre comercial, teléfono y garantía</div>
            </div>
            <i data-lucide="file-text" class="w-4 h-4 text-cobalt shrink-0"></i>
          </button>

          <button id="btn-export-excel" class="w-full touch-target flex items-center justify-between p-3.5 rounded-xl bg-elevated border border-line text-left">
            <div>
              <div class="text-sm font-medium text-slate-100">Exportar a Excel (.xlsx)</div>
              <div class="text-xs text-slate-400 mt-0.5">5 pestañas con todo tu historial</div>
            </div>
            <i data-lucide="file-spreadsheet" class="w-4 h-4 text-emerald-fin shrink-0"></i>
          </button>

          <button id="btn-firebase-settings" class="w-full touch-target flex items-center justify-between p-3.5 rounded-xl bg-elevated border border-line text-left">
            <div>
              <div class="text-sm font-medium text-slate-100">Firebase (Nube · Plan Spark)</div>
              <div class="text-xs mt-0.5 ${window.fbSyncStatus === 'error' ? 'text-coral-fin' : (window.fbSyncStatus === 'synced' ? 'text-emerald-fin' : 'text-slate-400')}">${hasValidFirebaseConfig() ? (window.fbSyncStatus === 'error' ? `Error · ${escapeHTML(window.fbLastError || 'Revisa ajustes')}` : (window.fbUser ? `Conectado · ${escapeHTML(window.fbUser.email || 'Nube activa')}` : 'Sin vincular (modo local)')) : 'Configurar proyecto Firebase'}</div>
            </div>
            <i data-lucide="cloud" class="w-4 h-4 text-cobalt shrink-0"></i>
          </button>

          <button id="btn-ai-settings" class="w-full touch-target flex items-center justify-between p-3.5 rounded-xl bg-elevated border border-line text-left">
            <div>
              <div class="text-sm font-medium text-slate-100">Escaneo con IA (Local)</div>
              <div class="text-xs mt-0.5 ${isAIConfigured() ? 'text-emerald-fin' : 'text-slate-400'}">${isAIConfigured() ? `Activa · ${escapeHTML(loadAIConfig().model)}` : 'Configura tu API Key para autocompletar facturas'}</div>
            </div>
            <i data-lucide="sparkles" class="w-4 h-4 text-cobalt shrink-0"></i>
          </button>

          <button id="btn-open-archive-data" class="w-full touch-target flex items-center justify-between p-3.5 rounded-xl bg-elevated border border-line text-left">
            <div>
              <div class="text-sm font-medium text-slate-100">Archivo de Facturas (Local)</div>
              <div class="text-xs text-slate-400 mt-0.5 tabular-nums">${invoiceCache.length} foto(s) · ${formatBytes(getArchiveTotalBytes())} en IndexedDB</div>
            </div>
            <i data-lucide="folder-archive" class="w-4 h-4 text-amber-fin shrink-0"></i>
          </button>

          <button id="btn-export-json" class="w-full touch-target flex items-center justify-between p-3.5 rounded-xl bg-elevated border border-line text-left">
            <div>
              <div class="text-sm font-medium text-slate-100">Exportar Respaldo JSON</div>
              <div class="text-xs text-slate-400 mt-0.5">Datos financieros (fotos aparte en IndexedDB)</div>
            </div>
            <i data-lucide="download" class="w-4 h-4 text-cobalt shrink-0"></i>
          </button>

          <button id="btn-import-json" class="w-full touch-target flex items-center justify-between p-3.5 rounded-xl bg-elevated border border-line text-left">
            <div>
              <div class="text-sm font-medium text-slate-100">Importar Respaldo JSON</div>
              <div class="text-xs text-slate-400 mt-0.5">Restaurar desde archivo guardado</div>
            </div>
            <i data-lucide="upload" class="w-4 h-4 text-amber-fin shrink-0"></i>
          </button>

          <div class="pt-2 border-t border-line space-y-2.5">
            <button id="btn-wipe-all" class="w-full touch-target flex items-center justify-between p-3.5 rounded-xl bg-coral-fin/10 border border-coral-fin/25 text-left">
              <div>
                <div class="text-sm font-medium text-coral-fin">Limpiar Todo (En Cero)</div>
                <div class="text-xs text-slate-400 mt-0.5">Borrar ventas, gastos, clientes y lotes</div>
              </div>
              <i data-lucide="trash-2" class="w-4 h-4 text-coral-fin shrink-0"></i>
            </button>
          </div>
        </div>
      `);

      document.getElementById('btn-install-inside').addEventListener('click', () => { closeModal(); handleInstallAction(); });
      document.getElementById('btn-security-settings').addEventListener('click', () => openSecuritySettingsModal());
      document.getElementById('btn-note-settings').addEventListener('click', () => openDeliveryNoteSettingsModal(() => openDataModal()));
      document.getElementById('btn-export-excel').addEventListener('click', () => { closeModal(); exportFullExcel(); });
      document.getElementById('btn-firebase-settings').addEventListener('click', () => openFirebaseSettingsModal(() => openDataModal()));
      document.getElementById('btn-ai-settings').addEventListener('click', () => openAISettingsModal(() => openDataModal()));
      document.getElementById('btn-open-archive-data').addEventListener('click', () => { closeModal(); uiState.currentView = 'inventario'; uiState.invTab = 'archivo'; renderApp(); });
      document.getElementById('btn-export-json').addEventListener('click', () => { closeModal(); exportJSONBackup(); });
      document.getElementById('btn-import-json').addEventListener('click', () => document.getElementById('json-import-input').click());
      document.getElementById('btn-wipe-all').addEventListener('click', () => {
        openConfirmModal('Limpiar todo', 'Se eliminarán todas las ventas, gastos, clientes, lotes y las fotos archivadas en este teléfono. Esta acción no se puede deshacer.', async () => {
          state = getEmptyData(); saveState();
          await idbClearInvoices();
          showToast('Base de datos y archivo en cero', 'info');
          renderApp();
        });
      });
    }

    /* ==========================================================================
       7.5 CUSTOM MOBILE BOTTOM-SHEET PICKERS: HLSelect & HLDatePicker
       ========================================================================== */
    let activePickerCleanup = null;

    function closeActivePicker() {
      if (typeof activePickerCleanup === 'function') {
        activePickerCleanup();
        activePickerCleanup = null;
      }
    }

    function refreshHLControl(el) {
      if (el && el._hlInstance && typeof el._hlInstance.refresh === 'function') {
        el._hlInstance.refresh();
      }
    }

    function formatSpanishDateHeader(iso) {
      if (!iso) return { headline: 'Sin fecha', year: '' };
      const [y, m, d] = iso.split('-').map(Number);
      const dt = new Date(y, m - 1, d);
      const days = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
      const months = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
      return {
        headline: `${days[dt.getDay()]}, ${d} de ${months[m - 1]}`,
        year: String(y),
      };
    }

    function addDaysISO(baseIso, days) {
      const [y, m, d] = (baseIso || todayISO()).split('-').map(Number);
      const dt = new Date(y, m - 1, d + days);
      return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
    }

    class HLSelect {
      constructor(selectEl) {
        this.select = selectEl;
        this.title = selectEl.dataset.hlTitle || 'Seleccionar opción';
        this.wrap = document.createElement('div');
        this.wrap.className = 'hl-select-wrap relative w-full';

        this.trigger = document.createElement('button');
        this.trigger.type = 'button';
        this.trigger.className = 'hl-trigger text-sm';
        this.trigger.setAttribute('aria-haspopup', 'listbox');
        this.trigger.setAttribute('aria-expanded', 'false');
        this.trigger.innerHTML = `
          <span class="hl-label truncate text-slate-100"></span>
          <i data-lucide="chevron-down" class="w-4 h-4 text-slate-400 hl-chevron"></i>
        `;

        selectEl.parentNode.insertBefore(this.wrap, selectEl);
        this.wrap.appendChild(selectEl);
        this.wrap.appendChild(this.trigger);
        selectEl.classList.add('hl-native-hidden');
        selectEl.setAttribute('tabindex', '-1');
        selectEl.dataset.hlEnhanced = '1';
        selectEl._hlInstance = this;

        this.trigger.addEventListener('click', () => {
          if (this.trigger.getAttribute('aria-expanded') === 'true') closeActivePicker();
          else this.open();
        });

        this.refresh();
        lucide.createIcons({ nodes: [this.trigger] });
      }

      refresh() {
        const opt = this.select.options[this.select.selectedIndex];
        const labelEl = this.trigger.querySelector('.hl-label');
        if (labelEl) {
          const isPlaceholder = !opt || (opt.value === '' && opt.disabled);
          labelEl.textContent = opt ? opt.textContent.trim() : 'Seleccionar...';
          labelEl.className = `hl-label truncate ${isPlaceholder ? 'text-slate-500' : 'text-slate-100'}`;
        }
      }

      open() {
        closeActivePicker();
        const portal = document.getElementById('hl-picker-portal');
        const options = Array.from(this.select.options)
          .filter(o => !o.disabled)
          .map((o, idx) => ({
            value: o.value,
            label: o.textContent.trim(),
            index: idx,
          }));
        const showSearch = options.length > 6;

        portal.innerHTML = '';
        portal.classList.add('hl-open');
        portal.setAttribute('aria-hidden', 'false');
        this.trigger.setAttribute('aria-expanded', 'true');

        const backdrop = document.createElement('div');
        backdrop.className = 'hl-backdrop';
        portal.appendChild(backdrop);

        const panel = document.createElement('div');
        panel.className = 'hl-sheet';
        panel.setAttribute('role', 'listbox');
        panel.innerHTML = `
          <div class="pt-2.5 pb-1 flex justify-center"><div class="w-10 h-1 rounded-full bg-slate-600/70"></div></div>
          <div class="px-4 py-3 border-b border-line flex items-center justify-between">
            <span class="font-display font-semibold text-sm text-slate-100">${escapeHTML(this.title)}</span>
            <button type="button" class="hl-close-btn p-1.5 rounded-lg text-slate-400" aria-label="Cerrar">
              <i data-lucide="x" class="w-4 h-4"></i>
            </button>
          </div>
          ${showSearch ? `
            <div class="p-3 border-b border-line bg-base/40">
              <div class="relative">
                <i data-lucide="search" class="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2"></i>
                <input type="text" class="hl-search-inp input-field w-full pl-10 pr-3 text-sm" placeholder="Filtrar opciones..." autocomplete="off" />
              </div>
            </div>
          ` : ''}
          <div class="hl-options-list overflow-y-auto divide-y divide-white/[0.04]"></div>
        `;
        portal.appendChild(panel);
        lucide.createIcons({ nodes: [panel] });

        const listEl = panel.querySelector('.hl-options-list');
        const searchInp = panel.querySelector('.hl-search-inp');
        let filtered = options;

        const renderOptions = () => {
          if (filtered.length === 0) {
            listEl.innerHTML = `<div class="p-6 text-center text-xs text-slate-500">Sin coincidencias</div>`;
            return;
          }
          listEl.innerHTML = filtered.map(o => {
            const selected = o.value === this.select.value;
            return `
              <button type="button" role="option" aria-selected="${selected}" data-val="${escapeHTML(o.value)}"
                class="hl-option-row ${selected ? 'hl-selected' : ''}">
                <span class="truncate">${escapeHTML(o.label)}</span>
                ${selected ? '<i data-lucide="check" class="w-4 h-4 text-cobalt shrink-0"></i>' : ''}
              </button>
            `;
          }).join('');
          lucide.createIcons({ nodes: [listEl] });
          listEl.querySelectorAll('.hl-option-row').forEach(btn => {
            btn.addEventListener('click', () => this.selectValue(btn.dataset.val));
          });
        };

        renderOptions();

        requestAnimationFrame(() => {
          backdrop.classList.add('hl-visible');
          panel.classList.add('hl-visible');
        });

        if (searchInp) {
          searchInp.addEventListener('input', () => {
            const q = searchInp.value.trim().toLowerCase();
            filtered = options.filter(o => o.label.toLowerCase().includes(q));
            renderOptions();
          });
        }

        panel.querySelector('.hl-close-btn').addEventListener('click', closeActivePicker);
        backdrop.addEventListener('click', closeActivePicker);
        attachSheetSwipeToDismiss(panel, closeActivePicker, { centeredX: true });

        activePickerCleanup = () => {
          this.trigger.setAttribute('aria-expanded', 'false');
          portal.innerHTML = '';
          portal.classList.remove('hl-open');
          portal.setAttribute('aria-hidden', 'true');
        };
      }

      selectValue(val) {
        const changed = this.select.value !== val;
        this.select.value = val;
        this.trigger.classList.remove('input-error');
        this.refresh();
        closeActivePicker();
        if (changed) {
          this.select.dispatchEvent(new Event('change', { bubbles: true }));
        }
      }
    }

    class HLDatePicker {
      constructor(inputEl) {
        this.input = inputEl;
        this.title = inputEl.dataset.hlTitle || 'Seleccionar fecha';
        this.placeholder = inputEl.dataset.hlPlaceholder || 'Elegir fecha';
        this.clearable = inputEl.dataset.hlClearable === 'true';
        this.presetMode = inputEl.dataset.hlPreset || 'default';

        this.wrap = document.createElement('div');
        this.wrap.className = 'hl-date-wrap relative w-full';

        this.trigger = document.createElement('button');
        this.trigger.type = 'button';
        this.trigger.className = 'hl-trigger text-xs';
        this.trigger.setAttribute('aria-haspopup', 'dialog');
        this.trigger.setAttribute('aria-expanded', 'false');
        this.trigger.innerHTML = `
          <span class="flex items-center gap-2 min-w-0">
            <i data-lucide="calendar" class="w-4 h-4 text-cobalt shrink-0"></i>
            <span class="hl-date-label tabular-nums truncate"></span>
          </span>
          <span class="hl-clear-slot shrink-0"></span>
        `;

        inputEl.parentNode.insertBefore(this.wrap, inputEl);
        this.wrap.appendChild(inputEl);
        this.wrap.appendChild(this.trigger);
        inputEl.classList.add('hl-native-hidden');
        inputEl.setAttribute('tabindex', '-1');
        inputEl.dataset.hlEnhanced = '1';
        inputEl._hlInstance = this;

        this.trigger.addEventListener('click', e => {
          if (e.target.closest('.hl-clear-btn')) {
            e.stopPropagation();
            this.setValue('');
            return;
          }
          if (this.trigger.getAttribute('aria-expanded') === 'true') closeActivePicker();
          else this.open();
        });

        this.refresh();
        lucide.createIcons({ nodes: [this.trigger] });
      }

      refresh() {
        const val = this.input.value;
        const lbl = this.trigger.querySelector('.hl-date-label');
        const clearSlot = this.trigger.querySelector('.hl-clear-slot');
        if (val) {
          lbl.textContent = formatSpanishDateReadable(val);
          lbl.className = 'hl-date-label tabular-nums truncate text-slate-100';
          clearSlot.innerHTML = this.clearable
            ? `<span role="button" class="hl-clear-btn p-1 rounded text-slate-400 inline-flex" aria-label="Limpiar"><i data-lucide="x" class="w-3.5 h-3.5"></i></span>`
            : '';
        } else {
          lbl.textContent = this.placeholder;
          lbl.className = 'hl-date-label truncate text-slate-500';
          clearSlot.innerHTML = '';
        }
        lucide.createIcons({ nodes: [clearSlot] });
      }

      setValue(iso) {
        this.input.value = iso;
        this.refresh();
        closeActivePicker();
        this.input.dispatchEvent(new Event('input', { bubbles: true }));
        this.input.dispatchEvent(new Event('change', { bubbles: true }));
      }

      open() {
        closeActivePicker();
        const portal = document.getElementById('hl-picker-portal');
        const today = todayISO();
        const initial = this.input.value || today;
        let [viewYear, viewMonth] = initial.split('-').map(Number);
        viewMonth -= 1;
        let pickerView = 'days';

        const monthNames = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
        const monthShort = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

        portal.innerHTML = '';
        portal.classList.add('hl-open');
        portal.setAttribute('aria-hidden', 'false');
        this.trigger.setAttribute('aria-expanded', 'true');

        const backdrop = document.createElement('div');
        backdrop.className = 'hl-backdrop';
        portal.appendChild(backdrop);

        const panel = document.createElement('div');
        panel.className = 'hl-sheet';
        portal.appendChild(panel);

        const presets = this.presetMode === 'due'
          ? [
              { label: '+7 días', val: addDaysISO(today, 7) },
              { label: '+15 días', val: addDaysISO(today, 15) },
              { label: '+30 días', val: addDaysISO(today, 30) },
            ]
          : [
              { label: 'Hoy', val: today },
              { label: 'Ayer', val: addDaysISO(today, -1) },
              { label: 'Inicio mes', val: `${today.slice(0, 7)}-01` },
            ];

        const renderCalendar = () => {
          const firstDay = new Date(viewYear, viewMonth, 1).getDay();
          const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
          const prevMonthDays = new Date(viewYear, viewMonth, 0).getDate();
          const selectedVal = this.input.value;
          const headerInfo = formatSpanishDateHeader(selectedVal || today);

          let bodyHtml = '';
          if (pickerView === 'days') {
            let cells = '';
            for (let i = firstDay - 1; i >= 0; i--) {
              const d = prevMonthDays - i;
              const pm = viewMonth === 0 ? 12 : viewMonth;
              const py = viewMonth === 0 ? viewYear - 1 : viewYear;
              const iso = `${py}-${String(pm).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
              cells += `<button type="button" data-pick-day="${iso}" class="hl-cal-cell hl-outside">${d}</button>`;
            }
            for (let d = 1; d <= daysInMonth; d++) {
              const iso = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
              const isToday = iso === today;
              const isSel = iso === selectedVal;
              cells += `<button type="button" data-pick-day="${iso}" class="hl-cal-cell ${isToday ? 'hl-today' : ''} ${isSel ? 'hl-selected' : ''}">${d}</button>`;
            }
            const totalCells = firstDay + daysInMonth;
            const trailing = (7 - (totalCells % 7)) % 7;
            for (let d = 1; d <= trailing; d++) {
              const nm = viewMonth === 11 ? 1 : viewMonth + 2;
              const ny = viewMonth === 11 ? viewYear + 1 : viewYear;
              const iso = `${ny}-${String(nm).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
              cells += `<button type="button" data-pick-day="${iso}" class="hl-cal-cell hl-outside">${d}</button>`;
            }
            bodyHtml = `
              <div class="grid grid-cols-7 gap-1 text-center text-[11px] font-mono text-slate-500 mb-1.5">
                <span>D</span><span>L</span><span>M</span><span>X</span><span>J</span><span>V</span><span>S</span>
              </div>
              <div class="grid grid-cols-7 gap-1">${cells}</div>
            `;
          } else {
            bodyHtml = `
              <div class="flex items-center justify-between mb-3">
                <button type="button" data-yr-step="-1" class="w-10 h-10 rounded-xl bg-elevated border border-line flex items-center justify-center text-slate-300"><i data-lucide="chevron-left" class="w-4 h-4"></i></button>
                <span class="font-display font-semibold text-sm text-slate-100 tabular-nums">${viewYear}</span>
                <button type="button" data-yr-step="1" class="w-10 h-10 rounded-xl bg-elevated border border-line flex items-center justify-center text-slate-300"><i data-lucide="chevron-right" class="w-4 h-4"></i></button>
              </div>
              <div class="grid grid-cols-3 gap-2">
                ${monthShort.map((ms, idx) => `
                  <button type="button" data-pick-month="${idx}" class="py-3 rounded-xl text-xs font-medium border ${
                    idx === viewMonth ? 'bg-cobalt text-[#07111C] border-cobalt' : 'bg-elevated text-slate-300 border-line'
                  }">${ms}</button>
                `).join('')}
              </div>
            `;
          }

          panel.innerHTML = `
            <div class="pt-2.5 pb-1 flex justify-center"><div class="w-10 h-1 rounded-full bg-slate-600/70"></div></div>
            <div class="px-4 py-3 border-b border-line bg-elevated/60 flex items-start justify-between gap-2">
              <div>
                <div class="flex items-center gap-2">
                  <span class="text-[10px] font-semibold uppercase tracking-wider text-slate-400">${escapeHTML(this.title)}</span>
                  ${headerInfo.year ? `<span class="text-[10px] font-mono px-1.5 py-0.5 rounded bg-cobalt/15 text-cobalt border border-cobalt/30">${headerInfo.year}</span>` : ''}
                </div>
                <div class="font-display font-semibold text-lg text-slate-100 mt-0.5 leading-tight">${headerInfo.headline}</div>
              </div>
              <button type="button" class="hl-close-btn p-1.5 text-slate-400" aria-label="Cerrar"><i data-lucide="x" class="w-4 h-4"></i></button>
            </div>

            <div class="px-4 pt-3 pb-2 flex flex-wrap gap-1.5">
              ${presets.map(p => `
                <button type="button" data-preset-val="${p.val}" class="px-3 py-1.5 rounded-xl text-xs font-medium bg-elevated border border-line text-slate-300 active:border-cobalt active:text-cobalt">
                  ${p.label}
                </button>
              `).join('')}
            </div>

            <div class="px-4 py-2 flex items-center justify-between">
              <button type="button" data-nav-month="-1" class="w-10 h-10 rounded-xl bg-elevated border border-line flex items-center justify-center text-slate-300" aria-label="Mes anterior">
                <i data-lucide="chevron-left" class="w-4 h-4"></i>
              </button>
              <button type="button" id="hl-toggle-ym" class="px-3 py-2 rounded-xl font-display font-semibold text-sm text-slate-100 flex items-center gap-1.5">
                <span>${monthNames[viewMonth]} ${viewYear}</span>
                <i data-lucide="chevron-down" class="w-3.5 h-3.5 text-slate-400"></i>
              </button>
              <button type="button" data-nav-month="1" class="w-10 h-10 rounded-xl bg-elevated border border-line flex items-center justify-center text-slate-300" aria-label="Mes siguiente">
                <i data-lucide="chevron-right" class="w-4 h-4"></i>
              </button>
            </div>

            <div class="px-4 py-2">${bodyHtml}</div>

            <div class="px-4 py-3 border-t border-line flex items-center justify-between gap-2 bg-base/40">
              ${this.clearable ? `<button type="button" id="hl-cal-clear" class="px-3 py-2 rounded-xl text-xs font-medium text-coral-fin">Borrar</button>` : '<span></span>'}
              <div class="flex items-center gap-2">
                <button type="button" id="hl-cal-today" class="px-3.5 py-2 rounded-xl text-xs font-medium bg-elevated text-slate-200 border border-line">Hoy</button>
                <button type="button" class="hl-close-btn px-3 py-2 rounded-xl text-xs font-medium text-slate-400">Cancelar</button>
              </div>
            </div>
          `;

          lucide.createIcons({ nodes: [panel] });

          panel.querySelectorAll('.hl-close-btn').forEach(b => b.addEventListener('click', closeActivePicker));
          panel.querySelectorAll('[data-preset-val]').forEach(b => b.addEventListener('click', () => this.setValue(b.dataset.presetVal)));
          panel.querySelectorAll('[data-pick-day]').forEach(b => b.addEventListener('click', () => this.setValue(b.dataset.pickDay)));
          panel.querySelectorAll('[data-nav-month]').forEach(b => b.addEventListener('click', () => {
            viewMonth += parseInt(b.dataset.navMonth, 10);
            if (viewMonth < 0) { viewMonth = 11; viewYear -= 1; }
            if (viewMonth > 11) { viewMonth = 0; viewYear += 1; }
            renderCalendar();
          }));
          const toggleYM = panel.querySelector('#hl-toggle-ym');
          if (toggleYM) toggleYM.addEventListener('click', () => { pickerView = pickerView === 'days' ? 'months' : 'days'; renderCalendar(); });
          panel.querySelectorAll('[data-yr-step]').forEach(b => b.addEventListener('click', () => { viewYear += parseInt(b.dataset.yrStep, 10); renderCalendar(); }));
          panel.querySelectorAll('[data-pick-month]').forEach(b => b.addEventListener('click', () => { viewMonth = parseInt(b.dataset.pickMonth, 10); pickerView = 'days'; renderCalendar(); }));
          const clearBtn = panel.querySelector('#hl-cal-clear');
          if (clearBtn) clearBtn.addEventListener('click', () => this.setValue(''));
          const todayBtn = panel.querySelector('#hl-cal-today');
          if (todayBtn) todayBtn.addEventListener('click', () => this.setValue(today));
        };

        renderCalendar();
        requestAnimationFrame(() => {
          backdrop.classList.add('hl-visible');
          panel.classList.add('hl-visible');
        });

        backdrop.addEventListener('click', closeActivePicker);
        attachSheetSwipeToDismiss(panel, closeActivePicker, { centeredX: true });

        activePickerCleanup = () => {
          this.trigger.setAttribute('aria-expanded', 'false');
          portal.innerHTML = '';
          portal.classList.remove('hl-open');
          portal.setAttribute('aria-hidden', 'true');
        };
      }
    }

    function enhanceCustomControls(root = document) {
      if (!root) return;
      root.querySelectorAll('select:not([data-hl-enhanced])').forEach(sel => new HLSelect(sel));
      root.querySelectorAll('input[type="date"]:not([data-hl-enhanced])').forEach(inp => new HLDatePicker(inp));
    }

    /* ==========================================================================
       8. EVENTS & INIT
       ========================================================================== */
    const _searchDebounceTimers = {};
    function bindDebouncedSearch(inputId, setterFn, delayMs = 170) {
      const inp = document.getElementById(inputId);
      if (!inp) return;
      inp.addEventListener('input', e => {
        const val = e.target.value;
        const posStart = e.target.selectionStart;
        const posEnd = e.target.selectionEnd;
        setterFn(val);
        if (_searchDebounceTimers[inputId]) clearTimeout(_searchDebounceTimers[inputId]);
        _searchDebounceTimers[inputId] = setTimeout(() => {
          renderApp({ noReveal: true });
          const el = document.getElementById(inputId);
          if (el) {
            el.focus();
            const safeStart = typeof posStart === 'number' ? Math.min(posStart, el.value.length) : el.value.length;
            const safeEnd = typeof posEnd === 'number' ? Math.min(posEnd, el.value.length) : safeStart;
            try { el.setSelectionRange(safeStart, safeEnd); } catch (err) {}
          }
        }, delayMs);
      });
    }

    function bindViewEvents() {
      document.querySelectorAll('[data-goto]').forEach(btn => btn.addEventListener('click', () => navigateToView(btn.dataset.goto)));
      document.querySelectorAll('[data-goto-pending]').forEach(btn => btn.addEventListener('click', () => {
        navigateToView('ventas', () => { uiState.salesTab = 'ventas'; uiState.salesStatus = 'pendientes'; });
      }));
      document.querySelectorAll('[data-hero-action]').forEach(btn => btn.addEventListener('click', () => {
        const act = btn.dataset.heroAction;
        if (act === 'sale') openSaleModal();
        else if (act === 'expense') openExpenseModal();
        else if (act === 'batch') { navigateToView('inventario', () => { uiState.invTab = 'lotes'; }); openNewBatchModal(); }
      }));
      const toggleAlertsBtn = document.getElementById('btn-toggle-alerts');
      if (toggleAlertsBtn) toggleAlertsBtn.addEventListener('click', () => { uiState.alertsExpanded = !uiState.alertsExpanded; renderApp({ noReveal: true }); });
      document.querySelectorAll('[data-open-client]').forEach(btn => btn.addEventListener('click', () => openClientDetailModal(btn.dataset.openClient)));
      document.querySelectorAll('[data-wa-client]').forEach(btn => btn.addEventListener('click', () => launchWhatsAppReminder({ clientId: btn.dataset.waClient, saleId: btn.dataset.waSale || null })));
      document.querySelectorAll('[data-collect-sale]').forEach(btn => btn.addEventListener('click', () => openCollectModal(btn.dataset.collectSale)));
      document.querySelectorAll('[data-note-sale]').forEach(btn => btn.addEventListener('click', () => openDeliveryNoteModal(btn.dataset.noteSale)));

      // Balance Filters (noReveal: true prevents full-page re-animation / flicker)
      document.querySelectorAll('[data-balance-filter]').forEach(btn => btn.addEventListener('click', () => {
        uiState.balanceFilter = btn.dataset.balanceFilter;
        renderApp({ noReveal: true });
      }));
      document.querySelectorAll('[data-filter-jump]').forEach(btn => btn.addEventListener('click', () => {
        uiState.balanceFilter = btn.dataset.filterJump;
        uiState.balanceCategory = 'todas';
        renderApp({ noReveal: true });
        const listEl = document.getElementById('ledger-extract-list');
        if (listEl) listEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }));
      const toggleFilters = document.getElementById('btn-toggle-ledger-filters');
      if (toggleFilters) toggleFilters.addEventListener('click', () => { uiState.balanceFiltersOpen = !uiState.balanceFiltersOpen; renderApp({ noReveal: true }); });
      const catSel = document.getElementById('balance-cat-select');
      if (catSel) catSel.addEventListener('change', e => { uiState.balanceCategory = e.target.value; renderApp({ noReveal: true }); });
      const dFrom = document.getElementById('balance-date-from');
      if (dFrom) dFrom.addEventListener('change', e => { uiState.balanceDateFrom = e.target.value; renderApp({ noReveal: true }); });
      const dTo = document.getElementById('balance-date-to');
      if (dTo) dTo.addEventListener('change', e => { uiState.balanceDateTo = e.target.value; renderApp({ noReveal: true }); });
      const btnClear = document.getElementById('btn-clear-ledger-filters');
      if (btnClear) btnClear.addEventListener('click', () => {
        uiState.balanceFilter = 'todos'; uiState.balanceCategory = 'todas'; uiState.balanceDateFrom = ''; uiState.balanceDateTo = ''; uiState.balanceSearch = '';
        renderApp({ noReveal: true });
      });
      bindDebouncedSearch('balance-search-input', val => { uiState.balanceSearch = val; });
      document.querySelectorAll('[data-open-ledger]').forEach(btn => {
        btn.addEventListener('click', () => {
          openLedgerItemModal(btn.dataset.ledgerType, btn.dataset.openLedger, btn.dataset.ledgerParent);
        });
      });
      document.querySelectorAll('[data-sale-actions]').forEach(btn => {
        btn.addEventListener('click', () => openSaleActionsModal(btn.dataset.saleActions));
      });

      // Inventory
      document.querySelectorAll('[data-inv-tab]').forEach(btn => btn.addEventListener('click', () => {
        if (uiState.invTab === btn.dataset.invTab) return;
        uiState.invTab = btn.dataset.invTab;
        renderApp({ noReveal: true });
      }));
      const btnNewProd = document.getElementById('btn-new-product');
      if (btnNewProd) btnNewProd.addEventListener('click', openNewProductModal);
      const btnStartTrip = document.getElementById('btn-start-trip');
      if (btnStartTrip) btnStartTrip.addEventListener('click', openStartTripModal);
      document.querySelectorAll('[data-end-trip]').forEach(btn => btn.addEventListener('click', openEndTripModal));
      document.querySelectorAll('[data-trip-add-invoice]').forEach(btn => btn.addEventListener('click', () => {
        const active = getActiveTrip();
        openArchiveInvoiceModal({ prefillBatchId: active ? active.batch.id : null });
      }));
      const btnNewBatch = document.getElementById('btn-new-batch');
      if (btnNewBatch) btnNewBatch.addEventListener('click', openNewBatchModal);
      document.querySelectorAll('[data-edit-price]').forEach(btn => btn.addEventListener('click', () => openEditPriceModal(btn.dataset.editPrice)));
      document.querySelectorAll('[data-receive-batch]').forEach(btn => btn.addEventListener('click', () => openReceiveBatchModal(btn.dataset.receiveBatch)));
      document.querySelectorAll('[data-delete-empty-batch]').forEach(btn => btn.addEventListener('click', () => {
        const bid = btn.dataset.deleteEmptyBatch;
        openConfirmModal('Eliminar lote vacío', 'Este lote no tiene productos ni facturas asociadas. ¿Deseas eliminarlo?', () => {
          if (deleteEmptyBatch(bid)) { showToast('Lote vacío eliminado'); renderApp({ noReveal: true }); }
        });
      }));

      // Invoice Archive (Phase 9A — Live Camera + Native Labels)
      const btnArchAI = document.getElementById('btn-arch-ai-status');
      if (btnArchAI) btnArchAI.addEventListener('click', () => openAISettingsModal(() => { closeModal(); renderApp({ noReveal: true }); }));
      const btnInvCam = document.getElementById('btn-inv-camera');
      if (btnInvCam) btnInvCam.addEventListener('click', () => openLiveCameraModal(null));
      const lblInvCam = document.getElementById('lbl-inv-camera');
      if (lblInvCam) lblInvCam.addEventListener('click', () => prepareInvoicePickContext(null));
      const lblInvGal = document.getElementById('lbl-inv-gallery');
      if (lblInvGal) lblInvGal.addEventListener('click', () => prepareInvoicePickContext(null));
      const lblWarnGal = document.getElementById('lbl-warn-gallery');
      if (lblWarnGal) lblWarnGal.addEventListener('click', () => prepareInvoicePickContext(null));
      const btnWarnDismiss = document.getElementById('btn-warn-dismiss');
      if (btnWarnDismiss) btnWarnDismiss.addEventListener('click', () => {
        invoiceCameraReturnWarning = null;
        clearCameraIntentFlag();
        renderApp({ noReveal: true });
      });
      document.querySelectorAll('[data-arch-type]').forEach(btn => btn.addEventListener('click', () => {
        uiState.archiveDocType = btn.dataset.archType; renderApp({ noReveal: true });
      }));
      const btnToggleArchFilters = document.getElementById('btn-toggle-arch-filters');
      if (btnToggleArchFilters) btnToggleArchFilters.addEventListener('click', () => {
        uiState.archiveFiltersOpen = !uiState.archiveFiltersOpen; renderApp({ noReveal: true });
      });
      const archSupSel = document.getElementById('archive-supplier-select');
      if (archSupSel) archSupSel.addEventListener('change', e => { uiState.archiveSupplier = e.target.value; renderApp({ noReveal: true }); });
      const archMonSel = document.getElementById('archive-month-select');
      if (archMonSel) archMonSel.addEventListener('change', e => { uiState.archiveMonth = e.target.value; renderApp({ noReveal: true }); });
      const archClear = document.getElementById('btn-clear-arch-filters');
      if (archClear) archClear.addEventListener('click', () => {
        uiState.archiveDocType = 'todos'; uiState.archiveSupplier = 'todos'; uiState.archiveMonth = 'todos'; uiState.archiveSearch = '';
        renderApp({ noReveal: true });
      });
      bindDebouncedSearch('archive-search-input', val => { uiState.archiveSearch = val; });
      document.querySelectorAll('[data-open-invoice]').forEach(btn => btn.addEventListener('click', () => {
        openInvoiceDetailModal(btn.dataset.openInvoice, btn.dataset.returnBatch || null);
      }));
      document.querySelectorAll('[data-attach-batch-inv]').forEach(btn => btn.addEventListener('click', () => {
        openArchiveInvoiceModal({ prefillBatchId: btn.dataset.attachBatchInv });
      }));

      // Sales
      document.querySelectorAll('[data-sales-tab]').forEach(btn => btn.addEventListener('click', () => {
        if (uiState.salesTab === btn.dataset.salesTab) return;
        uiState.salesTab = btn.dataset.salesTab;
        renderApp({ noReveal: true });
      }));
      document.querySelectorAll('[data-sales-status]').forEach(btn => btn.addEventListener('click', () => {
        uiState.salesStatus = btn.dataset.salesStatus;
        renderApp({ noReveal: true });
      }));
      bindDebouncedSearch('sales-search-input', val => { uiState.salesSearch = val; });

      // Clients
      bindDebouncedSearch('clients-search-input', val => { uiState.clientsSearch = val; });
      const cliSort = document.getElementById('clients-sort-select');
      if (cliSort) cliSort.addEventListener('change', e => { uiState.clientsSort = e.target.value; renderApp({ noReveal: true }); });
      const btnNewCli = document.getElementById('btn-new-client');
      if (btnNewCli) btnNewCli.addEventListener('click', () => openClientFormModal());

      // Closures
      document.querySelectorAll('[data-closure-mode]').forEach(btn => btn.addEventListener('click', () => {
        uiState.closureMode = btn.dataset.closureMode;
        uiState.closurePeriod = getAvailablePeriods(uiState.closureMode)[0].value;
        renderApp({ noReveal: true });
      }));
      const perSel = document.getElementById('closure-period-select');
      if (perSel) perSel.addEventListener('change', e => { uiState.closurePeriod = e.target.value; renderApp({ noReveal: true }); });
      const btnExpClo = document.getElementById('btn-export-closure');
      if (btnExpClo) btnExpClo.addEventListener('click', () => exportClosureExcel(uiState.closureMode, uiState.closurePeriod));
    }

    /* ==========================================================================
       7.8 AUTH REWORK: FACE ID, ROLES (ELÍAS / EMPLEADO) Y ADMIN (LOGO HOLD 3s)
       ========================================================================== */
    const AUTH_KEY = 'elios_auth_v1';
    const AUTH_SESSION_KEY = 'elios_auth_session_v1';

    let authState = {
      initialized: false,
      ownerName: 'Elías',
      pinHash: '',
      employeePinHash: '',
      passkey: null, // { credentialId, label, createdAt }
      requireBiometricOnOpen: false,
      lockTimeoutMinutes: 1, // 0 = siempre al salir; 1, 3, 5, 15, 30 min
    };

    let sessionAuth = {
      authenticated: false,
      role: 'owner', // 'owner' | 'employee'
      isAdmin: false,
      lastActiveAt: Date.now(),
    };
    let biometricPromptInFlight = false;
    let adminLogoHoldTimer = null;

    /* Puente único entre app.js y js/auth-firebase.js */
    window.__eliosBridge = {
      getState: () => state,
      setState: next => { state = next; },
      afterRemoteState: () => {
        migrateLegacyExpenses(state);
        ensureSettings(state);
        saveState({ skipCloudPush: true });
      },
      getAuthState: () => authState,
      setAuthState: next => { authState = next; },
      afterRemoteAuth: () => {
        saveAuthState();
        applyRoleBodyClass();
        if (!sessionAuth.authenticated) {
          const root = document.getElementById('auth-gate-root');
          const activeEl = document.activeElement;
          const isTyping = activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA');
          if (root && root.classList.contains('is-visible') && !isTyping) {
            renderAuthGate(authState.initialized ? 'login' : 'setup');
          }
        }
      },
      isAuthenticated: () => Boolean(sessionAuth && sessionAuth.authenticated),
      render: opts => renderApp(opts || { noReveal: true }),
      showToast: (msg, type) => showToast(msg, type),
    };
    window.showToast = showToast;

    function bufToB64Url(buf) {
      const bytes = new Uint8Array(buf);
      let s = '';
      for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
      return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    }

    function b64UrlToBuf(b64u) {
      const b64 = String(b64u || '').replace(/-/g, '+').replace(/_/g, '/');
      const pad = '='.repeat((4 - (b64.length % 4)) % 4);
      const bin = atob(b64 + pad);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out.buffer;
    }

    async function hashSecret(secret) {
      const clean = String(secret || '').trim();
      if (!clean) return '';
      if (crypto && crypto.subtle && window.isSecureContext) {
        const enc = new TextEncoder().encode(`elios_v1:${clean}`);
        const digest = await crypto.subtle.digest('SHA-256', enc);
        return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
      }
      let h = 2166136261;
      for (let i = 0; i < clean.length; i++) {
        h ^= clean.charCodeAt(i);
        h = Math.imul(h, 16777619);
      }
      return `fb_${(h >>> 0).toString(16)}`;
    }

    function getLockTimeoutMinutes() {
      const m = Number(authState && authState.lockTimeoutMinutes);
      return Number.isFinite(m) && m >= 0 ? m : 1;
    }

    function isSessionExpired(sess = sessionAuth) {
      if (!sess || !sess.authenticated) return true;
      const mins = getLockTimeoutMinutes();
      if (mins <= 0) return true;
      const last = Number(sess.lastActiveAt) || 0;
      if (!last) return true;
      return (Date.now() - last) >= mins * 60 * 1000;
    }

    let _lastTouchSaveTs = 0;
    function touchSessionActivity(force = false) {
      if (!sessionAuth || !sessionAuth.authenticated) return;
      const now = Date.now();
      sessionAuth.lastActiveAt = now;
      if (force || (now - _lastTouchSaveTs) > 15000) {
        _lastTouchSaveTs = now;
        saveSessionAuth();
      }
    }

    function loadAuthState() {
      try {
        const raw = localStorage.getItem(AUTH_KEY);
        if (raw) {
          const p = JSON.parse(raw);
          if (p && typeof p === 'object') {
            authState = {
              ...authState,
              ...p,
              lockTimeoutMinutes: typeof p.lockTimeoutMinutes === 'number' ? p.lockTimeoutMinutes : 1,
            };
          }
        }
      } catch (e) {}

      // Restaurar memoria de sesión si no ha vencido el tiempo de inactividad
      let restored = null;
      try {
        const rawSess = localStorage.getItem(AUTH_SESSION_KEY);
        if (rawSess) restored = JSON.parse(rawSess);
      } catch (e) {}

      if (authState.initialized && restored && restored.authenticated && !isSessionExpired(restored)) {
        sessionAuth = {
          authenticated: true,
          role: restored.role === 'employee' ? 'employee' : 'owner',
          isAdmin: Boolean(restored.isAdmin),
          lastActiveAt: Date.now(),
        };
        if (typeof window.setAdminSession === 'function') {
          window.setAdminSession(sessionAuth.isAdmin);
        }
        saveSessionAuth();
      } else {
        sessionAuth = { authenticated: false, role: 'owner', isAdmin: false, lastActiveAt: Date.now() };
        try { localStorage.removeItem(AUTH_SESSION_KEY); } catch (e) {}
        try { sessionStorage.removeItem(AUTH_SESSION_KEY); } catch (e) {}
      }
    }

    function saveAuthState() {
      try { localStorage.setItem(AUTH_KEY, JSON.stringify(authState)); } catch (e) {}
    }

    function saveSessionAuth() {
      try { localStorage.setItem(AUTH_SESSION_KEY, JSON.stringify(sessionAuth)); } catch (e) {}
    }

    function isPasskeySupported() {
      return Boolean(
        window.isSecureContext &&
        window.PublicKeyCredential &&
        navigator.credentials &&
        typeof navigator.credentials.create === 'function' &&
        typeof navigator.credentials.get === 'function'
      );
    }

    function getCurrentRole() {
      if (!authState.initialized && !sessionAuth.isAdmin) return 'owner';
      return sessionAuth.role === 'employee' ? 'employee' : 'owner';
    }

    function applyRoleBodyClass() {
      const role = getCurrentRole();
      const admin = Boolean(sessionAuth.isAdmin || (typeof window.isAdminMode === 'function' && window.isAdminMode()));
      document.body.classList.toggle('role-employee', role === 'employee');
      if (typeof window.applyAdminVisibility === 'function') window.applyAdminVisibility();

      const badge = document.getElementById('header-role-badge');
      if (badge) {
        badge.setAttribute('role', 'button');
        badge.setAttribute('tabindex', '0');
        badge.setAttribute('title', 'Toca para cambiar de perfil o bloquear');
        badge.style.cursor = 'pointer';
        if (!sessionAuth.authenticated) {
          badge.classList.add('hidden');
        } else if (admin && role !== 'employee') {
          badge.textContent = 'Admin';
          badge.className = 'text-[9px] font-mono uppercase px-1.5 py-0.5 rounded border shrink-0 bg-cobalt/15 text-cobalt border-cobalt/45';
        } else if (role === 'employee') {
          badge.textContent = 'Empleado';
          badge.className = 'text-[9px] font-mono uppercase px-1.5 py-0.5 rounded border shrink-0 bg-amber-fin/15 text-amber-fin border-amber-fin/40';
        } else {
          badge.textContent = authState.ownerName || 'Elías';
          badge.className = 'text-[9px] font-mono uppercase px-1.5 py-0.5 rounded border shrink-0 bg-emerald-fin/15 text-emerald-fin border-emerald-fin/40';
        }
      }
      if (role === 'employee' && uiState.currentView === 'cierres') {
        uiState.currentView = 'ventas';
      }
    }

    async function enrollFaceIDPasskey(label = 'Face ID / Llave del dispositivo') {
      if (!isPasskeySupported()) {
        throw new Error('Face ID / Passkeys requiere HTTPS (como GitHub Pages) y un navegador compatible.');
      }
      const challenge = new Uint8Array(32);
      crypto.getRandomValues(challenge);
      const userId = new Uint8Array(16);
      crypto.getRandomValues(userId);

      const cred = await navigator.credentials.create({
        publicKey: {
          rp: { name: 'EliOS — Control Financiero' },
          user: {
            id: userId,
            name: 'elias@elios.local',
            displayName: authState.ownerName || 'Elías',
          },
          challenge,
          pubKeyCredParams: [
            { type: 'public-key', alg: -7 },
            { type: 'public-key', alg: -257 },
          ],
          authenticatorSelection: {
            authenticatorAttachment: 'platform',
            userVerification: 'required',
            residentKey: 'preferred',
          },
          timeout: 60000,
        },
      });
      if (!cred) throw new Error('No se pudo registrar la llave biométrica.');
      authState.passkey = {
        credentialId: bufToB64Url(cred.rawId),
        label,
        createdAt: new Date().toISOString(),
      };
      authState.requireBiometricOnOpen = true;
      saveAuthState();
      return authState.passkey;
    }

    function formatWebAuthnError(err, isAuto = false) {
      const name = err && err.name ? String(err.name) : '';
      const msg = err && err.message ? String(err.message) : '';
      if (name === 'NotAllowedError') {
        return isAuto
          ? 'Toca "Desbloquear con Face ID" o ingresa tu PIN.'
          : 'Face ID cancelado o bloqueado. Toca de nuevo o entra con tu PIN.';
      }
      if (name === 'InvalidStateError' || name === 'NotFoundError') {
        return 'No se encontró tu llave de Face ID en este teléfono. Entra con tu PIN y actívalo en Ajustes → Seguridad.';
      }
      if (name === 'SecurityError') {
        return 'Face ID requiere abrir EliOS desde HTTPS (GitHub Pages).';
      }
      return msg || 'No se pudo verificar Face ID. Usa tu PIN para entrar.';
    }

    async function verifyFaceIDPasskey() {
      if (!authState.passkey || !authState.passkey.credentialId) {
        throw new Error('No hay Face ID / llave biométrica registrada en este dispositivo.');
      }
      if (!isPasskeySupported()) {
        throw new Error('Biometría no disponible en este navegador o contexto.');
      }
      const challenge = new Uint8Array(32);
      crypto.getRandomValues(challenge);
      const assertion = await navigator.credentials.get({
        publicKey: {
          challenge,
          allowCredentials: [{
            type: 'public-key',
            id: b64UrlToBuf(authState.passkey.credentialId),
          }],
          userVerification: 'required',
          timeout: 60000,
        },
      });
      if (!assertion) throw new Error('Verificación biométrica cancelada.');
      return true;
    }

    function attemptAutoFaceID() {
      if (!authState.initialized || sessionAuth.authenticated) return;
      if (!authState.passkey || !authState.passkey.credentialId || !isPasskeySupported() || biometricPromptInFlight) return;
      biometricPromptInFlight = true;
      verifyFaceIDPasskey()
        .then(() => unlockSession('owner', false))
        .catch(err => {
          const infoMsg = formatWebAuthnError(err, true);
          const errBox = document.getElementById('auth-err');
          if (errBox && !sessionAuth.authenticated) {
            errBox.textContent = infoMsg;
            errBox.className = 'p-3 rounded-xl bg-cobalt/12 border border-cobalt/35 text-cobalt text-xs';
          }
        })
        .finally(() => { biometricPromptInFlight = false; });
    }

    function unlockSession(role, asAdmin = false) {
      sessionAuth = {
        authenticated: true,
        role: role === 'employee' ? 'employee' : 'owner',
        isAdmin: Boolean(asAdmin),
        lastActiveAt: Date.now(),
      };
      if (typeof window.setAdminSession === 'function') {
        window.setAdminSession(Boolean(asAdmin));
      }
      saveSessionAuth();
      applyRoleBodyClass();
      hideAuthGate();
      renderApp({ noReveal: false });
      const toastMsg = asAdmin
        ? 'Modo Administrador activo'
        : (role === 'employee' ? 'Sesión Empleado activa' : `Bienvenido, ${authState.ownerName || 'Elías'}`);
      showToast(toastMsg);
    }

    function lockAppSession(mode = null) {
      sessionAuth.authenticated = false;
      sessionAuth.isAdmin = false;
      if (typeof window.setAdminSession === 'function') window.setAdminSession(false);
      try { localStorage.removeItem(AUTH_SESSION_KEY); } catch (e) {}
      try { sessionStorage.removeItem(AUTH_SESSION_KEY); } catch (e) {}
      closeModal();
      closeQuickSearch();
      clearProtectedView();
      applyRoleBodyClass();
      renderAuthGate(mode || (authState.initialized ? 'login' : 'setup'));
    }

    function hideAuthGate() {
      if (adminLogoHoldTimer) { clearTimeout(adminLogoHoldTimer); adminLogoHoldTimer = null; }
      const root = document.getElementById('auth-gate-root');
      if (root) {
        // Evitar error aria-hidden con foco retenido dentro del gate
        const activeEl = document.activeElement;
        if (activeEl && root.contains(activeEl) && typeof activeEl.blur === 'function') {
          activeEl.blur();
        }
        root.classList.remove('is-visible');
        root.setAttribute('aria-hidden', 'true');
      }
    }

    function buildAuthLogoEmblemHTML() {
      return `
        <div class="flex flex-col items-center text-center pt-1">
          <button type="button" id="btn-auth-logo-hold" class="auth-logo-hold-btn" aria-label="EliOS">
            <svg class="auth-hold-ring" viewBox="0 0 80 80" aria-hidden="true">
              <circle cx="40" cy="40" r="36" fill="none" stroke="rgba(56, 189, 248, 0.14)" stroke-width="3"></circle>
              <circle class="auth-hold-ring-progress" cx="40" cy="40" r="36" fill="none" stroke="#38BDF8" stroke-width="3" stroke-linecap="round"></circle>
            </svg>
            <svg width="42" height="42" viewBox="0 0 28 28" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
              <rect width="28" height="28" rx="8" fill="#07111C" stroke="#38BDF8" stroke-opacity="0.7" stroke-width="1.2"/>
              <path d="M8 8.5H19.5V11.3H11.2V12.8H17.8V15.3H11.2V16.8H19.5V19.5H8V8.5Z" fill="#38BDF8"/>
              <circle cx="19.5" cy="14" r="1.8" fill="#10B981"/>
            </svg>
          </button>
          <div class="mt-2.5 text-[10px] font-mono uppercase tracking-[0.22em] text-cobalt">EliOS · Control Financiero</div>
        </div>
      `;
    }

    function bindAdminLogoLongPress(card) {
      const btn = card.querySelector('#btn-auth-logo-hold');
      if (!btn) return;
      const cancelHold = () => {
        if (adminLogoHoldTimer) {
          clearTimeout(adminLogoHoldTimer);
          adminLogoHoldTimer = null;
        }
        btn.classList.remove('is-holding');
      };

      const startHold = ev => {
        if (ev.type === 'pointerdown' && ev.button !== undefined && ev.button !== 0) return;
        cancelHold();
        btn.classList.add('is-holding');
        adminLogoHoldTimer = setTimeout(() => {
          adminLogoHoldTimer = null;
          btn.classList.remove('is-holding');
          if (navigator.vibrate) {
            try { navigator.vibrate(40); } catch (e) {}
          }
          renderAuthGate('admin');
        }, 3000);
      };

      btn.addEventListener('pointerdown', startHold);
      btn.addEventListener('pointerup', cancelHold);
      btn.addEventListener('pointerleave', cancelHold);
      btn.addEventListener('pointercancel', cancelHold);
      btn.addEventListener('contextmenu', e => e.preventDefault());
    }

    function renderAuthGate(mode = 'login', errorMsg = '', preferredRole = 'owner') {
      if (adminLogoHoldTimer) { clearTimeout(adminLogoHoldTimer); adminLogoHoldTimer = null; }
      const root = document.getElementById('auth-gate-root');
      const card = document.getElementById('auth-gate-card');
      if (!root || !card) return;

      const isAdminView = mode === 'admin';
      const isSetup = !isAdminView && (!authState.initialized || mode === 'setup');
      const hasPasskey = Boolean(authState.passkey && authState.passkey.credentialId);
      const ownerLabel = authState.ownerName || 'Elías';

      if (isAdminView) {
        const fbUserEmail = window.fbUser && window.fbUser.email ? window.fbUser.email : '';
        const cfg = typeof window.loadFirebaseConfig === 'function' ? window.loadFirebaseConfig() : { email: '' };
        card.innerHTML = `
          <div class="hero-accent-bar"></div>
          <div class="p-5 space-y-4">
            <div class="flex items-center justify-between gap-2">
              <button type="button" id="btn-admin-back" class="min-h-[38px] px-2.5 -ml-1 rounded-xl bg-elevated border border-line text-slate-300 text-xs font-medium inline-flex items-center gap-1">
                <i data-lucide="chevron-left" class="w-4 h-4"></i>
                <span>Volver</span>
              </button>
              <span class="text-[10px] font-mono uppercase tracking-wider px-2.5 py-1 rounded-full bg-cobalt/15 border border-cobalt/45 text-cobalt font-semibold">Modo Admin</span>
            </div>

            <div class="space-y-1">
              <h2 class="font-display font-bold text-lg text-slate-100">Acceso Administrador</h2>
              <p class="text-xs text-slate-400 leading-relaxed">Vincula la nube de Firebase y habilita ajustes técnicos (API Key de IA, sincronización y diagnóstico).</p>
            </div>

            <div id="auth-err" class="${errorMsg ? '' : 'hidden'} p-3 rounded-xl bg-coral-fin/12 border border-coral-fin/40 text-coral-fin text-xs">${escapeHTML(errorMsg)}</div>

            <div class="p-3 rounded-xl border text-xs flex items-center justify-between gap-2 ${fbUserEmail ? 'bg-emerald-fin/10 border-emerald-fin/35 text-emerald-fin' : 'bg-elevated border-line text-slate-300'}">
              <div class="min-w-0">
                <div class="text-[10px] font-mono uppercase opacity-80">Estado de Nube</div>
                <div class="font-semibold truncate mt-0.5">${fbUserEmail ? escapeHTML(fbUserEmail) : 'Sin sesión Firebase activa'}</div>
              </div>
              <i data-lucide="${fbUserEmail ? 'cloud-check' : 'cloud-off'}" class="w-4 h-4 shrink-0"></i>
            </div>

            <button type="button" id="btn-admin-google" class="w-full touch-target flex items-center justify-center gap-2 rounded-xl text-sm font-bold bg-cobalt text-[#07111C] active:bg-cobalt-hover">
              <i data-lucide="shield-check" class="w-4 h-4"></i>
              <span>${fbUserEmail ? 'Cambiar cuenta Google' : 'Entrar con Google (Admin + Nube)'}</span>
            </button>

            <form id="form-admin-email" novalidate class="space-y-2.5 pt-3 border-t border-line/80">
              <div class="text-[11px] font-medium text-slate-400">O inicia sesión con Correo y Contraseña</div>
              <input id="admin-email-inp" type="email" value="${escapeHTML(fbUserEmail || cfg.email || '')}" placeholder="Correo de Firebase" class="input-field w-full px-3 text-xs" autocomplete="username" />
              <input id="admin-pass-inp" type="password" placeholder="Contraseña" class="input-field w-full px-3 text-xs" autocomplete="current-password" />
              <button type="submit" class="w-full touch-btn rounded-xl text-xs font-semibold bg-elevated text-slate-100 border border-line active:border-cobalt/60">
                Conectar con Correo y Entrar
              </button>
            </form>

            <div class="pt-2 border-t border-line/80 space-y-2">
              <button type="button" id="btn-admin-enter-direct" class="w-full touch-btn rounded-xl text-xs font-semibold bg-emerald-fin/15 text-emerald-fin border border-emerald-fin/35 active:bg-emerald-fin/25">
                ${fbUserEmail ? 'Entrar al Panel Admin ahora' : 'Entrar al Panel Admin (modo local)'}
              </button>
              ${fbUserEmail ? `
                <button type="button" id="btn-admin-signout" class="w-full py-2 rounded-xl text-[11px] font-medium text-coral-fin">
                  Desvincular cuenta de la nube
                </button>
              ` : ''}
            </div>
          </div>
        `;

        card.querySelector('#btn-admin-back').addEventListener('click', () => {
          renderAuthGate(authState.initialized ? 'login' : 'setup');
        });

        card.querySelector('#btn-admin-google').addEventListener('click', async () => {
          const btn = card.querySelector('#btn-admin-google');
          btn.disabled = true;
          btn.classList.add('opacity-60');
          try {
            const res = await window.signInCloudWithGoogle();
            if (!res || !res.ok) {
              renderAuthGate('admin', (res && res.reason) || 'No se pudo iniciar sesión con Google.');
              return;
            }
            await window.pullStateFromFirebase();
            unlockSession('owner', true);
          } catch (err) {
            renderAuthGate('admin', typeof window.formatFirebaseError === 'function' ? window.formatFirebaseError(err) : 'Error iniciando con Google.');
          }
        });

        card.querySelector('#form-admin-email').addEventListener('submit', async e => {
          e.preventDefault();
          const email = card.querySelector('#admin-email-inp').value.trim();
          const pass = card.querySelector('#admin-pass-inp').value.trim();
          if (!email || !pass) {
            renderAuthGate('admin', 'Ingresa correo y contraseña de Firebase.');
            return;
          }
          const nextCfg = window.saveFirebaseConfig({ ...window.loadFirebaseConfig(), email });
          const res = await window.initFirebaseAndAuth(nextCfg, pass);
          if (!res || !res.ok) {
            renderAuthGate('admin', (res && res.reason) || 'Credenciales incorrectas.');
            return;
          }
          await window.pullStateFromFirebase();
          unlockSession('owner', true);
        });

        card.querySelector('#btn-admin-enter-direct').addEventListener('click', () => {
          unlockSession('owner', true);
        });

        const signOutBtn = card.querySelector('#btn-admin-signout');
        if (signOutBtn) {
          signOutBtn.addEventListener('click', async () => {
            await window.signOutCloud();
            showToast('Cuenta de nube desvinculada', 'info');
            renderAuthGate('admin');
          });
        }
      } else if (isSetup) {
        card.innerHTML = `
          <div class="hero-accent-bar"></div>
          <div class="p-5 space-y-4">
            ${buildAuthLogoEmblemHTML()}
            <div class="text-center space-y-1">
              <h2 class="font-display font-bold text-xl text-slate-100">Configura tu acceso</h2>
              <p class="text-xs text-slate-400 leading-relaxed">Crea el PIN de Dueño (Elías) y opcionalmente un PIN de Empleado.</p>
            </div>

            <div id="auth-err" class="${errorMsg ? '' : 'hidden'} p-3 rounded-xl bg-coral-fin/12 border border-coral-fin/40 text-coral-fin text-xs">${escapeHTML(errorMsg)}</div>

            <form id="form-auth-setup" novalidate class="space-y-3.5">
              <div>
                <label class="block text-xs font-medium text-slate-400 mb-1.5">Nombre del Dueño</label>
                <input id="setup-owner-name" type="text" value="${escapeHTML(ownerLabel)}" class="input-field w-full px-3 text-sm" required />
              </div>

              <div class="grid grid-cols-2 gap-2.5">
                <div>
                  <label class="block text-xs font-medium text-slate-400 mb-1.5">PIN Dueño (4-8)</label>
                  <input id="setup-owner-pin" type="password" inputmode="numeric" maxlength="8" placeholder="Ej. 1234" class="input-field w-full px-3 text-sm font-mono tabular-nums" required />
                </div>
                <div>
                  <label class="block text-xs font-medium text-slate-400 mb-1.5">PIN Empleado (opc.)</label>
                  <input id="setup-emp-pin" type="password" inputmode="numeric" maxlength="8" placeholder="Ej. 0000" class="input-field w-full px-3 text-sm font-mono tabular-nums" />
                </div>
              </div>

              <label class="flex items-start gap-2.5 p-3 rounded-xl bg-elevated border border-line cursor-pointer">
                <input id="setup-faceid-chk" type="checkbox" ${isPasskeySupported() ? 'checked' : ''} ${isPasskeySupported() ? '' : 'disabled'} class="mt-0.5 rounded border-slate-600 text-cobalt bg-base" />
                <span class="text-xs text-slate-200 leading-snug">
                  <strong>Activar Face ID / Huella</strong>
                  <span class="block text-[10px] text-slate-400 mt-0.5">${isPasskeySupported() ? 'Desbloqueo instantáneo en este dispositivo.' : 'Disponible al abrir en HTTPS.'}</span>
                </span>
              </label>

              <button type="submit" class="w-full touch-target rounded-xl text-sm font-bold bg-cobalt text-[#07111C] active:bg-cobalt-hover">
                Guardar y Entrar
              </button>
            </form>

            ${authState.initialized ? `
              <button type="button" id="btn-setup-cancel" class="w-full py-1.5 text-xs text-slate-400 underline">Volver al inicio de sesión</button>
            ` : ''}
          </div>
        `;

        bindAdminLogoLongPress(card);

        const cancelBtn = card.querySelector('#btn-setup-cancel');
        if (cancelBtn) cancelBtn.addEventListener('click', () => renderAuthGate('login'));

        card.querySelector('#form-auth-setup').addEventListener('submit', async e => {
          e.preventDefault();
          const ownerName = card.querySelector('#setup-owner-name').value.trim() || 'Elías';
          const ownerPin = card.querySelector('#setup-owner-pin').value.trim();
          const empPin = card.querySelector('#setup-emp-pin').value.trim();
          const wantBio = card.querySelector('#setup-faceid-chk').checked;

          if (ownerPin.length < 4) {
            renderAuthGate('setup', 'El PIN del dueño debe tener al menos 4 dígitos.');
            return;
          }

          authState.ownerName = ownerName;
          authState.pinHash = await hashSecret(ownerPin);
          authState.employeePinHash = empPin ? await hashSecret(empPin) : '';
          authState.initialized = true;
          saveAuthState();
          if (typeof window.pushStateToFirebase === 'function') window.pushStateToFirebase();

          if (wantBio && isPasskeySupported()) {
            try {
              await enrollFaceIDPasskey();
              showToast('Face ID / Llave biométrica activada');
            } catch (err) {
              authState.requireBiometricOnOpen = false;
              saveAuthState();
              showToast(`PIN guardado · ${formatWebAuthnError(err, false)}`, 'info');
            }
          }
          unlockSession('owner', false);
        });
      } else {
        const initRole = preferredRole === 'employee' ? 'employee' : 'owner';
        const hasEmpPin = Boolean(authState.employeePinHash);

        card.innerHTML = `
          <div class="hero-accent-bar"></div>
          <div class="p-5 space-y-4">
            ${buildAuthLogoEmblemHTML()}

            <div class="text-center space-y-0.5">
              <h2 class="font-display font-bold text-xl text-slate-100">Iniciar Sesión</h2>
              <p class="text-xs text-slate-400">Elige tu perfil para entrar</p>
            </div>

            <div id="auth-err" class="${errorMsg ? '' : 'hidden'} p-3 rounded-xl bg-coral-fin/12 border border-coral-fin/40 text-coral-fin text-xs">${escapeHTML(errorMsg)}</div>

            <!-- Selector intuitivo de perfil -->
            <div class="grid grid-cols-2 gap-2.5">
              <button type="button" id="role-tab-owner" class="auth-profile-card ${initRole === 'owner' ? 'is-active-owner' : ''}">
                <div class="flex items-center gap-2">
                  <span class="w-7 h-7 rounded-lg bg-cobalt/15 text-cobalt flex items-center justify-center shrink-0">
                    <i data-lucide="shield-check" class="w-4 h-4"></i>
                  </span>
                  <span class="font-display font-semibold text-sm text-slate-100 truncate">${escapeHTML(ownerLabel)}</span>
                </div>
                <div class="text-[10px] text-slate-400 mt-1.5">Dueño · Acceso total</div>
              </button>

              <button type="button" id="role-tab-employee" class="auth-profile-card ${initRole === 'employee' ? 'is-active-employee' : ''}">
                <div class="flex items-center gap-2">
                  <span class="w-7 h-7 rounded-lg bg-amber-fin/15 text-amber-fin flex items-center justify-center shrink-0">
                    <i data-lucide="user-round" class="w-4 h-4"></i>
                  </span>
                  <span class="font-display font-semibold text-sm text-slate-100 truncate">Empleado</span>
                </div>
                <div class="text-[10px] text-slate-400 mt-1.5">Ventas, clientes y lotes</div>
              </button>
            </div>

            <!-- Panel Face ID (solo Dueño si tiene passkey) -->
            <div id="auth-faceid-wrap" class="${initRole === 'owner' && hasPasskey ? '' : 'hidden'}">
              <button type="button" id="btn-auth-faceid" class="w-full touch-target flex items-center justify-center gap-2 rounded-xl text-sm font-bold bg-cobalt text-[#07111C] active:bg-cobalt-hover">
                <i data-lucide="scan-face" class="w-5 h-5"></i>
                <span>Desbloquear con Face ID</span>
              </button>
            </div>

            <!-- Formulario de PIN -->
            <form id="form-auth-login" novalidate class="space-y-3">
              <div id="auth-emp-empty-note" class="${initRole === 'employee' && !hasEmpPin ? '' : 'hidden'} p-3 rounded-xl bg-amber-fin/10 border border-amber-fin/35 text-amber-fin text-xs leading-relaxed">
                Aún no se ha configurado un PIN de Empleado. El dueño puede activarlo en <strong>Ajustes → Seguridad</strong>.
              </div>
              <div id="auth-pin-fields" class="${initRole === 'employee' && !hasEmpPin ? 'hidden' : ''} space-y-3">
                <input id="login-pin-inp" type="password" inputmode="numeric" maxlength="8" placeholder="${initRole === 'employee' ? 'PIN de Empleado' : `PIN de ${escapeHTML(ownerLabel)}`}" class="input-field w-full px-3.5 text-center text-base tracking-[0.35em] font-mono tabular-nums" autocomplete="off" />
                <button type="submit" id="btn-auth-pin-submit" class="w-full touch-target rounded-xl text-sm font-bold transition-colors ${initRole === 'owner' && hasPasskey ? 'bg-elevated text-slate-100 border border-line active:border-cobalt/60' : 'bg-cobalt text-[#07111C] active:bg-cobalt-hover'}">
                  ${initRole === 'employee' ? 'Entrar como Empleado' : `Entrar como ${escapeHTML(ownerLabel)}`}
                </button>
              </div>
            </form>

            <div class="pt-2 border-t border-line/70 flex items-center justify-center">
              <button type="button" id="btn-auth-reset-setup" class="text-[11px] text-slate-400 hover:text-slate-200 underline">
                ¿Primera vez o cambiar PIN?
              </button>
            </div>
          </div>
        `;

        bindAdminLogoLongPress(card);

        let selectedRole = initRole;
        const ownerTab = card.querySelector('#role-tab-owner');
        const empTab = card.querySelector('#role-tab-employee');
        const faceIdWrap = card.querySelector('#auth-faceid-wrap');
        const empEmptyNote = card.querySelector('#auth-emp-empty-note');
        const pinFields = card.querySelector('#auth-pin-fields');
        const pinInp = card.querySelector('#login-pin-inp');
        const pinSubmitBtn = card.querySelector('#btn-auth-pin-submit');

        const syncRoleUI = () => {
          ownerTab.classList.toggle('is-active-owner', selectedRole === 'owner');
          empTab.classList.toggle('is-active-employee', selectedRole === 'employee');
          faceIdWrap.classList.toggle('hidden', !(selectedRole === 'owner' && hasPasskey));
          const empBlocked = selectedRole === 'employee' && !hasEmpPin;
          empEmptyNote.classList.toggle('hidden', !empBlocked);
          pinFields.classList.toggle('hidden', empBlocked);
          if (pinInp) {
            pinInp.placeholder = selectedRole === 'employee' ? 'PIN de Empleado' : `PIN de ${ownerLabel}`;
            pinInp.value = '';
          }
          if (pinSubmitBtn) {
            pinSubmitBtn.textContent = selectedRole === 'employee' ? 'Entrar como Empleado' : `Entrar como ${ownerLabel}`;
            pinSubmitBtn.className = `w-full touch-target rounded-xl text-sm font-bold transition-colors ${
              selectedRole === 'owner' && hasPasskey
                ? 'bg-elevated text-slate-100 border border-line active:border-cobalt/60'
                : (selectedRole === 'employee' ? 'bg-amber-fin text-[#07111C]' : 'bg-cobalt text-[#07111C] active:bg-cobalt-hover')
            }`;
          }
        };

        ownerTab.addEventListener('click', () => { selectedRole = 'owner'; syncRoleUI(); });
        empTab.addEventListener('click', () => { selectedRole = 'employee'; syncRoleUI(); });

        const bioBtn = card.querySelector('#btn-auth-faceid');
        if (bioBtn) {
          bioBtn.addEventListener('click', async () => {
            if (biometricPromptInFlight) return;
            biometricPromptInFlight = true;
            try {
              await verifyFaceIDPasskey();
              unlockSession('owner', false);
            } catch (err) {
              const msg = formatWebAuthnError(err, false);
              showToast(msg, 'error');
              renderAuthGate('login', msg, 'owner');
            } finally {
              biometricPromptInFlight = false;
            }
          });
        }

        card.querySelector('#form-auth-login').addEventListener('submit', async e => {
          e.preventDefault();
          const pin = pinInp ? pinInp.value.trim() : '';
          if (!pin) {
            renderAuthGate('login', 'Ingresa tu PIN para continuar.', selectedRole);
            return;
          }
          const h = await hashSecret(pin);
          if (selectedRole === 'owner') {
            if (authState.pinHash && h === authState.pinHash) unlockSession('owner', false);
            else renderAuthGate('login', 'PIN de dueño incorrecto.', 'owner');
          } else {
            if (authState.employeePinHash && h === authState.employeePinHash) unlockSession('employee', false);
            else renderAuthGate('login', 'PIN de empleado incorrecto.', 'employee');
          }
        });

        card.querySelector('#btn-auth-reset-setup').addEventListener('click', () => renderAuthGate('setup'));
      }

      root.classList.add('is-visible');
      root.setAttribute('aria-hidden', 'false');
      lucide.createIcons({ nodes: [card] });
    }

    function openSecuritySettingsModal() {
      const hasPasskey = Boolean(authState.passkey && authState.passkey.credentialId);
      const curTimeout = getLockTimeoutMinutes();
      openModal(`
        <div class="px-4 py-3 border-b border-line flex items-center justify-between shrink-0">
          <h3 class="font-display font-semibold text-base text-slate-100">Seguridad, Face ID y Empleado</h3>
          <button type="button" data-close-modal="true" class="p-2 text-slate-400" aria-label="Cerrar"><i data-lucide="x" class="w-5 h-5"></i></button>
        </div>
        <div class="p-4 space-y-3 overflow-y-auto">
          <div class="p-3.5 rounded-xl bg-elevated border border-line space-y-2">
            <div class="flex items-center justify-between">
              <span class="text-xs font-semibold text-slate-100">Memoria de sesión (Auto-bloqueo)</span>
              <span class="text-[10px] font-mono text-cobalt">${curTimeout === 0 ? 'Siempre' : (curTimeout >= 60 ? `${curTimeout / 60}h` : `${curTimeout} min`)}</span>
            </div>
            <p class="text-[11px] text-slate-400">No volverá a pedir Face ID o PIN mientras vuelvas dentro de este tiempo.</p>
            <select id="sec-lock-timeout" data-hl-title="Pedir Face ID / PIN tras inactividad" class="input-field w-full text-xs">
              <option value="1" ${curTimeout === 1 ? 'selected' : ''}>Después de 1 minuto (Recomendado)</option>
              <option value="3" ${curTimeout === 3 ? 'selected' : ''}>Después de 3 minutos</option>
              <option value="5" ${curTimeout === 5 ? 'selected' : ''}>Después de 5 minutos</option>
              <option value="15" ${curTimeout === 15 ? 'selected' : ''}>Después de 15 minutos</option>
              <option value="30" ${curTimeout === 30 ? 'selected' : ''}>Después de 30 minutos</option>
              <option value="0" ${curTimeout === 0 ? 'selected' : ''}>Siempre al salir de la app</option>
            </select>
          </div>

          <div class="p-3.5 rounded-xl bg-elevated border border-line space-y-2">
            <div class="flex items-center justify-between">
              <span class="text-xs font-semibold text-slate-100">Face ID / Llave biométrica</span>
              <span class="text-[10px] font-mono ${hasPasskey ? 'text-emerald-fin' : 'text-slate-400'}">${hasPasskey ? 'Activa' : 'No registrada'}</span>
            </div>
            <p class="text-[11px] text-slate-400">Usa WebAuthn (Passkey) en HTTPS para desbloquear el acceso de dueño sin escribir PIN.</p>
            <button type="button" id="btn-sec-enroll-bio" class="w-full touch-btn rounded-xl text-xs font-bold bg-cobalt text-[#07111C]">
              ${hasPasskey ? 'Actualizar Face ID en este teléfono' : 'Activar Face ID / Llave biométrica'}
            </button>
          </div>

          <form id="form-sec-pins" class="p-3.5 rounded-xl bg-elevated border border-line space-y-2.5">
            <div class="text-xs font-semibold text-slate-100">PINs de acceso</div>
            <input id="sec-owner-pin" type="password" inputmode="numeric" maxlength="8" placeholder="Nuevo PIN Dueño (dejar vacío para mantener)" class="input-field w-full px-3 text-xs font-mono" />
            <input id="sec-emp-pin" type="password" inputmode="numeric" maxlength="8" placeholder="PIN Empleado (vacío para desactivar)" class="input-field w-full px-3 text-xs font-mono" />
            <button type="submit" class="w-full touch-btn rounded-xl text-xs font-semibold bg-surface text-slate-100 border border-line">Guardar PINs</button>
          </form>

          <button type="button" id="btn-sec-lock-now" class="w-full touch-target rounded-xl text-sm font-semibold bg-coral-fin/12 text-coral-fin border border-coral-fin/30">
            Cerrar sesión / Cambiar perfil
          </button>
        </div>
      `);

      const timeoutSel = document.getElementById('sec-lock-timeout');
      if (timeoutSel) {
        timeoutSel.addEventListener('change', e => {
          authState.lockTimeoutMinutes = Math.max(0, parseInt(e.target.value, 10) || 0);
          saveAuthState();
          touchSessionActivity(true);
          if (typeof window.pushStateToFirebase === 'function') window.pushStateToFirebase();
          showToast('Tiempo de auto-bloqueo actualizado');
          openSecuritySettingsModal();
        });
      }

      document.getElementById('btn-sec-enroll-bio').addEventListener('click', async () => {
        try {
          await enrollFaceIDPasskey();
          showToast('Face ID registrado en este dispositivo');
          openSecuritySettingsModal();
        } catch (err) {
          showToast(err && err.message ? err.message : 'No se pudo registrar Face ID', 'error');
        }
      });

      document.getElementById('form-sec-pins').addEventListener('submit', async e => {
        e.preventDefault();
        const op = document.getElementById('sec-owner-pin').value.trim();
        const ep = document.getElementById('sec-emp-pin').value.trim();
        if (op) {
          if (op.length < 4) { showToast('PIN dueño mínimo 4 dígitos', 'error'); return; }
          authState.pinHash = await hashSecret(op);
        }
        authState.employeePinHash = ep ? await hashSecret(ep) : '';
        saveAuthState();
        if (typeof window.pushStateToFirebase === 'function') window.pushStateToFirebase();
        showToast('PINs actualizados');
        closeModal();
      });

      document.getElementById('btn-sec-lock-now').addEventListener('click', () => lockAppSession());
    }

    /* ==========================================================================
       7.9 FIREBASE SETTINGS UI (DELEGA 100% EN js/auth-firebase.js)
       ========================================================================== */
    function openCloudOnboardingModal() {
      if (typeof window.hasValidFirebaseConfig !== 'function' || !window.hasValidFirebaseConfig() || window.fbUser) return;
      openModal(`
        <div class="px-4 py-3 border-b border-line flex items-center justify-between shrink-0">
          <div class="flex items-center gap-2">
            <i data-lucide="cloud" class="w-4 h-4 text-cobalt"></i>
            <h3 class="font-display font-semibold text-base text-slate-100">Vincular Nube (EliOS)</h3>
          </div>
          <button type="button" data-close-modal="true" class="p-2 text-slate-400" aria-label="Cerrar"><i data-lucide="x" class="w-5 h-5"></i></button>
        </div>
        <div class="p-4 space-y-3.5 text-xs">
          <p class="text-slate-300 leading-relaxed">
            Inicia sesión una sola vez en este dispositivo para sincronizar el mismo <strong>uid</strong> entre tu PC y tu teléfono. Tu Face ID / PIN seguirá protegiendo el uso diario.
          </p>
          <button type="button" id="btn-onb-google" class="w-full touch-target flex items-center justify-center gap-2 rounded-xl text-sm font-bold bg-cobalt text-[#07111C] active:bg-cobalt-hover">
            <i data-lucide="shield-check" class="w-4 h-4"></i>
            <span>Continuar con Google</span>
          </button>
          <form id="form-onb-email" class="space-y-2.5 pt-2 border-t border-line">
            <input id="onb-email" type="email" placeholder="Correo electrónico" class="input-field w-full px-3 text-xs" required />
            <input id="onb-pass" type="password" placeholder="Contraseña" autocomplete="current-password" class="input-field w-full px-3 text-xs" required />
            <button type="submit" class="w-full touch-btn rounded-xl text-xs font-semibold bg-elevated text-slate-100 border border-line active:border-cobalt/60">
              Entrar con Correo y Contraseña
            </button>
          </form>
          <button type="button" data-close-modal="true" class="w-full touch-btn rounded-xl text-xs font-medium text-slate-400">
            Seguir solo local por ahora
          </button>
        </div>
      `);

      document.getElementById('btn-onb-google').addEventListener('click', async () => {
        const res = await window.signInCloudWithGoogle();
        if (!res || !res.ok) { showToast((res && res.reason) || 'Error con Google', 'error'); return; }
        await window.pullStateFromFirebase();
        closeModal();
        showToast('Nube vinculada con Google');
        renderApp({ noReveal: true });
      });

      document.getElementById('form-onb-email').addEventListener('submit', async e => {
        e.preventDefault();
        const email = document.getElementById('onb-email').value.trim();
        const pass = document.getElementById('onb-pass').value.trim();
        const nextCfg = window.saveFirebaseConfig({ ...window.loadFirebaseConfig(), email });
        const res = await window.initFirebaseAndAuth(nextCfg, pass);
        if (!res || !res.ok) { showToast((res && res.reason) || 'Error de acceso', 'error'); return; }
        await window.pullStateFromFirebase();
        closeModal();
        showToast('Nube vinculada con correo');
        renderApp({ noReveal: true });
      });
    }

    function openFirebaseSettingsModal(onDoneCallback = null) {
      const cfg = window.loadFirebaseConfig();
      const curUser = window.fbUser;
      const curErr = window.fbLastError || '';
      const curPushStatus = window.fbPushStatus || 'idle';
      const curPushErr = window.fbPushError || '';
      const userLabel = curUser
        ? `Conectado como ${curUser.email || curUser.uid}`
        : 'Sin sesión activa en la nube';

      openModal(`
        <div class="px-4 py-3 border-b border-line flex items-center justify-between shrink-0">
          <div class="flex items-center gap-2">
            <i data-lucide="cloud" class="w-4 h-4 text-cobalt"></i>
            <h3 class="font-display font-semibold text-base text-slate-100">Firebase (Plan Spark)</h3>
          </div>
          <button type="button" id="btn-fb-close" class="p-2 text-slate-400" aria-label="Cerrar"><i data-lucide="x" class="w-5 h-5"></i></button>
        </div>
        <form id="form-fb-settings" novalidate class="flex-1 flex flex-col min-h-0">
          <div class="p-4 space-y-3 overflow-y-auto flex-1 text-xs">
            <div class="p-3 rounded-xl bg-elevated/70 border border-line text-[11px] text-slate-300 leading-relaxed">
              Sincroniza tus datos, PINs y configuración de IA en <strong>Firestore (Plan Spark gratuito)</strong> en tiempo real entre PC y teléfono.
            </div>

            <div class="p-3 rounded-xl border text-[11px] space-y-1 ${curErr ? 'bg-coral-fin/12 border-coral-fin/40 text-coral-fin' : (curUser ? 'bg-emerald-fin/10 border-emerald-fin/35 text-emerald-fin' : 'bg-elevated border-line text-slate-300')}">
              <div class="font-semibold">${escapeHTML(userLabel)}</div>
              ${curErr ? `<div class="leading-snug">${escapeHTML(curErr)}</div>` : ''}
              ${curPushErr ? `<div class="text-amber-fin leading-snug pt-1 border-t border-line/40">Push: ${escapeHTML(curPushErr)}</div>` : ''}
            </div>

            <label class="flex items-center gap-2.5 p-3 rounded-xl bg-elevated border border-line cursor-pointer">
              <input id="fb-enabled" type="checkbox" ${cfg.enabled ? 'checked' : ''} class="rounded border-slate-600 text-cobalt bg-base" />
              <span class="font-semibold text-slate-100">Activar sincronización con Firebase</span>
            </label>

            <input id="fb-api-key" type="text" value="${escapeHTML(cfg.apiKey)}" placeholder="apiKey" class="input-field w-full px-3 font-mono" />
            <div class="grid grid-cols-2 gap-2">
              <input id="fb-project-id" type="text" value="${escapeHTML(cfg.projectId)}" placeholder="projectId" class="input-field w-full px-3 font-mono" />
              <input id="fb-app-id" type="text" value="${escapeHTML(cfg.appId)}" placeholder="appId" class="input-field w-full px-3 font-mono" />
            </div>
            <div class="grid grid-cols-2 gap-2">
              <input id="fb-auth-domain" type="text" value="${escapeHTML(cfg.authDomain)}" placeholder="authDomain (opc.)" class="input-field w-full px-3 font-mono" />
              <input id="fb-bucket" type="text" value="${escapeHTML(cfg.storageBucket)}" placeholder="storageBucket (opc.)" class="input-field w-full px-3 font-mono" />
            </div>
            <div class="grid grid-cols-2 gap-2">
              <input id="fb-email" type="email" value="${escapeHTML(cfg.email)}" placeholder="Correo Auth (opc.)" class="input-field w-full px-3" />
              <input id="fb-pass" type="password" value="" placeholder="Contraseña (no se guarda)" autocomplete="current-password" class="input-field w-full px-3" />
            </div>
            <input id="fb-vapid-key" type="text" value="${escapeHTML(cfg.vapidKey || '')}" placeholder="VAPID Key para Push (opc.)" class="input-field w-full px-3 font-mono" />

            <button type="button" id="btn-fb-google" class="w-full touch-btn rounded-xl font-bold bg-cobalt text-[#07111C] active:bg-cobalt-hover">Continuar con Google</button>
            <div class="grid grid-cols-2 gap-2">
              <button type="button" id="btn-fb-sync-now" class="touch-btn rounded-xl font-semibold bg-surface text-cobalt border border-cobalt/40">Sincronizar Ahora</button>
              <button type="button" id="btn-fb-copy-rules" class="touch-btn rounded-xl font-semibold bg-elevated text-slate-200 border border-line">Copiar Reglas</button>
            </div>
            <button type="button" id="btn-fb-enable-push" class="w-full touch-btn rounded-xl font-semibold bg-elevated text-slate-200 border border-line active:border-cobalt/50">
              ${curPushStatus === 'active' ? 'Notificaciones Push activas (Reverificar)' : 'Activar notificaciones Push en este teléfono'}
            </button>
            ${curUser ? `
              <button type="button" id="btn-fb-signout" class="w-full touch-btn rounded-xl font-semibold bg-coral-fin/10 text-coral-fin border border-coral-fin/30">
                Cerrar sesión de Firebase
              </button>
            ` : ''}
          </div>
          <div class="px-4 py-3.5 border-t border-line bg-base/70 grid grid-cols-2 gap-2.5 shrink-0">
            <button type="button" id="btn-fb-cancel" class="touch-target rounded-xl text-sm bg-elevated text-slate-300 border border-line">Cancelar</button>
            <button type="submit" class="touch-target rounded-xl text-sm font-bold bg-cobalt text-[#07111C]">Guardar</button>
          </div>
        </form>
      `);

      const readForm = () => ({
        enabled: document.getElementById('fb-enabled').checked,
        apiKey: document.getElementById('fb-api-key').value.trim(),
        projectId: document.getElementById('fb-project-id').value.trim(),
        appId: document.getElementById('fb-app-id').value.trim(),
        authDomain: document.getElementById('fb-auth-domain').value.trim(),
        databaseURL: cfg.databaseURL || 'https://elios-21d44-default-rtdb.firebaseio.com',
        storageBucket: document.getElementById('fb-bucket').value.trim(),
        messagingSenderId: cfg.messagingSenderId || '958345359849',
        measurementId: cfg.measurementId || 'G-FR78Z138TD',
        email: document.getElementById('fb-email').value.trim(),
        uid: cfg.uid || '',
        vapidKey: document.getElementById('fb-vapid-key').value.trim(),
      });

      const closeFb = () => {
        if (typeof onDoneCallback === 'function') onDoneCallback();
        else closeModal();
      };
      document.getElementById('btn-fb-close').addEventListener('click', closeFb);
      document.getElementById('btn-fb-cancel').addEventListener('click', closeFb);

      document.getElementById('btn-fb-copy-rules').addEventListener('click', async () => {
        const bundle = `// FIRESTORE RULES (Plan Spark)\n${window.getFirestoreRulesSnippet()}`;
        const ok = await copyTextToClipboard(bundle);
        showToast(ok ? 'Reglas de Firestore copiadas' : 'No se pudo copiar', ok ? 'success' : 'error');
      });

      const getRuntimePass = () => {
        const el = document.getElementById('fb-pass');
        return el ? el.value.trim() : '';
      };

      document.getElementById('btn-fb-enable-push').addEventListener('click', async () => {
        const nextCfg = window.saveFirebaseConfig(readForm());
        const res = await window.initFirebaseAndAuth(nextCfg, getRuntimePass());
        if (!res.ok) { showToast(res.reason, 'error'); openFirebaseSettingsModal(onDoneCallback); return; }
        await window.registerIOSPushToken(nextCfg.vapidKey, true);
        openFirebaseSettingsModal(onDoneCallback);
      });

      document.getElementById('btn-fb-google').addEventListener('click', async () => {
        window.saveFirebaseConfig(readForm());
        const res = await window.signInCloudWithGoogle();
        if (!res || !res.ok) { showToast((res && res.reason) || 'Error con Google', 'error'); return; }
        await window.pullStateFromFirebase();
        await window.pushStateToFirebase();
        showToast('Conectado con Google');
        openFirebaseSettingsModal(onDoneCallback);
      });

      const signoutBtn = document.getElementById('btn-fb-signout');
      if (signoutBtn) {
        signoutBtn.addEventListener('click', async () => {
          await window.signOutCloud();
          showToast('Sesión de Firebase cerrada', 'info');
          openFirebaseSettingsModal(onDoneCallback);
        });
      }

      document.getElementById('btn-fb-sync-now').addEventListener('click', async () => {
        const nextCfg = window.saveFirebaseConfig(readForm());
        const res = await window.initFirebaseAndAuth(nextCfg, getRuntimePass());
        if (!res.ok) { showToast(res.reason, 'error'); openFirebaseSettingsModal(onDoneCallback); return; }
        const pullRes = await window.pullStateFromFirebase();
        if (!pullRes.ok) { showToast(pullRes.reason, 'error'); openFirebaseSettingsModal(onDoneCallback); return; }
        const pushRes = await window.pushStateToFirebase();
        if (!pushRes.ok) { showToast(pushRes.reason, 'error'); openFirebaseSettingsModal(onDoneCallback); return; }
        showToast('Firebase conectado y sincronizado');
        openFirebaseSettingsModal(onDoneCallback);
      });

      document.getElementById('form-fb-settings').addEventListener('submit', async e => {
        e.preventDefault();
        const nextCfg = window.saveFirebaseConfig(readForm());
        if (nextCfg.enabled) {
          const res = await window.initFirebaseAndAuth(nextCfg, getRuntimePass());
          if (!res.ok && !res.needsAuth) { showToast(res.reason, 'error'); openFirebaseSettingsModal(onDoneCallback); return; }
          if (res.ok) {
            const pushRes = await window.pushStateToFirebase();
            if (!pushRes.ok) { showToast(pushRes.reason, 'error'); openFirebaseSettingsModal(onDoneCallback); return; }
          }
        }
        showToast('Configuración de Firebase guardada');
        closeFb();
      });
    }

    function init() {
      setupPWA();
      loadState();
      restoreNavState();

      // Detect if Android/Chrome reloaded the tab while native camera was open
      try {
        const rawCam = sessionStorage.getItem(CAM_PENDING_KEY);
        if (rawCam) {
          const info = JSON.parse(rawCam);
          sessionStorage.removeItem(CAM_PENDING_KEY);
          if (info && Date.now() - (info.ts || 0) < 5 * 60 * 1000) {
            uiState.currentView = 'inventario';
            uiState.invTab = 'archivo';
            invoiceCameraReturnWarning = 'La página se recargó al volver de la cámara. Si la foto se guardó en tu teléfono, tócala con "Elegir de Galería" o usa "Tomar Foto" (cámara en vivo en HTTPS).';
          }
        }
      } catch (e) {}

      // Navegación inferior con desplazamiento horizontal direccional
      document.querySelectorAll('#mobile-nav [data-nav]').forEach(btn => {
        btn.addEventListener('click', () => navigateToView(btn.dataset.nav));
      });

      // Badge de perfil en header permite cambiar de perfil / bloquear rápidamente
      const roleBadge = document.getElementById('header-role-badge');
      if (roleBadge) {
        const handleSwitch = () => {
          openConfirmModal('Cambiar perfil', '¿Deseas bloquear la sesión actual para volver a la pantalla de acceso?', () => lockAppSession('login'));
        };
        roleBadge.addEventListener('click', handleSwitch);
        roleBadge.addEventListener('keydown', e => {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); handleSwitch(); }
        });
      }

      document.getElementById('btn-open-data').addEventListener('click', openDataModal);
      document.getElementById('btn-quick-search').addEventListener('click', openQuickSearch);
      document.getElementById('btn-close-search').addEventListener('click', closeQuickSearch);

      let _qsTimer = null;
      document.getElementById('search-input').addEventListener('input', e => {
        const q = e.target.value;
        if (_qsTimer) clearTimeout(_qsTimer);
        _qsTimer = setTimeout(() => renderSearchResults(q), 90);
      });
      document.getElementById('search-root').addEventListener('click', e => { if (e.target.id === 'search-root') closeQuickSearch(); });
      document.getElementById('modal-root').addEventListener('click', e => { if (e.target.id === 'modal-root' || e.target.closest('[data-close-modal]')) closeModal(); });

      // JSON File Import Handler
      document.getElementById('json-import-input').addEventListener('change', e => {
        const file = e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = ev => {
          try {
            const parsed = JSON.parse(ev.target.result);
            if (!parsed || !Array.isArray(parsed.products) || !Array.isArray(parsed.clients) || !Array.isArray(parsed.sales)) {
              showToast('Archivo JSON inválido', 'error');
              return;
            }
            openConfirmModal('Restaurar respaldo JSON', 'Se sobrescribirán los datos actuales con el respaldo seleccionado. ¿Continuar?', () => {
              migrateLegacyExpenses(parsed);
              ensureSettings(parsed);
              state = parsed; saveState(); showToast('Respaldo restaurado'); renderApp({ noReveal: true });
            });
          } catch (err) {
            showToast('Error al leer el archivo JSON', 'error');
          }
        };
        reader.readAsText(file);
        e.target.value = '';
      });

      // Live Camera controls (getUserMedia)
      const btnLiveClose = document.getElementById('btn-live-cam-close');
      if (btnLiveClose) btnLiveClose.addEventListener('click', stopLiveCamera);
      const btnLiveSnap = document.getElementById('btn-live-cam-snap');
      if (btnLiveSnap) btnLiveSnap.addEventListener('click', captureFromLiveCamera);
      const lblLiveGal = document.getElementById('lbl-live-cam-gal');
      if (lblLiveGal) lblLiveGal.addEventListener('click', () => {
        const cb = liveCameraCallback || null;
        stopLiveCamera();
        prepareInvoicePickContext(cb, pendingInvoiceMeta);
      });
      const lblLiveNative = document.getElementById('lbl-live-cam-native');
      if (lblLiveNative) lblLiveNative.addEventListener('click', () => {
        const cb = liveCameraCallback || null;
        stopLiveCamera();
        prepareInvoicePickContext(cb, pendingInvoiceMeta);
      });

      // Invoice Archive file input handlers (Camera & Gallery)
      const handleInvoiceFileSelected = async e => {
        const inputEl = e.target;
        const file = inputEl.files && inputEl.files[0];
        invoiceChangeFired = true;
        clearCameraIntentFlag();
        invoiceCameraReturnWarning = null;
        if (!file) {
          inputEl.value = '';
          return;
        }
        const cb = pendingInvoicePickHandler;
        pendingInvoicePickHandler = null;
        pendingInvoiceMeta = null;
        setInvoiceProcessing(true, 'Procesando foto...', 'Comprimiendo imagen para guardarla en el teléfono');
        try {
          const compressed = await compressInvoiceImage(file);
          stopLiveCamera();
          await processCapturedInvoice(compressed, cb);
        } catch (err) {
          console.error('Error comprimiendo imagen:', err);
          const msg = err && err.message ? err.message : 'No se pudo procesar la imagen';
          invoiceCameraReturnWarning = msg;
          uiState.currentView = 'inventario';
          uiState.invTab = 'archivo';
          renderApp({ noReveal: true });
          showToast(msg, 'error');
        } finally {
          setInvoiceProcessing(false);
          inputEl.value = '';
        }
      };
      document.getElementById('invoice-camera-input').addEventListener('change', handleInvoiceFileSelected);
      document.getElementById('invoice-gallery-input').addEventListener('change', handleInvoiceFileSelected);

      // Detect if user returned from native camera/picker without browser delivering the file
      const checkMissedCameraReturn = () => {
        if (document.visibilityState === 'hidden') return;
        let raw = null;
        try { raw = sessionStorage.getItem(CAM_PENDING_KEY); } catch (e) {}
        if (!raw || invoiceChangeFired || invoiceProcessingActive) return;
        if (camReturnTimer) clearTimeout(camReturnTimer);
        camReturnTimer = setTimeout(() => {
          let stillPending = null;
          try { stillPending = sessionStorage.getItem(CAM_PENDING_KEY); } catch (e) {}
          if (stillPending && !invoiceChangeFired && !invoiceProcessingActive) {
            clearCameraIntentFlag();
            invoiceCameraReturnWarning = 'No se recibió la foto desde la cámara. Si usas un visor integrado o tu navegador descartó la captura, elige la foto con "Elegir de Galería" o abre EliOS desde Chrome/Safari.';
            if (uiState.currentView === 'inventario' && uiState.invTab === 'archivo') {
              renderApp({ noReveal: true });
            }
            showToast('No se recibió la foto. Usa "Elegir de Galería".', 'info');
          }
        }, 1600);
      };

      const isTransientFlowActive = () => {
        let camPending = false;
        try { camPending = Boolean(sessionStorage.getItem(CAM_PENDING_KEY)); } catch (e) {}
        return Boolean(camPending || invoiceProcessingActive || liveCameraStream || window.__eliosAuthPopupActive);
      };

      // Mantener actualizada la última actividad para la memoria de sesión
      document.addEventListener('pointerdown', () => touchSessionActivity(false), { passive: true });
      document.addEventListener('keydown', () => touchSessionActivity(false), { passive: true });

      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') {
          if (isTransientFlowActive()) return;
          if (getLockTimeoutMinutes() === 0) {
            lockAppSession();
          } else {
            touchSessionActivity(true);
          }
        } else if (document.visibilityState === 'visible') {
          checkMissedCameraReturn();
          if (isTransientFlowActive()) return;
          if (sessionAuth.authenticated && isSessionExpired()) {
            lockAppSession('login');
            if (authState.initialized) attemptAutoFaceID();
          } else if (sessionAuth.authenticated) {
            touchSessionActivity(true);
          } else if (!window.__eliosAuthPopupActive) {
            const root = document.getElementById('auth-gate-root');
            const isAlreadyVisible = root && root.classList.contains('is-visible');
            if (!isAlreadyVisible) {
              renderAuthGate(authState.initialized ? 'login' : 'setup');
            }
          }
        }
      });

      window.addEventListener('focus', checkMissedCameraReturn);

      window.addEventListener('pageshow', ev => {
        checkMissedCameraReturn();
        if (ev.persisted && !isTransientFlowActive()) {
          if (sessionAuth.authenticated && isSessionExpired()) {
            lockAppSession('login');
            if (authState.initialized) attemptAutoFaceID();
          }
        }
      });

      window.addEventListener('beforeunload', () => {
        stopLiveCamera();
        revokeAllInvoiceObjectUrls();
      });

      lucide.createIcons();
      loadAuthState();
      applyRoleBodyClass();
      clearProtectedView();
      loadInvoicesFromIDB(false);
      restoreAIConfigFromIDB();

      if (typeof window.hasValidFirebaseConfig === 'function' && window.hasValidFirebaseConfig()) {
        window.initFirebaseAndAuth().then(r => {
          if (r && r.ok) {
            window.pullStateFromFirebase();
          } else if (r && !r.needsAuth && r.reason) {
            showToast(`Firebase: ${r.reason}`, 'error');
          }
        });
      }

      // Exigir SIEMPRE configuración inicial o inicio de sesión antes de dibujar datos
      if (!authState.initialized) {
        renderAuthGate('setup');
      } else if (!sessionAuth.authenticated) {
        renderAuthGate('login');
        attemptAutoFaceID();
      } else {
        renderApp();
      }
    }

    window.addEventListener('DOMContentLoaded', init);

/* ELIOS_PATCH_OCR_CHARGES_V1 */
window.eliosNormalizeOcrCharges = function(payload) {
  const data = Object.assign({}, payload || {});
  const charges = Object.assign({ tax: 0, shipping: 0, fees: 0, discount: 0 }, data.charges || {});
  const items = Array.isArray(data.items) ? data.items.map(it => Object.assign({}, it)) : [];
  const chargeWords = /\b(tax|iva|shipping|envio|envío|delivery|freight|courier|fee|fees|handling|service|tip|propina)\b/i;

  const filteredItems = [];
  for (const it of items) {
    const label = String(it.name || it.title || it.description || '').trim();
    const qty = Number(it.qty ?? it.quantity ?? 1) || 1;
    const unit = Number(it.price ?? it.unitPrice ?? 0) || 0;
    const lineTotal = Number(it.total ?? (qty * unit)) || 0;
    if (chargeWords.test(label) && filteredItems.length > 0) {
      if (/tax|iva/i.test(label)) charges.tax += lineTotal;
      else if (/shipping|envio|envío|delivery|freight|courier/i.test(label)) charges.shipping += lineTotal;
      else charges.fees += lineTotal;
    } else {
      filteredItems.push(it);
    }
  }

  const kind = String(data.category || data.type || '').toLowerCase();
  const rawVendor = String(data.vendor || data.supplier || '').trim();
  const isGenericDelivery = /^(log[ií]stica\s+local\s+vz|delivery\s+local|sin\s+especificar|n\/a)$/i.test(rawVendor);
  if ((kind.includes('operativo') || kind.includes('courier') || kind.includes('delivery')) && isGenericDelivery) {
    data.vendor = '';
  }

  data.items = filteredItems;
  data.charges = charges;
  data.vendorLabel = kind.includes('courier') ? 'Empresa de envío / Courier'
    : kind.includes('operativo') ? 'Servicio / Comercio'
    : 'Distribuidor / Proveedor';
  return data;
};

/* ELIOS_PATCH_PIN_SYNC_V1 */
document.addEventListener('submit', function(ev) {
  if (ev.target && ev.target.id === 'form-sec-pins') {
    setTimeout(function() {
      if (typeof window.pushStateToFirebase === 'function') {
        Promise.resolve(window.pushStateToFirebase()).catch(function(err) {
          console.warn('EliOS PIN sync pendiente:', err);
        });
      }
    }, 120);
  }
}, true);
