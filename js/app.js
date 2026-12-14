    // ---- Firebase ----
    const ADMIN_EMAIL = 'howard.parra95@gmail.com';
    firebase.initializeApp({
      apiKey: "AIzaSyCDQMZpkcXsRulW4yrL-m2A_mCAWrWtRag",
      authDomain: "webreview-b851b.firebaseapp.com",
      projectId: "webreview-b851b",
      storageBucket: "webreview-b851b.firebasestorage.app",
      messagingSenderId: "652246555601",
      appId: "1:652246555601:web:be20ff3ea53b699fd91ef0"
    });
    const auth = firebase.auth();
    const db = firebase.firestore();
    let currentUser = null;
    let isAuthSignUp = false;

    // Encode site origin as a safe Firestore document ID
    function siteDocId(origin) {
      return btoa(origin).replace(/[+/=]/g, c => ({'+':`-`,'/':'_','=':''}[c]));
    }

    // Collection: projects/{uid}/sites/{siteDocId}
    function siteRef(uid, origin) {
      return db.collection('projects').doc(uid).collection('sites').doc(siteDocId(origin));
    }

    auth.onAuthStateChanged(async user => {
      if (user) {
        const switchedUser = currentUser && currentUser.uid !== user.uid;
        currentUser = user;
        if (switchedUser) resetWorkspace();
        const adminMode = user.email === ADMIN_EMAIL;
        document.getElementById('authOverlay').style.display = 'none';
        document.getElementById('userPill').style.display = 'flex';
        document.getElementById('userName').textContent = user.displayName || user.email;
        const avatar = document.getElementById('userAvatar');
        if (user.photoURL) { avatar.src = user.photoURL; avatar.style.display = 'block'; }
        if (adminMode) {
          document.body.classList.add('admin-mode');
          isAdmin = true;
        } else {
          document.body.classList.remove('admin-mode');
          isAdmin = false;
        }
        // Ensure user profile doc exists (for admin to list all clients)
        db.collection('projects').doc(user.uid).set({
          email: user.email,
          displayName: user.displayName || '',
          lastSeen: firebase.firestore.FieldValue.serverTimestamp()
        }, { merge: true });
        // Cargar config global del proxy (la define el admin, la leen todos)
        await loadGlobalConfig();
        // Migrar proyectos viejos del admin (localStorage → Firestore) una sola vez
        if (adminMode) await migrateLocalToFirestore();
        renderProjects();
      } else {
        currentUser = null;
        document.getElementById('authOverlay').style.display = 'flex';
        document.getElementById('userPill').style.display = 'none';
      }
    });

    function togglePasswordVisibility() {
      const input = document.getElementById('authPassword');
      const icon = document.getElementById('authPasswordEyeIcon');
      const showing = input.type === 'text';
      input.type = showing ? 'password' : 'text';
      icon.innerHTML = showing
        ? '<path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7-11-7-11-7z"/><circle cx="12" cy="12" r="3"/>'
        : '<path d="M17.94 17.94A10.94 10.94 0 0112 19c-7 0-11-7-11-7a21.6 21.6 0 015.06-6.06M9.9 4.24A9.12 9.12 0 0112 4c7 0 11 7 11 7a21.6 21.6 0 01-2.68 3.9M14.12 14.12a3 3 0 11-4.24-4.24"/><path d="M1 1l22 22"/>';
    }

    function toggleAuthMode() {
      isAuthSignUp = !isAuthSignUp;
      document.getElementById('authSubmitBtn').textContent = isAuthSignUp ? 'Create account' : 'Sign in';
      document.getElementById('authSubtitle').textContent = isAuthSignUp ? 'Create your account' : 'Sign in to continue';
      document.getElementById('authToggleText').textContent = isAuthSignUp ? 'Already have an account?' : "Don't have an account?";
      document.querySelector('.auth-toggle a').textContent = isAuthSignUp ? 'Sign in' : 'Sign up';
      document.getElementById('authError').textContent = '';
    }

    function authWithGoogle() {
      const provider = new firebase.auth.GoogleAuthProvider();
      auth.signInWithPopup(provider).catch(e => {
        document.getElementById('authError').textContent = e.message;
      });
    }

    function authWithEmail() {
      const email = document.getElementById('authEmail').value.trim();
      const password = document.getElementById('authPassword').value;
      const errEl = document.getElementById('authError');
      if (!email || !password) { errEl.textContent = 'Enter email and password.'; return; }
      if (isAuthSignUp && password.length < 6) {
        errEl.textContent = 'Password must be at least 6 characters.';
        return;
      }
      const fn = isAuthSignUp
        ? auth.createUserWithEmailAndPassword.bind(auth)
        : auth.signInWithEmailAndPassword.bind(auth);
      errEl.textContent = '';
      fn(email, password).catch(e => {
        // Firebase v10 unifica "usuario no existe" y "contraseña incorrecta" en invalid-credential
        errEl.textContent =
          (e.code === 'auth/invalid-credential' || e.code === 'auth/wrong-password' || e.code === 'auth/user-not-found')
            ? "Email or password is incorrect. If you don't have an account yet, click Sign up below."
          : e.code === 'auth/email-already-in-use' ? 'This email already has an account. Switch to Sign in.'
          : e.code === 'auth/invalid-email' ? 'Invalid email address.'
          : e.code === 'auth/weak-password' ? 'Password must be at least 6 characters.'
          : e.message;
      });
    }

    function resetWorkspace() {
      feedbackItems = [];
      currentUrl = '';
      currentSiteOwnerUid = null;
      activeFeedbackId = null;
      isImageMode = false;
      document.getElementById('urlInput').value = '';
      const pn = document.getElementById('projectName');
      if (pn) pn.value = '';
      document.getElementById('splash').style.display = 'flex';
      document.getElementById('toolbar').style.display = 'none';
      document.getElementById('iframeContainer').style.display = 'none';
      const imgC = document.getElementById('imageContainer');
      if (imgC) imgC.style.display = 'none';
      const blocked = document.getElementById('iframeBlocked');
      if (blocked) blocked.style.display = 'none';
      const frame = document.getElementById('previewFrame');
      if (frame) frame.src = 'about:blank';
      const grid = document.getElementById('projectsGrid');
      if (grid) grid.innerHTML = '';
    }

    async function authSignOut() {
      if (!(await showConfirm('Sign out?'))) return;
      auth.signOut().then(() => resetWorkspace());
    }

    // ---- State ----
    let feedbackItems = [];
    let currentDevice = 'desktop';
    let currentUrl = '';
    let currentMode = 'browse';
    let activeFilter = 'all';
    let activeFeedbackId = null;
    let pendingCommentForm = null;
    let isImageMode = false;
    let nextId = 1;
    let isDragging = false;
    let dragStart = null;
    let selectionRect = null;

    const urlParams = new URLSearchParams(window.location.search);
    let isAdmin = false; // se define según el email logueado en onAuthStateChanged
    const projectParam = urlParams.get('project');

    const STORAGE_KEY = 'webreview_data';

    // Proxy config
    const PROXY_CONFIG_KEY = 'webreview_proxy_config';
    let proxyConfig = JSON.parse(localStorage.getItem(PROXY_CONFIG_KEY) || 'null') || {
      url: '', connected: false
    };
    let proxyReady = false;
    let proxySupportsPins = false; // el worker desplegado renderiza pines dentro de la página (version >= 2)
    let iframeScroll = { x: 0, y: 0 }; // scroll actual del iframe proxificado
    let lastHover = null; // último elemento detectado bajo el mouse (via proxy)
    let hoverPending = false;
    const pendingLocateRequests = new Map(); // requestId -> resolve() de la promesa

    // Pregunta al iframe qué elemento del DOM hay en (x,y), relativo al overlay.
    // Se usa para anclar el área arrastrada al elemento que hay debajo, con timeout
    // por si el iframe no responde (sitio no proxificado, etc).
    function locateElementAt(x, y) {
      return new Promise(resolve => {
        const iframe = document.getElementById('previewFrame');
        if (!proxyReady || !iframe.contentWindow) { resolve(null); return; }
        const requestId = 'loc_' + Math.random().toString(36).slice(2);
        const timeout = setTimeout(() => {
          pendingLocateRequests.delete(requestId);
          resolve(null);
        }, 400);
        pendingLocateRequests.set(requestId, (result) => { clearTimeout(timeout); resolve(result); });
        try {
          iframe.contentWindow.postMessage({ type: 'webreview-locate', x, y, requestId }, '*');
        } catch(e) { clearTimeout(timeout); pendingLocateRequests.delete(requestId); resolve(null); }
      });
    }

    function getProxyUrl(targetUrl) {
      if (!proxyConfig.connected || !proxyConfig.url) return null;
      return proxyConfig.url + '?url=' + encodeURIComponent(targetUrl);
    }

    async function testProxy() {
      const url = document.getElementById('proxyUrl').value.trim();
      const resultEl = document.getElementById('proxyTestResult');
      if (!url) { resultEl.innerHTML = '<span style="color:var(--danger)">Enter the Worker URL</span>'; return; }
      resultEl.innerHTML = '<span style="color:var(--warning)">Testing...</span>';
      try {
        const resp = await fetch(url);
        const data = await resp.json();
        if (data.service === 'webreview-proxy' || data.status === 'ok') {
          resultEl.innerHTML = '<span style="color:var(--success)">Proxy connected!</span>';
          proxyConfig.url = url;
          proxyConfig.connected = true;
          saveProxyConfig();
        } else {
          resultEl.innerHTML = '<span style="color:var(--danger)">Invalid response from worker</span>';
        }
      } catch(e) {
        resultEl.innerHTML = '<span style="color:var(--danger)">Failed: ' + e.message + '</span>';
      }
    }

    // Sube los proyectos guardados en localStorage a Firestore (solo admin, una vez)
    async function migrateLocalToFirestore() {
      if (localStorage.getItem('webreview_migrated_v1')) return;
      try {
        for (let i = 0; i < localStorage.length; i++) {
          const key = localStorage.key(i);
          if (!key.startsWith(STORAGE_KEY + '_') || key.endsWith('_draft')) continue;
          let data;
          try { data = JSON.parse(localStorage.getItem(key)); } catch(e) { continue; }
          if (!data || !data.siteOrigin || !(data.items || []).length) continue;
          const ref = siteRef(currentUser.uid, data.siteOrigin);
          const snap = await ref.get();
          if (snap.exists) continue; // no pisar lo que ya está en la nube
          await ref.set({
            project: data.project || '',
            siteOrigin: data.siteOrigin,
            ownerEmail: currentUser.email,
            ownerName: currentUser.displayName || '',
            items: data.items,
            nextId: data.nextId || (data.items.length + 1),
            updatedAt: firebase.firestore.FieldValue.serverTimestamp()
          });
        }
        localStorage.setItem('webreview_migrated_v1', '1');
      } catch(e) {}
    }

    // Config global del proxy: guardada en Firestore por el admin, leída por todos.
    // Así cada cliente carga la URL del worker sin tener que configurarla.
    async function loadGlobalConfig() {
      try {
        const snap = await db.collection('config').doc('global').get();
        if (snap.exists) {
          const g = snap.data();
          if (g.proxyUrl) {
            proxyConfig.url = g.proxyUrl;
            proxyConfig.connected = true;
            localStorage.setItem(PROXY_CONFIG_KEY, JSON.stringify(proxyConfig));
          }
        }
      } catch(e) {}
      initProxyState();
    }

    async function saveProxyConfig() {
      proxyConfig.url = document.getElementById('proxyUrl').value.trim();
      proxyConfig.connected = !!proxyConfig.url;
      localStorage.setItem(PROXY_CONFIG_KEY, JSON.stringify(proxyConfig));
      // El admin publica la URL en Firestore para que la usen todos los clientes
      if (currentUser && currentUser.email === ADMIN_EMAIL) {
        try {
          await db.collection('config').doc('global').set({ proxyUrl: proxyConfig.url }, { merge: true });
        } catch(e) {}
      }
      initProxyState();
    }

    async function disconnectProxy() {
      proxyConfig = { url: '', connected: false };
      document.getElementById('proxyUrl').value = '';
      document.getElementById('proxyTestResult').innerHTML = '';
      localStorage.setItem(PROXY_CONFIG_KEY, JSON.stringify(proxyConfig));
      if (currentUser && currentUser.email === ADMIN_EMAIL) {
        try {
          await db.collection('config').doc('global').set({ proxyUrl: '' }, { merge: true });
        } catch(e) {}
      }
      initProxyState();
    }

    function initProxyState() {
      const badge = document.getElementById('proxyBadge');
      if (proxyConfig.connected && proxyConfig.url) {
        badge.className = 'settings-badge connected';
        badge.textContent = 'Connected';
      } else {
        badge.className = 'settings-badge disconnected';
        badge.textContent = 'Not configured';
      }
      document.getElementById('proxyUrl').value = proxyConfig.url || '';
    }

    // Listen for messages from proxied iframe
    window.addEventListener('message', function(e) {
      if (!e.data || typeof e.data !== 'object') return;
      if (e.data.type === 'webreview-scroll') {
        iframeScroll = { x: e.data.scrollX || 0, y: e.data.scrollY || 0 };
        renderPins();
        return;
      }
      if (e.data.type === 'webreview-pin-clicked') {
        selectFeedback(e.data.id);
        return;
      }
      if (e.data.type === 'webreview-hover-result') {
        hoverPending = false;
        updateElementHighlight(e.data);
        return;
      }
      if (e.data.type === 'webreview-locate-result') {
        const resolver = pendingLocateRequests.get(e.data.requestId);
        if (resolver) {
          pendingLocateRequests.delete(e.data.requestId);
          resolver(e.data.result);
        }
        return;
      }
      if (e.data.type === 'webreview-proxy-ready') {
        proxyReady = true;
        proxySupportsPins = (e.data.version || 1) >= 2;
        iframeScroll = { x: 0, y: 0 };
        // Si la página navegó dentro del iframe, actualizamos URL y pines
        if (e.data.url) {
          const navUrl = normalizeUrl(e.data.url);
          if (navUrl && navUrl !== currentUrl) {
            currentUrl = navUrl;
            document.getElementById('urlInput').value = navUrl;
            loadState(navUrl);
            updateCommentBadge();
          }
        }
        if (currentMode === 'comment') {
          document.getElementById('previewFrame').contentWindow.postMessage('webreview-enable-picker', '*');
        }
        renderPins();
        setStatus('ok', 'Loaded with element detection — switch to Comment mode');
      }
      if (e.data.type === 'webreview-navigating') {
        setStatus('loading', 'Navigating to ' + e.data.url + '...');
      }
      if (e.data.type === 'webreview-element-selected' && currentMode === 'comment') {
        const r = e.data.rect;
        const overlay = document.getElementById('pinOverlay');
        const oRect = overlay.getBoundingClientRect();
        const iframe = document.getElementById('previewFrame');
        const iRect = iframe.getBoundingClientRect();

        const scaleX = iRect.width / e.data.viewportWidth;
        const scaleY = iRect.height / e.data.viewportHeight;

        const elLeft = r.x * scaleX;
        const elTop = r.y * scaleY;
        const elW = r.width * scaleX;
        const elH = r.height * scaleY;

        const xPct = ((elLeft + elW / 2) / oRect.width) * 100;
        const yPct = ((elTop + elH / 2) / oRect.height) * 100;
        const sel = {
          x1: (elLeft / oRect.width) * 100,
          y1: (elTop / oRect.height) * 100,
          x2: ((elLeft + elW) / oRect.width) * 100,
          y2: ((elTop + elH) / oRect.height) * 100
        };

        // Ancla en coordenadas del documento (independiente del scroll)
        const anchor = {
          x: r.x + (e.data.scrollX || 0) + r.width / 2,
          y: r.y + (e.data.scrollY || 0) + r.height / 2,
          sel: {
            x1: r.x + (e.data.scrollX || 0),
            y1: r.y + (e.data.scrollY || 0),
            x2: r.x + (e.data.scrollX || 0) + r.width,
            y2: r.y + (e.data.scrollY || 0) + r.height
          },
          selector: e.data.selector || null
        };

        showCommentForm(overlay, elLeft, elTop + elH + 10, xPct, yPct, sel, anchor);
      }
    });

    // Dibuja el recuadro que identifica el elemento bajo el mouse (div, section, h1, etc.)
    function updateElementHighlight(data) {
      const overlay = document.getElementById('pinOverlay');
      let hl = overlay.querySelector('.element-highlight');
      if (!data || !data.selector || currentMode !== 'comment' || pendingCommentForm) {
        lastHover = null;
        if (hl) hl.remove();
        return;
      }
      lastHover = data;
      if (!hl) {
        hl = document.createElement('div');
        hl.className = 'element-highlight';
        hl.innerHTML = '<div class="element-label"></div>';
        overlay.appendChild(hl);
      }
      const r = data.rect;
      hl.style.left = r.x + 'px';
      hl.style.top = r.y + 'px';
      hl.style.width = r.width + 'px';
      hl.style.height = r.height + 'px';
      hl.querySelector('.element-label').textContent = data.selector + ' (' + Math.round(r.width) + 'x' + Math.round(r.height) + ')';
    }

    function clearElementHighlight() {
      lastHover = null;
      const hl = document.getElementById('pinOverlay').querySelector('.element-highlight');
      if (hl) hl.remove();
    }

    function normalizeUrl(url) {
      try {
        const u = new URL(url);
        let normalized = u.origin + u.pathname;
        if (normalized.endsWith('/') && u.pathname !== '/') normalized = normalized.slice(0, -1);
        return normalized;
      } catch(e) { return url; }
    }

    // Ruta legible de la página para mostrar en las tarjetas ("Inicio" o "/contacto")
    function pagePath(url) {
      try {
        const p = new URL(url).pathname;
        return (p === '/' || p === '') ? 'Home' : p;
      } catch(e) { return url || ''; }
    }

    // Clave del proyecto: el dominio completo. Un proyecto = un sitio,
    // los pines de cada página se filtran por su URL exacta.
    function siteKey(url) {
      try { return new URL(url).origin; } catch(e) { return normalizeUrl(url); }
    }

    // ---- Mode Toggle ----
    function setMode(mode) {
      currentMode = mode;
      document.querySelectorAll('.mode-toggle button').forEach(b => {
        b.classList.toggle('active', b.dataset.mode === mode);
      });

      const overlay = document.getElementById('pinOverlay');
      const imgOverlay = document.getElementById('imagePinOverlay');
      const container = document.getElementById('iframeContainer');
      const imgContainer = document.getElementById('imageContainer');

      const iframe = document.getElementById('previewFrame');

      if (mode === 'comment') {
        overlay.classList.remove('disabled');
        if (imgOverlay) imgOverlay.classList.remove('disabled');
        container.classList.add('comment-mode');
        imgContainer.classList.add('comment-mode');
        if (proxyReady) {
          iframe.contentWindow.postMessage('webreview-enable-picker', '*');
          setStatus('ok', 'Comment mode — click elements or drag to select an area');
        } else {
          setStatus('ok', 'Comment mode — click to pin, drag to select an area');
        }
      } else {
        overlay.classList.add('disabled');
        if (imgOverlay) imgOverlay.classList.add('disabled');
        container.classList.remove('comment-mode');
        imgContainer.classList.remove('comment-mode');
        cancelComment();
        clearElementHighlight();
        if (proxyReady) {
          iframe.contentWindow.postMessage('webreview-disable-picker', '*');
        }
        setStatus('ok', 'Browse mode — navigate freely');
      }
    }

    // ---- Overlay events (click + drag) ----
    function initOverlay(overlay) {
      overlay.addEventListener('mousedown', (e) => {
        if (currentMode !== 'comment') return;
        if (pendingCommentForm && pendingCommentForm.contains(e.target)) return;
        if (pendingCommentForm) { pendingCommentForm.remove(); pendingCommentForm = null; return; }
        const rect = overlay.getBoundingClientRect();
        dragStart = { x: e.clientX - rect.left, y: e.clientY - rect.top, rect };
        isDragging = false;
      });

      overlay.addEventListener('mousemove', (e) => {
        // Detección de elementos: preguntar al iframe qué hay bajo el mouse
        if (!dragStart && currentMode === 'comment' && proxyReady && overlay.id === 'pinOverlay' && !pendingCommentForm && !hoverPending) {
          const oRect = overlay.getBoundingClientRect();
          hoverPending = true;
          try {
            document.getElementById('previewFrame').contentWindow.postMessage({
              type: 'webreview-hover',
              x: e.clientX - oRect.left,
              y: e.clientY - oRect.top
            }, '*');
          } catch(err) { hoverPending = false; }
        }
        if (!dragStart) return;
        const rect = dragStart.rect;
        const dx = (e.clientX - rect.left) - dragStart.x;
        const dy = (e.clientY - rect.top) - dragStart.y;
        if (Math.abs(dx) > 5 || Math.abs(dy) > 5) {
          isDragging = true;
          clearElementHighlight();
          if (!selectionRect) {
            selectionRect = document.createElement('div');
            selectionRect.className = 'selection-rect';
            overlay.appendChild(selectionRect);
          }
          const sx = Math.min(dragStart.x, e.clientX - rect.left);
          const sy = Math.min(dragStart.y, e.clientY - rect.top);
          const sw = Math.abs(dx);
          const sh = Math.abs(dy);
          selectionRect.style.left = sx + 'px';
          selectionRect.style.top = sy + 'px';
          selectionRect.style.width = sw + 'px';
          selectionRect.style.height = sh + 'px';
        }
      });

      overlay.addEventListener('mouseup', async (e) => {
        if (!dragStart) return;
        const rect = dragStart.rect;
        const useAnchor = proxyReady && overlay.id === 'pinOverlay';
        if (isDragging && selectionRect) {
          const sx = parseFloat(selectionRect.style.left);
          const sy = parseFloat(selectionRect.style.top);
          const sw = parseFloat(selectionRect.style.width);
          const sh = parseFloat(selectionRect.style.height);
          const x1Pct = (sx / rect.width) * 100;
          const y1Pct = (sy / rect.height) * 100;
          const x2Pct = x1Pct + (sw / rect.width) * 100;
          const y2Pct = y1Pct + (sh / rect.height) * 100;
          const centerX = (x1Pct + x2Pct) / 2;
          const centerY = (y1Pct + y2Pct) / 2;
          selectionRect.remove();
          selectionRect = null;

          let anchor = null;
          if (useAnchor) {
            // Ubicamos el elemento real bajo el centro del área arrastrada,
            // así el recuadro queda atado a ESE elemento (no a coordenadas fijas)
            // y sigue funcionando aunque cambie el layout (panel abierto, tablet, mobile).
            const loc = await locateElementAt(sx + sw / 2, sy + sh / 2);
            if (loc && loc.path && loc.rect.width > 0 && loc.rect.height > 0) {
              anchor = {
                path: loc.path,
                relX1: (sx - loc.rect.x) / loc.rect.width,
                relY1: (sy - loc.rect.y) / loc.rect.height,
                relX2: (sx + sw - loc.rect.x) / loc.rect.width,
                relY2: (sy + sh - loc.rect.y) / loc.rect.height
              };
            } else {
              // Fallback: sin elemento identificable, guardamos coordenadas absolutas
              anchor = { x: sx + sw / 2 + iframeScroll.x, y: sy + sh / 2 + iframeScroll.y,
                sel: { x1: sx + iframeScroll.x, y1: sy + iframeScroll.y, x2: sx + sw + iframeScroll.x, y2: sy + sh + iframeScroll.y } };
            }
          }
          showCommentForm(overlay, sx, sy + sh + 10, centerX, centerY, { x1: x1Pct, y1: y1Pct, x2: x2Pct, y2: y2Pct }, anchor);
        } else if (useAnchor && lastHover && lastHover.rect && lastHover.path) {
          // Click sobre un elemento detectado: el pin queda atado a ESE elemento
          // exacto (ruta estructural, no clase CSS), cubriendo su recuadro completo.
          const r = lastHover.rect;
          const xPct = ((r.x + r.width / 2) / rect.width) * 100;
          const yPct = ((r.y + r.height / 2) / rect.height) * 100;
          const sel = {
            x1: (r.x / rect.width) * 100,
            y1: (r.y / rect.height) * 100,
            x2: ((r.x + r.width) / rect.width) * 100,
            y2: ((r.y + r.height) / rect.height) * 100
          };
          const anchor = { path: lastHover.path, relX: 0.5, relY: 0.5, relX1: 0, relY1: 0, relX2: 1, relY2: 1 };
          clearElementHighlight();
          showCommentForm(overlay, r.x, r.y + r.height + 10, xPct, yPct, sel, anchor);
        } else {
          const cx = e.clientX - rect.left;
          const cy = e.clientY - rect.top;
          const xPct = (cx / rect.width) * 100;
          const yPct = (cy / rect.height) * 100;
          let anchor = null;
          if (useAnchor) {
            // Sin hover previo (ej. click muy rápido): igual intentamos ubicar
            // el elemento exacto bajo el punto para anclar por ruta de DOM.
            const loc = await locateElementAt(cx, cy);
            if (loc && loc.path && loc.rect.width > 0 && loc.rect.height > 0) {
              anchor = {
                path: loc.path,
                relX: (cx - loc.rect.x) / loc.rect.width,
                relY: (cy - loc.rect.y) / loc.rect.height
              };
            } else {
              anchor = { x: cx + iframeScroll.x, y: cy + iframeScroll.y, sel: null };
            }
          }
          showCommentForm(overlay, cx, cy, xPct, yPct, null, anchor);
        }
        dragStart = null;
        isDragging = false;
      });
    }

    // Init overlays
    initOverlay(document.getElementById('pinOverlay'));
    initOverlay(document.getElementById('imagePinOverlay'));

    // ---- Projects ----
    function summarizeProject(data, ownerEmail, ownerUid, lastModified = '') {
      const items = data.items || [];
      const pages = new Map();
      const origin = siteKey(data.siteOrigin);
      let openCount = 0;

      for (const item of items) {
        if (item.status === 'open') openCount++;
        const url = normalizeUrl(item.url || data.siteOrigin);
        if (!/^https?:\/\//i.test(url) || siteKey(url) !== origin) continue;

        const page = pages.get(url) || { url, count: 0 };
        page.count++;
        pages.set(url, page);
      }

      return {
        url: data.siteOrigin,
        project: data.project || '',
        ownerEmail,
        ownerUid,
        count: items.length,
        openCount,
        lastModified,
        pages: [...pages.values()].sort((a, b) => a.url.localeCompare(b.url))
      };
    }

    async function getProjects() {
      if (!currentUser) return [];
      const projects = [];
      try {
        if (currentUser.email === ADMIN_EMAIL) {
          // Admin: fetch all users then all their sites
          const usersSnap = await db.collection('projects').get();
          for (const userDoc of usersSnap.docs) {
            const sitesSnap = await db.collection('projects').doc(userDoc.id).collection('sites').get();
            for (const siteDoc of sitesSnap.docs) {
              const data = siteDoc.data();
              if (data && data.siteOrigin) {
                projects.push(summarizeProject(
                  data, data.ownerEmail || userDoc.data().email || '', userDoc.id,
                  data.updatedAt ? data.updatedAt.toDate().toISOString() : ''
                ));
              }
            }
          }
        } else {
          // Client: only their own sites
          const sitesSnap = await db.collection('projects').doc(currentUser.uid).collection('sites').get();
          for (const siteDoc of sitesSnap.docs) {
            const data = siteDoc.data();
            if (data && data.siteOrigin) {
              projects.push(summarizeProject(
                data, currentUser.email, currentUser.uid,
                data.updatedAt ? data.updatedAt.toDate().toISOString() : ''
              ));
            }
          }
        }
      } catch(e) {
        // Offline fallback: use localStorage
        for (let i = 0; i < localStorage.length; i++) {
          const key = localStorage.key(i);
          if (key.startsWith(STORAGE_KEY + '_') && !key.endsWith('_draft')) {
            try {
              const data = JSON.parse(localStorage.getItem(key));
              if (data && data.siteOrigin) {
                projects.push(summarizeProject(data, data.ownerEmail || ''));
              }
            } catch(e2) {}
          }
        }
      }
      return projects.sort((a, b) => b.lastModified.localeCompare(a.lastModified));
    }

    let renderedProjects = []; // último listado renderizado, para resolver clicks en las tarjetas

    async function renderProjects() {
      if (!currentUser) return;
      const grid = document.getElementById('projectsGrid');
      grid.innerHTML = '<p style="font-size:12px;color:var(--text-muted);padding:8px 0;">Loading projects...</p>';
      let projects = await getProjects();

      if (projectParam && !isAdmin) {
        projects = projects.filter(p =>
          p.project.toLowerCase() === projectParam.toLowerCase()
        );
      }
      renderedProjects = projects;

      if (projects.length === 0) {
        grid.innerHTML = '';
        return;
      }
      grid.innerHTML = '<h4>Projects</h4>' + projects.map((p, i) => `
        <div class="project-card" onclick="openProjectFromCard(${i})">
          ${isAdmin ? `<button class="project-card-delete" onclick="event.stopPropagation();deleteProjectFromCard(${i})" title="Delete project">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18M8 6V4a2 2 0 012-2h4a2 2 0 012 2v2m3 0v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6h14z"/></svg>
          </button>` : ''}
          <div class="project-card-title">${escapeHtml(p.project || extractDomain(p.url))}</div>
          <div class="project-card-url">${escapeHtml(p.url)}</div>
          ${p.ownerEmail && isAdmin ? `<div style="font-size:11px;color:var(--accent);margin-top:2px;">${escapeHtml(p.ownerEmail)}</div>` : ''}
          <div class="project-card-meta">
            <span>
              <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15a2 2 0 01-2 2H7l-4 4V5a2 2 0 012-2h14a2 2 0 012 2z"/></svg>
              ${p.count} comments
            </span>
            <span style="color:${p.openCount > 0 ? 'var(--warning)' : 'var(--success)'}">
              ${p.openCount} open
            </span>
            ${p.lastModified ? `<span>${formatDate(p.lastModified)}</span>` : ''}
          </div>
          ${p.pages.length ? `<ul class="project-pages" aria-label="Pages with comments">
            ${p.pages.map((page, pageIndex) => `<li>
              <button type="button" class="project-page" onclick="event.stopPropagation();openProjectFromCard(${i}, ${pageIndex})">
                <span>${escapeHtml(pagePath(page.url))}</span>
                <span>${page.count} ${page.count === 1 ? 'comment' : 'comments'}</span>
              </button>
            </li>`).join('')}
          </ul>` : ''}
        </div>
      `).join('');
    }

    function extractDomain(url) {
      try { return new URL(url).hostname; } catch(e) { return url; }
    }

    function openSettings() { document.getElementById('settingsOverlay').classList.remove('hidden'); initProxyState(); }
    function closeSettings() { document.getElementById('settingsOverlay').classList.add('hidden'); }

    // ---- Core ----
    // Cuando el admin abre el proyecto de un cliente, currentSiteOwnerUid apunta
    // al UID del cliente (no del admin), así se lee/escribe en SU espacio de
    // Firestore y el cliente ve los mismos comentarios que agrega el admin.
    let currentSiteOwnerUid = null;

    function siteOwnerUid() {
      return currentSiteOwnerUid || (currentUser && currentUser.uid);
    }

    // El campo "Project name" no tenía ningún listener: escribir ahí no
    // llamaba a saveState(), así que el nombre solo quedaba guardado si
    // coincidía con agregar un comentario. Ahora se guarda solo al salir
    // del campo (blur/Enter), sin escribir a Firestore en cada tecla.
    function saveProjectName() {
      if (!currentUrl) return; // no hay proyecto abierto todavía
      saveState();
    }

    async function saveState() {
      if (!currentUser) return;
      const uid = siteOwnerUid();
      const origin = siteKey(currentUrl);
      const data = {
        project: document.getElementById('projectName').value,
        siteOrigin: origin,
        ownerEmail: uid === currentUser.uid ? currentUser.email : (window.__currentProjectOwnerEmail || ''),
        ownerName: uid === currentUser.uid ? (currentUser.displayName || '') : '',
        items: feedbackItems,
        nextId,
        updatedAt: firebase.firestore.FieldValue.serverTimestamp()
      };
      // No pisar el email/nombre del dueño real cuando el admin edita el proyecto de un cliente
      if (uid !== currentUser.uid) { delete data.ownerEmail; delete data.ownerName; }
      // Also keep localStorage as offline cache
      localStorage.setItem(STORAGE_KEY + '_' + origin, JSON.stringify(data));
      try { await siteRef(uid, origin).set(data, { merge: true }); } catch(e) {}
    }

    async function loadState(url) {
      if (!currentUser) return;
      const uid = siteOwnerUid();
      const origin = siteKey(url);
      let data = null;
      try {
        const snap = await siteRef(uid, origin).get();
        if (snap.exists) data = snap.data();
      } catch(e) {
        // Offline: fall back to localStorage
        const raw = localStorage.getItem(STORAGE_KEY + '_' + origin);
        if (raw) try { data = JSON.parse(raw); } catch(e2) {}
      }
      if (data) {
        feedbackItems = (data.items || []).map(item => ({
          ...item,
          url: normalizeUrl(item.url || url),
          replies: item.replies || []
        }));
        nextId = feedbackItems.length > 0 ? Math.max(...feedbackItems.map(f => f.id)) + 1 : 1;
        if (data.project) document.getElementById('projectName').value = data.project;
      } else {
        feedbackItems = [];
        nextId = 1;
        document.getElementById('projectName').value = '';
      }
      renderFeedback();
      renderPins();
      updateCommentBadge();
    }

    function showSplash() {
      currentUrl = '';
      currentSiteOwnerUid = null;
      document.getElementById('splash').style.display = 'flex';
      document.getElementById('iframeContainer').style.display = 'none';
      document.getElementById('iframeBlocked').style.display = 'none';
      document.getElementById('imageContainer').style.display = 'none';
      document.getElementById('toolbar').style.display = 'none';
      feedbackItems = [];
      renderProjects();
    }

    function openProjectFromCard(index, pageIndex) {
      const p = renderedProjects[index];
      if (!p) return;
      const page = p.pages[pageIndex];
      openProject(page?.url || p.url, p.ownerUid, p.ownerEmail);
      if (page) {
        setFilter('all');
        document.getElementById('sidebar').classList.remove('collapsed');
      }
    }

    // Elimina un proyecto completo (todos sus comentarios) desde la tarjeta del admin.
    // Borra tanto Firestore como el caché local, y si era el proyecto abierto, limpia el workspace.
    async function deleteProjectFromCard(index) {
      const p = renderedProjects[index];
      if (!p) return;
      const label = p.project || extractDomain(p.url);
      if (!(await showConfirm(`Delete project "${label}" and all its ${p.count} comment(s)? This cannot be undone.`))) return;

      const uid = p.ownerUid || (currentUser && currentUser.uid);
      const origin = siteKey(p.url);
      try {
        await siteRef(uid, origin).delete();
      } catch(e) {
        alert('Could not delete project: ' + e.message);
        return;
      }
      localStorage.removeItem(STORAGE_KEY + '_' + origin);

      // Si era el proyecto que estaba abierto, volvemos a la pantalla inicial
      if (normalizeUrl(currentUrl) && siteKey(currentUrl) === origin && (currentSiteOwnerUid || currentUser.uid) === uid) {
        showSplash();
      } else {
        renderProjects();
      }
    }

    // Abre el proyecto de un cliente desde la tarjeta del admin: apunta las
    // lecturas/escrituras al espacio de ese cliente en Firestore, no al del admin.
    function openProject(url, ownerUid, ownerEmail) {
      currentSiteOwnerUid = ownerUid || null;
      window.__currentProjectOwnerEmail = ownerEmail || '';
      document.getElementById('urlInput').value = url;
      loadUrl();
    }

    // Entrada manual de URL (input Enter / botón Load): siempre es un proyecto propio
    function manualLoadUrl() {
      currentSiteOwnerUid = null;
      window.__currentProjectOwnerEmail = '';
      loadUrl();
    }

    function loadUrl() {
      let url = document.getElementById('urlInput').value.trim();
      if (!url) return;
      if (!url.startsWith('http')) url = 'https://' + url;
      document.getElementById('urlInput').value = url;
      currentUrl = normalizeUrl(url);
      isImageMode = false;

      document.getElementById('splash').style.display = 'none';
      document.getElementById('imageContainer').style.display = 'none';
      document.getElementById('iframeBlocked').style.display = 'none';
      document.getElementById('toolbar').style.display = 'flex';
      updateIframeSize();

      const iframe = document.getElementById('previewFrame');
      proxyReady = false;
      const proxiedUrl = getProxyUrl(url);
      iframe.src = proxiedUrl || url;
      updateIframeSize();
      setMode('browse');

      setStatus('loading', 'Loading ' + url + (proxiedUrl ? ' (via proxy)' : '') + '...');
      document.getElementById('iframeFallbackBar').style.display = 'none';

      let iframeLoaded = false;
      let loadTimeout = setTimeout(() => {
        if (!iframeLoaded) showIframeBlocked();
      }, proxiedUrl ? 10000 : 5000);

      iframe.onload = () => {
        if (!iframeLoaded) {
          // Carga inicial
          clearTimeout(loadTimeout);
          iframeLoaded = true;
          if (proxiedUrl) {
            setStatus('ok', 'Loaded via proxy — element detection available in Comment mode');
            return;
          }
          try {
            const doc = iframe.contentDocument || iframe.contentWindow.document;
            if (!doc || !doc.body || doc.body.innerHTML === '') {
              showIframeBlocked();
              return;
            }
            setStatus('ok', 'Loaded — switch to Comment mode to add feedback');
          } catch(e) {
            setStatus('ok', 'Loaded — switch to Comment mode to add feedback');
            document.getElementById('iframeFallbackBar').style.display = 'block';
          }
        } else {
          // Navegación interna dentro del iframe
          let newUrl = null;
          try {
            newUrl = normalizeUrl(iframe.contentWindow.location.href);
          } catch(e) {
            // cross-origin: no podemos leer la URL, limpiamos pines
          }
          if (newUrl && newUrl !== currentUrl) {
            currentUrl = newUrl;
            document.getElementById('urlInput').value = newUrl;
            loadState(newUrl);
            updateCommentBadge();
          } else if (!newUrl) {
            // cross-origin navigation: ocultamos pines hasta saber la URL real
            document.querySelectorAll('#pinOverlay .pin, #pinOverlay .area-pin').forEach(p => p.remove());
            setStatus('ok', 'Page navigated — markers update on reload');
          }
        }
      };
      iframe.onerror = () => {
        clearTimeout(loadTimeout);
        showIframeBlocked();
      };

      loadState(currentUrl);
    }

    function showIframeBlocked() {
      document.getElementById('iframeContainer').style.display = 'none';
      document.getElementById('iframeBlocked').style.display = 'flex';
      setStatus('error', 'Site blocked iframe embedding — upload a screenshot instead');
    }

    function loadImage(event) {
      const file = event.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (e) => {
        if (!currentUrl || currentUrl === '') currentUrl = 'image:' + file.name;
        isImageMode = true;
        document.getElementById('splash').style.display = 'none';
        document.getElementById('iframeContainer').style.display = 'none';
        document.getElementById('iframeBlocked').style.display = 'none';
        document.getElementById('imageContainer').style.display = 'block';
        document.getElementById('toolbar').style.display = 'flex';
        document.getElementById('reviewImage').src = e.target.result;
        setMode('browse');
        setStatus('ok', 'Image loaded — switch to Comment mode to add feedback');
        loadState(currentUrl);
      };
      reader.readAsDataURL(file);
    }

    function setDevice(device) {
      currentDevice = device;
      document.querySelectorAll('.device-toggle button').forEach(b => b.classList.toggle('active', b.dataset.device === device));
      updateIframeSize();
      document.getElementById('deviceInfo').textContent = device.charAt(0).toUpperCase() + device.slice(1);
    }

    function updateIframeSize() {
      const container = document.getElementById('iframeContainer');
      container.className = 'iframe-container ' + currentDevice + (currentMode === 'comment' ? ' comment-mode' : '');
      container.style.removeProperty('height');
      container.style.removeProperty('width');
      container.style.removeProperty('flex-direction');
      container.style.removeProperty('flex-grow');
      container.style.removeProperty('flex-shrink');
      if (currentDevice === 'desktop') {
        container.style.display = 'flex';
        container.style.flexDirection = 'column';
      } else {
        container.style.display = 'block';
      }
    }

    function showCommentForm(parent, x, y, xPct, yPct, selection, anchor) {
      if (pendingCommentForm) pendingCommentForm.remove();
      clearElementHighlight();
      const form = document.createElement('div');
      form.className = 'comment-form';
      form.style.left = Math.min(x, parent.offsetWidth - 320) + 'px';
      form.style.top = Math.min(y, parent.offsetHeight - 200) + 'px';
      const selLabel = selection ? '<div style="font-size:11px;color:var(--accent);margin-bottom:6px;">Area selected</div>' : '';
      form.innerHTML = `
        ${selLabel}
        <textarea placeholder="Describe the issue or suggestion..." autofocus></textarea>
        <div class="priority-select">
          <button class="active" data-priority="normal" onclick="selectPriority(this)">Normal</button>
          <button data-priority="high" onclick="selectPriority(this)">High</button>
          <button data-priority="critical" onclick="selectPriority(this)">Critical</button>
        </div>
        <div class="comment-form-actions">
          <button class="btn btn-secondary" onclick="cancelComment()">Cancel</button>
          <button class="btn btn-primary" id="submitBtn">Add</button>
        </div>
      `;
      form.onclick = (e) => e.stopPropagation();
      parent.appendChild(form);
      form.querySelector('textarea').focus();
      pendingCommentForm = form;

      const submitBtn = form.querySelector('#submitBtn');
      submitBtn.onclick = () => submitComment(xPct, yPct, selection, anchor);
      form.querySelector('textarea').addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) submitComment(xPct, yPct, selection, anchor);
        if (e.key === 'Escape') cancelComment();
      });
    }

    function selectPriority(btn) {
      btn.parentElement.querySelectorAll('button').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
    }
    function cancelComment() {
      if (pendingCommentForm) { pendingCommentForm.remove(); pendingCommentForm = null; }
    }

    function submitComment(xPct, yPct, selection, anchor) {
      const textarea = pendingCommentForm.querySelector('textarea');
      const comment = textarea.value.trim();
      if (!comment) { textarea.focus(); return; }
      const priority = pendingCommentForm.querySelector('.priority-select .active').dataset.priority;
      const item = {
        id: nextId++, x: xPct, y: yPct, comment, priority,
        device: currentDevice, status: 'open',
        timestamp: new Date().toISOString(), url: currentUrl,
        screenshot: null, replies: [],
        selection: selection || null,
        anchor: anchor || null
      };
      feedbackItems.push(item);
      cancelComment();
      renumberItems();
      renderFeedback();
      renderPins();
      saveState();
      updateCommentBadge();
      setStatus('ok', `Comment #${item.id} added`);
    }

    function renumberItems() {
      feedbackItems.forEach((item, i) => { item.id = i + 1; });
      nextId = feedbackItems.length + 1;
    }

    function addReply(id) {
      const input = document.getElementById('reply-input-' + id);
      const text = input.value.trim();
      if (!text) return;
      const item = feedbackItems.find(f => f.id === id);
      if (!item) return;
      if (!item.replies) item.replies = [];
      item.replies.push({
        text,
        author: isAdmin ? 'Admin' : 'Client',
        timestamp: new Date().toISOString()
      });
      renderFeedback();
      saveState();
    }

    function renderPins() {
      const nUrl = normalizeUrl(currentUrl);
      const allVisible = feedbackItems.filter(item => {
        if (normalizeUrl(item.url) !== nUrl) return false;
        if (activeFilter === 'open') return item.status === 'open';
        if (activeFilter === 'resolved') return item.status === 'resolved';
        return true;
      });

      // Pines anclados: se renderizan DENTRO de la página proxificada (DOM real),
      // así scrollean nativamente con el contenido.
      const domPinsActive = proxyReady && proxySupportsPins && !isImageMode;
      if (domPinsActive) {
        const iframe = document.getElementById('previewFrame');
        // Cuando el pin tiene "path" (ruta estructural al elemento del DOM), el
        // worker recalcula su posición contra ESE elemento en cada render — así
        // sigue al contenido si cambia el layout (panel abierto, tablet, mobile).
        // Si no hay path, usa las coordenadas absolutas como respaldo.
        const pinsForIframe = allVisible.filter(i => i.anchor).map(i => ({
          id: i.id,
          x: i.anchor.x,
          y: i.anchor.y,
          sel: i.anchor.sel || null,
          path: i.anchor.path || null,
          relX: i.anchor.relX,
          relY: i.anchor.relY,
          relX1: i.anchor.relX1,
          relY1: i.anchor.relY1,
          relX2: i.anchor.relX2,
          relY2: i.anchor.relY2,
          status: i.status
        }));
        try {
          iframe.contentWindow.postMessage({ type: 'webreview-render-pins', pins: pinsForIframe, activeId: activeFeedbackId }, '*');
        } catch(e) {}
      }

      const overlays = [document.getElementById('pinOverlay'), document.getElementById('imagePinOverlay')];
      overlays.forEach(overlay => {
        if (!overlay) return;
        overlay.querySelectorAll('.pin, .pin-selection-rect').forEach(p => p.remove());

        allVisible.forEach(item => {
          // Si el pin vive dentro del iframe, no lo dibujamos en el overlay
          if (item.anchor && domPinsActive && overlay.id === 'pinOverlay') return;

          // Fallback: ancla con compensación de scroll (worker viejo sin soporte de pines)
          const anchored = item.anchor && proxyReady && overlay.id === 'pinOverlay';

          // El recuadro del área solo se muestra cuando el comentario está seleccionado
          if (item.selection && activeFeedbackId === item.id) {
            const rect = document.createElement('div');
            rect.className = 'pin-selection-rect';
            if (anchored && item.anchor.sel) {
              const s = item.anchor.sel;
              rect.style.left = (s.x1 - iframeScroll.x) + 'px';
              rect.style.top = (s.y1 - iframeScroll.y) + 'px';
              rect.style.width = (s.x2 - s.x1) + 'px';
              rect.style.height = (s.y2 - s.y1) + 'px';
            } else {
              rect.style.left = item.selection.x1 + '%';
              rect.style.top = item.selection.y1 + '%';
              rect.style.width = (item.selection.x2 - item.selection.x1) + '%';
              rect.style.height = (item.selection.y2 - item.selection.y1) + '%';
            }
            overlay.appendChild(rect);
          }

          const pin = document.createElement('div');
          pin.className = 'pin' + (item.status === 'resolved' ? ' resolved' : '') + (activeFeedbackId === item.id ? ' active' : '');
          if (anchored) {
            pin.style.left = (item.anchor.x - iframeScroll.x) + 'px';
            pin.style.top = (item.anchor.y - iframeScroll.y) + 'px';
          } else {
            pin.style.left = item.x + '%';
            pin.style.top = item.y + '%';
          }
          pin.textContent = item.id;
          pin.onclick = (e) => { e.stopPropagation(); selectFeedback(item.id); };
          overlay.appendChild(pin);
        });
      });
      updateCount();
    }

    function renderFeedback() {
      const list = document.getElementById('feedbackList');
      const nUrl = normalizeUrl(currentUrl);
      const filtered = feedbackItems.filter(item => {
        if (normalizeUrl(item.url) !== nUrl) return false;
        if (activeFilter === 'open') return item.status === 'open';
        if (activeFilter === 'resolved') return item.status === 'resolved';
        return true;
      });
      if (filtered.length === 0) {
        list.innerHTML = `<div class="empty-state">
          <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M21 15a2 2 0 01-2 2H7l-4 4V5a2 2 0 012-2h14a2 2 0 012 2z"/></svg>
          <p>No feedback yet.<br>Switch to Comment mode and click on the page.</p>
        </div>`;
        return;
      }
      list.innerHTML = filtered.map(item => {
        const replies = (item.replies || []).map(r => `
          <div class="reply-item">
            <span class="reply-author">${escapeHtml(r.author)}</span>
            <span class="reply-text">${escapeHtml(r.text)}</span>
            <span class="reply-time">${formatDate(r.timestamp)}</span>
          </div>
        `).join('');

        return `
        <div class="feedback-card ${item.status === 'resolved' ? 'resolved' : ''} ${activeFeedbackId === item.id ? 'active' : ''}" onclick="selectFeedback(${item.id})">
          <div class="feedback-card-header">
            <div class="feedback-card-number">${item.id}</div>
            <span class="feedback-card-device">${item.device}</span>
            ${item.priority !== 'normal' ? `<span style="font-size:11px;color:${item.priority === 'critical' ? 'var(--danger)' : 'var(--warning)'};">${item.priority}</span>` : ''}
            ${item.selection ? '<span class="feedback-card-selection">Area</span>' : ''}
            <div class="feedback-card-actions">
              <button onclick="event.stopPropagation();toggleResolved(${item.id})" title="${item.status === 'resolved' ? 'Reopen' : 'Resolve'}">${item.status === 'resolved' ? '&#8617;' : '&#10003;'}</button>
              <button onclick="event.stopPropagation();deleteFeedback(${item.id})" title="Delete">&#10005;</button>
            </div>
          </div>
          <div class="feedback-card-comment">${escapeHtml(item.comment)}</div>
          ${item.screenshot ? `<img class="feedback-card-screenshot" src="${item.screenshot}" onclick="event.stopPropagation();showScreenshot(this.src)" alt="Screenshot">` : ''}
          <div class="feedback-card-meta">${formatDate(item.timestamp)} · <span title="${escapeHtml(item.url || '')}">${escapeHtml(pagePath(item.url))}</span></div>
          <div class="reply-thread" onclick="event.stopPropagation()">
            ${replies}
            <div class="reply-form">
              <input type="text" id="reply-input-${item.id}" placeholder="Reply..." onkeydown="if(event.key==='Enter')addReply(${item.id})">
              <button onclick="addReply(${item.id})">Reply</button>
            </div>
          </div>
        </div>
      `}).join('');
      updateCount();
    }

    function selectFeedback(id) {
      const wasSelected = activeFeedbackId === id;
      activeFeedbackId = wasSelected ? null : id;
      renderFeedback();
      renderPins();
      // Al abrir un comentario (no al cerrarlo), llevamos la vista hasta su pin.
      if (!wasSelected) scrollToFeedback(id);
    }

    // Centra la vista en el pin de un comentario: si el sitio está proxificado,
    // pedimos al iframe que haga scroll hasta el elemento anclado (o la
    // coordenada guardada como respaldo). En modo imagen no aplica.
    function scrollToFeedback(id) {
      if (isImageMode) return;
      const item = feedbackItems.find(f => f.id === id);
      if (!item || !item.anchor) return;
      if (!proxyReady) return;
      const iframe = document.getElementById('previewFrame');
      try {
        iframe.contentWindow.postMessage({
          type: 'webreview-scroll-to',
          path: item.anchor.path || null,
          y: typeof item.anchor.y === 'number' ? item.anchor.y : null
        }, '*');
      } catch(e) {}
    }

    function toggleResolved(id) {
      const item = feedbackItems.find(f => f.id === id);
      if (item) {
        item.status = item.status === 'resolved' ? 'open' : 'resolved';
        renderFeedback(); renderPins(); saveState(); updateCommentBadge();
      }
    }

    async function deleteFeedback(id) {
      if (!(await showConfirm('Delete comment #' + id + '?'))) return;
      feedbackItems = feedbackItems.filter(f => f.id !== id);
      if (activeFeedbackId === id) activeFeedbackId = null;
      renumberItems();
      renderFeedback(); renderPins(); saveState(); updateCommentBadge();
    }

    async function clearAllFeedback() {
      if (feedbackItems.length === 0) return;
      if (!(await showConfirm('Delete all feedback for this page?'))) return;
      feedbackItems = []; activeFeedbackId = null; nextId = 1;
      renderFeedback(); renderPins(); saveState(); updateCommentBadge();
    }

    function setFilter(filter) {
      activeFilter = filter;
      document.querySelectorAll('.sidebar-tabs button').forEach(b => b.classList.toggle('active', b.dataset.filter === filter));
      renderFeedback(); renderPins();
    }

    function toggleSidebar() {
      document.getElementById('sidebar').classList.toggle('collapsed');
    }

    function updateCommentBadge() {
      const nUrl = normalizeUrl(currentUrl);
      const currentItems = feedbackItems.filter(f => normalizeUrl(f.url) === nUrl);
      const open = currentItems.filter(f => f.status === 'open').length;
      const badge = document.getElementById('commentBadge');
      if (open > 0) { badge.style.display = 'flex'; badge.textContent = open; }
      else { badge.style.display = 'none'; }
    }

    // Modal de confirmación propio (reemplaza el confirm() nativo del navegador,
    // que se ve poco profesional y no se puede estilizar). Devuelve una Promise<boolean>.
    function showConfirm(message) {
      return new Promise(resolve => {
        const overlay = document.getElementById('confirmOverlay');
        const okBtn = document.getElementById('confirmOkBtn');
        const cancelBtn = document.getElementById('confirmCancelBtn');
        document.getElementById('confirmMessage').textContent = message;
        overlay.classList.remove('is-hidden');

        function cleanup(result) {
          overlay.classList.add('is-hidden');
          okBtn.removeEventListener('click', onOk);
          cancelBtn.removeEventListener('click', onCancel);
          overlay.removeEventListener('click', onOverlayClick);
          resolve(result);
        }
        function onOk() { cleanup(true); }
        function onCancel() { cleanup(false); }
        function onOverlayClick(e) { if (e.target === overlay) cleanup(false); }

        okBtn.addEventListener('click', onOk);
        cancelBtn.addEventListener('click', onCancel);
        overlay.addEventListener('click', onOverlayClick);
      });
    }

    function showScreenshot(src) {
      document.getElementById('modalImage').src = src;
      document.getElementById('screenshotModal').classList.remove('hidden');
    }

    function setStatus(type, msg) {
      document.getElementById('statusDot').className = 'status-dot' + (type === 'error' ? ' error' : '');
      document.getElementById('statusText').textContent = msg;
    }
    function updateCount() {
      const nUrl = normalizeUrl(currentUrl);
      const currentItems = feedbackItems.filter(f => normalizeUrl(f.url) === nUrl);
      const open = currentItems.filter(f => f.status === 'open').length;
      document.getElementById('feedbackCount').textContent = `${open} open / ${currentItems.length} total`;
    }
    function escapeHtml(str) {
      return str.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
    }
    function formatDate(iso) {
      return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    }

    // ---- Migración: fusionar claves viejas (por URL) en claves por dominio ----
    (function migrateOldData() {
      const keysToRemove = [];
      const merged = {}; // origin -> data fusionada
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key.startsWith(STORAGE_KEY + '_') || key.endsWith('_draft')) continue;
        const urlPart = key.slice((STORAGE_KEY + '_').length);
        const origin = siteKey(urlPart);
        let data;
        try { data = JSON.parse(localStorage.getItem(key)); } catch(e) { continue; }
        if (!data) continue;

        const pageUrl = normalizeUrl(urlPart);
        const items = (data.items || []).map(item => ({
          ...item,
          url: normalizeUrl(item.url || pageUrl),
          replies: item.replies || []
        }));

        if (!merged[origin]) {
          merged[origin] = { project: data.project || '', url: origin, items: [], nextId: 1 };
        }
        if (data.project && !merged[origin].project) merged[origin].project = data.project;
        merged[origin].items.push(...items);
        if (key !== STORAGE_KEY + '_' + origin) keysToRemove.push(key);
      }
      Object.keys(merged).forEach(origin => {
        const data = merged[origin];
        // Renumerar ids para evitar duplicados tras la fusión
        data.items.forEach((item, i) => { item.id = i + 1; });
        data.nextId = data.items.length + 1;
        localStorage.setItem(STORAGE_KEY + '_' + origin, JSON.stringify(data));
      });
      keysToRemove.forEach(k => localStorage.removeItem(k));
    })();

    // ---- Init ----
    // El auth listener en onAuthStateChanged maneja la inicialización de proyectos.
    // Aquí solo configuramos lo que no depende del usuario.
    initProxyState();

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { cancelComment(); document.getElementById('screenshotModal').classList.add('hidden'); closeSettings(); }
    });
    document.addEventListener('dragover', (e) => e.preventDefault());
    document.addEventListener('drop', (e) => {
      e.preventDefault();
      const file = e.dataTransfer.files[0];
      if (file && file.type.startsWith('image/')) loadImage({ target: { files: [file] } });
    });
