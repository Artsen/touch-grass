// The app around the field: menu, surface picker, install help, offline status.
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const host = $('field'), menu = $('app-menu');
  const surfaces = window.TouchSurfaces;
  const coarse = matchMedia('(pointer: coarse)');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const standalone = matchMedia('(display-mode: standalone)');
  const minimal = matchMedia('(display-mode: minimal-ui)');
  const appBase = new URL('./', document.baseURI);
  const expectedWorkerURL = new URL('sw.js', appBase).href;
  let field, surface = surfaces.grass, toastTimer, deferredInstall = null, registration = null;
  let refreshing = false, offlineCheck = 0, resizeFrame = 0, installedThisVisit = false;
  let keyboardPoint = null, lastKeyboard = 0;
  let offlineState = { ready: false, failed: false, unsupported: false, insecure: false };
  const inApp = () => standalone.matches || minimal.matches || navigator.standalone === true;
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isAndroid = /Android/i.test(navigator.userAgent);

  function toast(text) {
    clearTimeout(toastTimer); $('toast').textContent = text; $('toast').hidden = false;
    toastTimer = setTimeout(() => { $('toast').hidden = true; }, 3400);
  }
  function dismissWelcome() { $('welcome').classList.add('is-away'); }

  // ---- surfaces ----
  const words = () => surface.words;
  // A link can name a surface (#snow). Otherwise use the last one picked here.
  function wanted() {
    const named = surfaces[location.hash.slice(1)];
    if (named) return named;
    try { return surfaces[localStorage.getItem('touch-surface')] || surfaces.grass; } catch { return surfaces.grass; }
  }
  function dress() {
    for (const [name, color] of Object.entries(surface.theme)) document.documentElement.style.setProperty('--' + name, color);
    document.querySelector('meta[name=theme-color]').content = surface.theme.ground;
    for (const el of document.querySelectorAll('[data-word]')) el.textContent = words()[el.dataset.word];
    $('blurb').innerHTML = words().blurb;
    $('field-help').textContent = words().help + ' This is a visual toy with no score or required task.';
    $('back-button').textContent = 'Back to the ' + surface.name.toLowerCase();
    host.setAttribute('aria-label', 'Interactive ASCII ' + surface.name.toLowerCase());
    for (const button of $('surfaces').children) button.setAttribute('aria-pressed', button.dataset.surface === surface.id);
  }
  function wear(next, remember) {
    if (next !== surface) {
      surface = next; keyboardPoint = null;
      field?.use(surface, { radius: brushRadius() });
      $('welcome').classList.remove('is-away');
    }
    if (remember) {
      try { localStorage.setItem('touch-surface', surface.id); } catch { /* Private windows may refuse. */ }
      try { history.replaceState(null, '', '#' + surface.id); } catch { /* So may some embedded pages. */ }
    }
    dress(); syncDisplay();
  }
  for (const s of Object.values(surfaces)) {
    const button = document.createElement('button'), mark = document.createElement('i');
    button.type = 'button'; button.dataset.surface = s.id;
    mark.textContent = s.words.mark.split(' ')[0]; mark.setAttribute('aria-hidden', 'true');
    button.append(mark, s.name);
    button.addEventListener('click', () => { wear(s, true); menu.close(); host.focus({ preventScroll: true }); });
    $('surfaces').append(button);
  }
  $('surfaces').hidden = Object.keys(surfaces).length < 2;
  window.addEventListener('hashchange', () => { if (surfaces[location.hash.slice(1)]) wear(wanted(), true); });

  function syncDisplay() {
    $('install-button').hidden = inApp() || installedThisVisit;
    $('installed-note').hidden = !(inApp() || installedThisVisit);
    $('install-button').textContent = deferredInstall ? 'Install Touch Grass' : 'Add to your device';
    $('fullscreen-button').hidden = !(document.fullscreenEnabled && document.documentElement.requestFullscreen);
    $('fullscreen-button').textContent = document.fullscreenElement ? 'Exit fullscreen' : 'Enter fullscreen';
    $('gesture-hint').textContent = coarse.matches ? words().drag : words().hover;
    const effectOff = !!field && !field.motionAllowed();
    $('motion-notice').hidden = !effectOff;
    $('tidy-button').textContent = field?.material.tidyLabel || '';
    $('tidy-button').hidden = !field?.material.tidyLabel;
    $('motion-button').hidden = !reduced.matches;
    $('motion-button').textContent = effectOff ? 'Enable the effect' : 'Respect reduced motion';
  }
  function syncOffline() {
    const s = offlineState, offline = !navigator.onLine;
    $('offline-status').classList.toggle('ready', s.ready);
    if (s.insecure) {
      $('offline-status').textContent = 'HTTPS is needed to install.';
      $('status-detail').textContent = 'Open the uploaded app at an https:// address. A local file is only a visual preview.';
    } else if (s.unsupported) {
      $('offline-status').textContent = 'Offline mode is unavailable here.';
      $('status-detail').textContent = 'The app still works while this page is open. Try a current browser in a normal, non-private window.';
    } else if (s.failed) {
      $('offline-status').textContent = 'Offline setup did not finish.';
      $('status-detail').textContent = 'Reconnect and reload. On a new upload, check that sw.js, the manifest, and every icon were uploaded and are publicly accessible.';
    } else if (s.ready) {
      $('offline-status').textContent = offline ? `Offline. The ${surface.name.toLowerCase()} is still here.` : 'Ready to use offline.';
      $('status-detail').textContent = 'This browser has saved the app files. Clearing site data or browser storage eviction removes that offline copy.';
    } else {
      $('offline-status').textContent = 'Preparing offline mode...';
      $('status-detail').textContent = 'Keep this page open until the app files have been saved.';
    }
  }
  function installHelp() {
    $('install-help').hidden = false;
    if (!window.isSecureContext || !/^https?:$/.test(location.protocol)) {
      $('install-instructions').innerHTML = '<p>Upload the whole folder, then open it over <strong>HTTPS</strong>. Installation does not work from a downloaded HTML file.</p>';
    } else if (isIOS) {
      $('install-instructions').innerHTML = '<p>Open this page in <strong>Safari</strong>. Open the <strong>Share</strong> menu, choose <strong>Add to Home Screen</strong>, enable <strong>Open as Web App</strong> if offered, then tap <strong>Add</strong>.</p><p>If the option is missing, check <strong>Edit Actions</strong> at the bottom of the Share menu. After adding it, open the new grass icon while online once to let that app finish saving its offline copy.</p>';
    } else if (isAndroid) {
      $('install-instructions').innerHTML = '<p>Open this page in <strong>Chrome</strong>. Use the browser menu and look for <strong>Install app</strong> or <strong>Add to Home screen</strong>. The wording can vary.</p><p>If this link opened inside another app, open it in your normal browser first. You can keep using the grass without installing.</p>';
    } else {
      $('install-instructions').innerHTML = '<p>In <strong>Chrome or Edge</strong>, look for the install icon in the address bar or the browser\'s app-install menu. In supported <strong>Safari on Mac</strong>, use <strong>File &gt; Add to Dock</strong>.</p><p>The app cannot force an install prompt. A missing button can mean it is already installed, the browser is not offering installation, or setup is still finishing. You can still use it as a website.</p>';
    }
    $('install-help').scrollIntoView({ block: 'nearest', behavior: 'instant' });
  }
  function brushRadius() {
    // On a phone, scale the brush to the shorter side so it stays finger-sized.
    // Each surface's radius is relative to the grass brush, which is 125.
    const { radius } = surface.settings;
    return coarse.matches
      ? radius / 125 * Math.max(60, Math.min(105, Math.min(host.clientWidth, host.clientHeight) * 0.22)) : radius;
  }
  try {
    surface = wanted();
    field = window.touchField = new window.TouchField(host, surface, { radius: brushRadius() });
    field.welcomeVisitors = () => !menu.open;
  } catch (error) {
    $('fatal-error').hidden = false;
    $('fatal-error').textContent = 'The app could not start in this browser. Try reloading in a current browser with JavaScript and canvas enabled.';
    console.error('Touch Grass:', error);
  }

  // Fade the opening title only after real movement, not simply mouse entry.
  let hintPoint = null;
  host.addEventListener('pointerenter', e => { hintPoint = { x: e.clientX, y: e.clientY }; }, { passive: true });
  host.addEventListener('pointerdown', e => {
    hintPoint = { x: e.clientX, y: e.clientY };
    if (field?.material.press && field.motionAllowed()) dismissWelcome();
  }, { passive: true });
  host.addEventListener('pointermove', e => {
    if (e.isPrimary === false || !field?.motionAllowed()) return;
    if (e.pointerType !== 'mouse' && !e.buttons && !e.pressure) return;
    if (hintPoint && Math.hypot(e.clientX - hintPoint.x, e.clientY - hintPoint.y) >= 2) dismissWelcome();
    if (!hintPoint) hintPoint = { x: e.clientX, y: e.clientY };
  }, { passive: true });
  host.addEventListener('pointerleave', () => { hintPoint = null; }, { passive: true });

  // Optional keyboard input; does not introduce a separate animation loop.
  host.addEventListener('keydown', e => {
    const directions = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    const vector = directions[e.key];
    const pressing = (e.key === ' ' || e.key === 'Enter') && !!field?.material.press;
    if (!(vector || pressing) || e.altKey || e.metaKey || e.ctrlKey || !field || menu.open) return;
    e.preventDefault();
    if (!field.motionAllowed()) { toast('Enable the effect in the app menu first.'); return; }
    const now = performance.now();
    if (!keyboardPoint) keyboardPoint = { x: host.clientWidth / 2, y: host.clientHeight / 2 };
    if (pressing) { if (!e.repeat) { field.press(keyboardPoint, now); dismissWelcome(); } return; }
    if (now - lastKeyboard > 250) field.point(keyboardPoint, now - 16.67, 'keyboard', true);
    const step = e.shiftKey ? 50 : 18;
    keyboardPoint = { x: Math.max(0, Math.min(host.clientWidth, keyboardPoint.x + vector[0] * step)),
      y: Math.max(0, Math.min(host.clientHeight, keyboardPoint.y + vector[1] * step)) };
    field.point(keyboardPoint, now, 'keyboard'); lastKeyboard = now; dismissWelcome();
  });

  $('menu-button').addEventListener('click', () => { menu.showModal(); syncDisplay(); syncOffline(); checkOffline(); });
  $('close-menu').addEventListener('click', () => menu.close());
  $('back-button').addEventListener('click', () => { menu.close(); host.focus({ preventScroll: true }); });
  menu.addEventListener('click', e => {
    if (e.target !== menu) return;
    const r = menu.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) menu.close();
  });
  $('tidy-button').addEventListener('click', () => { menu.close(); toast(field.material.tidy()); });
  $('help-button').addEventListener('click', installHelp);
  $('fullscreen-button').addEventListener('click', async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
      menu.close();
    } catch { toast('Fullscreen is not available in this browser window.'); }
    syncDisplay();
  });
  document.addEventListener('fullscreenchange', syncDisplay);
  function enableMotion() {
    field?.set({ respectReducedMotion: false }); syncDisplay();
    toast('Effect enabled for this visit.');
  }
  $('enable-motion').addEventListener('click', enableMotion);
  $('motion-button').addEventListener('click', () => {
    if (!field) return;
    const off = !field.motionAllowed();
    field.set({ respectReducedMotion: !off }); syncDisplay();
    toast(off ? 'Effect enabled for this visit.' : 'Reduced-motion preference restored.');
  });
  window.addEventListener('resize', () => {
    cancelAnimationFrame(resizeFrame);
    resizeFrame = requestAnimationFrame(() => { field?.set({ radius: brushRadius() }); keyboardPoint = null; });
  });
  coarse.addEventListener('change', () => { field?.set({ radius: brushRadius() }); syncDisplay(); });
  reduced.addEventListener('change', syncDisplay);
  standalone.addEventListener('change', syncDisplay);
  minimal.addEventListener('change', syncDisplay);

  // Native prompts are offered only when the browser supplies a real event.
  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault(); deferredInstall = e; syncDisplay();
  });
  window.addEventListener('appinstalled', () => {
    installedThisVisit = true; deferredInstall = null; $('install-button').hidden = true;
    $('installed-note').hidden = false; $('installed-note').textContent = 'Installed. Open the grass icon from your device.';
    toast('Grass acquired.');
  });
  $('install-button').addEventListener('click', async () => {
    if (!deferredInstall) { installHelp(); return; }
    const prompt = deferredInstall; deferredInstall = null;
    try {
      await prompt.prompt();
      const result = await prompt.userChoice;
      if (result.outcome === 'accepted') { menu.close(); toast('Follow the browser prompt to finish installing.'); }
      else installHelp();
    } catch { installHelp(); }
    syncDisplay();
  });

  // Offline status comes from THIS app's worker, not another site's root worker.
  async function checkOffline() {
    const worker = registration?.active;
    if (!worker || worker.scriptURL !== expectedWorkerURL) return;
    const serial = ++offlineCheck;
    try {
      const status = await new Promise((resolve, reject) => {
        const channel = new MessageChannel();
        const timer = setTimeout(() => { channel.port1.close(); reject(new Error('Status timeout')); }, 5000);
        channel.port1.onmessage = e => { clearTimeout(timer); channel.port1.close(); resolve(e.data); };
        worker.postMessage({ type: 'CACHE_STATUS' }, [channel.port2]);
      });
      if (serial !== offlineCheck) return;
      offlineState.ready = status?.complete === true;
      // One source for the release number: the worker that is serving the app.
      $('version').textContent = status?.version ? 'v' + status.version.split('+')[0] : '';
      offlineState.failed = !offlineState.ready;
      syncOffline();
    } catch {
      if (serial !== offlineCheck) return;
      offlineState.ready = false; offlineState.failed = true; syncOffline();
    }
  }
  function showUpdate() {
    // On a first visit the new worker also passes through "waiting", with nothing
    // active before it. That is an install, not an update.
    if (!registration?.waiting || !registration.active) return;
    $('update-button').hidden = false; $('menu-button').classList.add('has-update');
    toast('Fresh grass available. Open the menu to update.');
  }
  $('update-button').addEventListener('click', () => {
    if (!registration?.waiting) return;
    refreshing = true; $('update-button').disabled = true; $('update-button').textContent = 'Updating...';
    registration.waiting.postMessage({ type: 'SKIP_WAITING' });
  });
  async function setupOffline() {
    if (!/^https?:$/.test(location.protocol) || !window.isSecureContext) {
      offlineState.insecure = true; syncOffline(); return;
    }
    if (!('serviceWorker' in navigator)) {
      offlineState.unsupported = true; syncOffline(); return;
    }
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (refreshing) { location.reload(); return; }
      checkOffline();
    });
    try {
      registration = await navigator.serviceWorker.register(expectedWorkerURL, {
        scope: appBase.href, updateViaCache: 'none'
      });
      const watch = worker => {
        if (!worker) return;
        const inspect = () => {
          if (worker.state === 'installed') {
            if (registration.waiting) showUpdate();
          } else if (worker.state === 'activated') checkOffline();
          else if (worker.state === 'redundant' && !registration.active) {
            offlineState.failed = true; syncOffline();
          }
        };
        worker.addEventListener('statechange', inspect); inspect();
      };
      registration.addEventListener('updatefound', () => watch(registration.installing));
      watch(registration.installing); showUpdate();
      await checkOffline();
      // No polling loop. A later visit or foregrounding the app checks again.
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden) { checkOffline(); if (navigator.onLine) registration.update().catch(() => {}); }
      });
    } catch (error) {
      offlineState.failed = true; syncOffline();
      console.warn('Touch Grass offline setup:', error);
    }
  }
  window.addEventListener('online', () => {
    syncOffline();
    if (registration) { checkOffline(); registration.update().catch(() => {}); }
  });
  window.addEventListener('offline', syncOffline);
  window.addEventListener('pageshow', () => { syncDisplay(); checkOffline(); });
  dress(); syncDisplay(); syncOffline(); setupOffline();
})();
