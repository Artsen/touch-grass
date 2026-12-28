/* The field: a grid of ASCII cells you can touch. No dependencies.

   It owns the canvas, the grid, the glyph sprites, pointer input and the
   animation loop. It knows nothing about grass or snow. A surface (see
   surfaces/) supplies the settings, the words, the colors and a Material:

     layout()             draw every cell at rest, after a resize or a switch
     sweep(a, b, now)     a finger moved from a to b
     press(point, now)    a finger landed (optional)
     step(now, dt)        advance and repaint whatever changed
     busy()               false lets the loop stop, so a still field costs nothing
     clear()              put everything back to rest
     state                names of per-cell arrays to carry through a resize (optional)

   A surface can also have a Visitor (see visitors/), something that lives on it:

     arrive(now)          start a visit
     step(now, dt)        move, react to field.pointer, draw on field.airCtx
     busy()               false once it has gone
     clear()              gone at once

   The field asks a visitor in now and then, only while nobody is busy touching
   things, and sleeps in between. */
(() => {
  'use strict';
  const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
  const smooth = x => x * x * (3 - 2 * x);
  const MONO = 'ui-monospace, "Cascadia Mono", "SFMono-Regular", Consolas, "Liberation Mono", "DejaVu Sans Mono", monospace';
  const DEFAULTS = {
    cellWidth: 10, cellHeight: 13, rowOffset: 0.5, glyphFill: 0.94, glyphScale: 1.1, jitter: 0, fontWeight: 500,
    background: '#0b150b', opacity: 1, radius: 125, followMs: 25, seed: 42,
    pressOn: 'down', // or 'tap', for surfaces where a drag must not count as a press
    touchMode: 'drag', respectReducedMotion: true, maxDpr: 2, maxCells: 60000
  };

  // Hash the coordinates, not the drawing order, so a resize never reshuffles
  // cells already on screen. Separate salts avoid stripes.
  function hash(row, col, seed, salt) {
    let n = Math.imul(row + 4096, 374761393) ^ Math.imul(col + 4096, 668265263)
      ^ Math.imul(seed + salt, 1442695041);
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  }
  // Smooth noise from 0 to 1, for drifts, sheen and calm water.
  function noise(x, y, seed) {
    const x0 = Math.floor(x), y0 = Math.floor(y), u = smooth(x - x0), v = smooth(y - y0);
    const top = hash(y0, x0, seed, 5) * (1 - u) + hash(y0, x0 + 1, seed, 5) * u;
    const low = hash(y0 + 1, x0, seed, 5) * (1 - u) + hash(y0 + 1, x0 + 1, seed, 5) * u;
    return top * (1 - v) + low * v;
  }
  function random(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function mix(a, b, n) {
    if (n <= 0) return a;
    if (n >= 1) return b;
    return '#' + [1, 3, 5].map(i => Math.round(
      parseInt(a.slice(i, i + 2), 16) * (1 - n) + parseInt(b.slice(i, i + 2), 16) * n
    ).toString(16).padStart(2, '0')).join('');
  }
  // A blend in eighths. Each distinct color costs a sprite, so surfaces share them.
  const tint = (a, b, n) => mix(a, b, Math.round(clamp(n, 0, 1) * 8) / 8);
  // count colors spread evenly along a list of stops.
  function ramp(stops, count) {
    return Array.from({ length: count }, (_, i) => {
      const at = count < 2 ? 0 : i / (count - 1) * (stops.length - 1), k = Math.min(stops.length - 2, Math.floor(at));
      return mix(stops[k], stops[k + 1], at - k);
    });
  }
  // 0 horizontal, 1 falling (\), 2 vertical, 3 rising (/)
  const heading = (dx, dy) => (Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) + 8) % 4;

  class TouchField {
    constructor(host, surface, options = {}) {
      this.host = host;
      this.cells = []; this.rows = [];
      this.path = []; this.drawPoint = null; this.inputPoint = null; this.session = 0; this.tap = null;
      // Where you are, for anything that might notice you.
      this.pointer = { x: 0, y: 0, moved: -Infinity, pressed: -Infinity, here: false, trail: [] };
      this.welcomeVisitors = () => true;
      this.raf = 0; this.inView = true; this.frameCount = 0; this.lastTime = 0; this.lastDrawMs = 0;
      this.reduced = matchMedia('(prefers-reduced-motion: reduce)');
      this.layer = document.createElement('div');
      this.layer.setAttribute('aria-hidden', 'true');
      Object.assign(this.layer.style, { position: 'absolute', inset: '0', zIndex: '-1', overflow: 'hidden', pointerEvents: 'none' });
      this.canvas = this._canvas(); this.ctx = this.canvas.getContext('2d');
      if (!this.ctx) throw new Error('A 2D canvas is unavailable in this browser.');
      this.air = this._canvas(); this.airCtx = this.air.getContext('2d');
      host.append(this.layer);
      this.atlas = new Map(); this.masks = new Map(); this.figures = new Map();
      this._adopt(surface, options);
      const on = (target, event, fn, more) => target.addEventListener(event, fn, { passive: true, ...more });
      on(host, 'pointerenter', e => this._enter(e));
      on(host, 'pointerdown', e => this._down(e));
      on(host, 'pointermove', e => this._move(e));
      on(host, 'pointerleave', e => { if (e.pointerType === 'mouse' || !host.hasPointerCapture?.(e.pointerId)) { this.pointer.here = false; this._endInput(); } });
      on(host, 'pointerup', () => { if (this.tap) this.press(this.tap, performance.now()); this.tap = null; });
      on(host, 'pointercancel', () => { this.tap = null; this.pointer.here = false; });
      on(host, 'pointerup', e => { if (e.pointerType !== 'mouse') { this.pointer.here = false; this._endInput(); } });
      on(host, 'pointercancel', () => this._endInput());
      on(host, 'lostpointercapture', () => this._endInput());
      on(window, 'blur', () => { this.pointer.here = false; this._endInput(); });
      on(document, 'visibilitychange', () => {
        this._endInput();
        if (document.hidden) this._sleep(); else this._wake();
        this._invite();
      });
      on(window, 'scroll', () => this._endInput(), { capture: true });
      on(window, 'resize', () => this.resize());
      on(this.reduced, 'change', () => { this._clearMotion(); this._wake(); this._invite(true); });
      new ResizeObserver(() => this.resize()).observe(host);
      if ('IntersectionObserver' in window) {
        new IntersectionObserver(entries => {
          this.inView = entries[0].isIntersecting;
          if (!this.inView) { this._endInput(); this._sleep(); } else this._wake();
        }).observe(host);
      }
      this.resize(true);
      document.fonts?.ready.then(() => { if (!this.material.busy()) this.resize(true); });
    }
    _canvas() {
      const canvas = document.createElement('canvas');
      Object.assign(canvas.style, { position: 'absolute', inset: '0', display: 'block', width: '100%', height: '100%' });
      this.layer.append(canvas);
      return canvas;
    }
    _adopt(surface, options) {
      this.surface = surface;
      this.settings = { ...DEFAULTS, ...surface.settings, ...options };
      this.layer.style.background = this.settings.background;
      this.canvas.style.opacity = String(this.settings.opacity);
      this.host.style.touchAction = this.settings.touchMode === 'drag' ? 'pinch-zoom' : 'auto';
      this.material = new surface.Material(this);
      this.visitor = surface.Visitor ? new surface.Visitor(this) : null; this.visits = 0;
      this._invite(true);
    }
    // Swap in another surface on the same canvas.
    use(surface, options = {}) {
      this._clearMotion();
      this._adopt(surface, { respectReducedMotion: this.settings.respectReducedMotion, ...options });
      this.resize(true);
    }
    // Only for settings that do not change the grid: radius, respectReducedMotion.
    set(options) {
      Object.assign(this.settings, options);
      if (!this.motionAllowed()) this._clearMotion();
      this._wake();
      if ('respectReducedMotion' in options) this._invite(true);
    }
    getStats() {
      return {
        surface: this.surface.id, cells: this.cells.length, columns: this.columns, rows: this.rows.length,
        width: this.width, height: this.height, dpr: this.dpr, busy: this.material.busy(), visitor: !!this.visitor?.busy(), running: !!this.raf,
        reducedMotion: !this.motionAllowed(), renderMs: this.lastDrawMs, frames: this.frameCount
      };
    }
    motionAllowed() { return !(this.settings.respectReducedMotion && this.reduced.matches); }

    // ---- input ----
    _coords(e) {
      const r = this.layer.getBoundingClientRect();
      return { x: (e.clientX - r.left) * (this.width / (r.width || 1)), y: (e.clientY - r.top) * (this.height / (r.height || 1)) };
    }
    _eligible(e) { return this.motionAllowed() && e.isPrimary !== false; }
    _enter(e) {
      if (this._eligible(e) && e.pointerType === 'mouse') { this._notice(this._coords(e), performance.now()); this.point(this._coords(e), performance.now(), 'user', true); }
    }
    _down(e) {
      if (!this._eligible(e)) { this._endInput(); return; }
      const at = this._coords(e), now = performance.now();
      this._notice(at, now); this.pointer.pressed = now;
      this.point(at, now, 'user', true);
      if (this.settings.pressOn === 'tap') this.tap = { ...at, now }; else this.press(at, now);
      // Capture only a touch. Mouse hover needs no capture.
      if (e.pointerType !== 'mouse' && this.settings.touchMode === 'drag') {
        try { this.host.setPointerCapture(e.pointerId); } catch { /* The pointer may already be gone. */ }
      }
    }
    _move(e) {
      if (!this._eligible(e)) { this._endInput(); return; }
      if (e.pointerType !== 'mouse' && !e.buttons && !e.pressure) return;
      // Coalesced samples preserve curved strokes at high pointer speed.
      const samples = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
      const events = samples.length ? samples : [e];
      const now = performance.now();
      if (this.tap) {
        const at = this._coords(e);
        if (Math.hypot(at.x - this.tap.x, at.y - this.tap.y) > 9) this.tap = null;
      }
      for (let i = 0; i < events.length; i++) {
        this.point(this._coords(events[i]), now - (events.length - i - 1) * 0.1, 'user');
      }
      this._notice(this._coords(e), now);
    }
    _endInput() { this.inputPoint = null; this.session++; }
    _notice(at, now) {
      const p = this.pointer, far = Math.hypot(at.x - p.x, at.y - p.y);
      if (far < 0.5 && p.here) return;
      if (!p.here) p.trail = [];
      p.trail.push({ t: now, far: p.here ? far : 0 });
      p.x = at.x; p.y = at.y; p.moved = now; p.here = true; this.visits = 0;
    }
    // Pixels per second over the last moment. A single sample is too jittery to
    // tell petting from pouncing.
    pointerSpeed(now) {
      const p = this.pointer; p.trail = p.trail.filter(s => now - s.t < 160);
      return p.trail.reduce((sum, s) => sum + s.far, 0) / 0.16;
    }
    press(at, now) {
      if (!this.material.press || !this.motionAllowed()) return;
      this.material.press(at, now); this._wake();
    }
    point(pos, t, source, start = false) {
      if (source === 'keyboard') this._notice(pos, t);
      const last = this.inputPoint;
      if (start || !last || last.source !== source) {
        this.session++; this.inputPoint = { ...pos, t, source, session: this.session };
        this.path.push(this.inputPoint); this._wake(); return;
      }
      // Input noise filtering is in CSS pixels, NEVER a fraction of brush radius.
      // Retaining the last accepted point also accumulates tiny input movements.
      if (Math.hypot(pos.x - last.x, pos.y - last.y) < 0.2) return;
      if (t - last.t > 80) {
        // A pause is not a very slow stroke. Without this timestamped anchor,
        // interpolation spends most of the delay in the idle gap, so a short
        // movement after a pause appears immediately even with a long delay.
        this.session++;
        this.path.push({ ...last, t: t - 16.67, session: this.session });
      }
      this.inputPoint = { ...pos, t: Math.max(t, last.t + 0.001), source, session: this.session };
      this.path.push(this.inputPoint);
      // Hard bound for a suspended/busy tab. Normally the queue holds only a few samples.
      if (this.path.length > 2048) { this.path.splice(0, this.path.length - 1024); this.drawPoint = null; }
      this._wake();
    }
    _advancePath(now) {
      const cutoff = now - this.settings.followMs;
      while (this.path.length && this.path[0].t <= cutoff) {
        const next = this.path.shift();
        if (this.drawPoint && this.drawPoint.session === next.session) {
          // Use the stroke's actual playback time, not the time a busy browser
          // happened to drain the queue. Backlogged points keep their ages.
          this._sweep(this.drawPoint, next, next.t + this.settings.followMs);
        }
        this.drawPoint = next;
      }
      if (this.drawPoint && this.path.length && this.drawPoint.session === this.path[0].session) {
        const next = this.path[0], prev = this.drawPoint;
        const f = clamp((cutoff - prev.t) / Math.max(0.001, next.t - prev.t), 0, 1);
        if (f > 0) {
          const p = { ...prev, x: prev.x + (next.x - prev.x) * f, y: prev.y + (next.y - prev.y) * f, t: cutoff };
          this._sweep(prev, p, now); this.drawPoint = p;
        }
      }
    }
    _sweep(a, b, now) {
      // point() filters input noise. Interpolation can legitimately make a much
      // smaller step; dropping it loses slow strokes one frame at a time.
      if ((b.x - a.x) ** 2 + (b.y - a.y) ** 2 > 1e-12) this.material.sweep(a, b, now);
    }

    // ---- grid ----
    resize(force = false) {
      const w = this.layer.clientWidth, h = this.layer.clientHeight, s = this.settings;
      const d = Math.max(0.25, Math.min(window.devicePixelRatio || 1, s.maxDpr,
        8192 / Math.max(w, h, 1), Math.sqrt(12000000 / Math.max(1, w * h))));
      if (!force && w === this.width && h === this.height && d === this.dpr) return;
      const before = this.material.state && this.material.laid
        ? { columns: this.columns, rows: this.rows.length, stepX: this.stepX, stepY: this.stepY, arrays: this.material.state.map(k => this.material[k]) } : null;
      this.width = w; this.height = h; this.dpr = d;
      this._sleep(); this.path = []; this.drawPoint = null; this._endInput();
      this.atlas.clear(); this.masks.clear(); this.figures.clear(); this.cells = []; this.rows = [];
      for (const canvas of [this.canvas, this.air]) {
        canvas.width = Math.max(1, Math.ceil(w * d)); canvas.height = Math.max(1, Math.ceil(h * d));
      }
      this.stepX = s.cellWidth; this.stepY = s.cellHeight;
      let cols = Math.ceil(w / this.stepX) + 3, rows = Math.ceil(h / this.stepY) + 2;
      while (cols * rows > s.maxCells) {
        const factor = Math.sqrt(cols * rows / s.maxCells) * 1.005;
        this.stepX *= factor; this.stepY *= factor;
        cols = Math.ceil(w / this.stepX) + 3; rows = Math.ceil(h / this.stepY) + 2;
      }
      this.columns = cols;
      if (!w || !h) return;
      this.spriteW = Math.max(2, Math.ceil(this.stepX * d));
      this.spriteH = Math.max(2, Math.ceil(this.stepY * d));
      for (let row = -1; row < rows - 1; row++) {
        const rowData = { row, offset: ((row & 1) ? s.rowOffset : 0) * this.stepX, cells: [] };
        for (let col = -1; col < cols - 1; col++) {
          const x0 = Math.round((col * this.stepX + rowData.offset) * d);
          const y0 = Math.round(row * this.stepY * d);
          const pw = Math.round(((col + 1) * this.stepX + rowData.offset) * d) - x0;
          const ph = Math.round((row + 1) * this.stepY * d) - y0;
          const jx = Math.round((hash(row, col, s.seed, 79) * 2 - 1) * s.jitter * this.stepX * d);
          const jy = Math.round((hash(row, col, s.seed, 113) * 2 - 1) * s.jitter * this.stepY * d);
          const cell = { i: this.cells.length, row, col, x: (x0 + pw / 2 + jx) / d, y: (y0 + ph / 2 + jy) / d, px: x0, py: y0, pw, ph, jx, jy };
          this.cells.push(cell); rowData.cells.push(cell);
        }
        this.rows.push(rowData);
      }
      this.material.layout(); this.material.laid = true;
      if (before && before.stepX === this.stepX && before.stepY === this.stepY) this._carry(before);
      this._wake();
    }
    // The same row and column is the same spot on screen before and after a
    // resize, so marks survive a phone rotating or its address bar hiding.
    _carry(before) {
      const rows = Math.min(before.rows, this.rows.length), cols = Math.min(before.columns, this.columns);
      this.material.state.forEach((key, k) => {
        const from = before.arrays[k], to = this.material[key];
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) to[r * this.columns + c] = from[r * before.columns + c];
        }
      });
      this.material.carried?.();
    }
    cellAt(x, y) {
      const row = this.rows[Math.floor(y / this.stepY) + 1];
      return row?.cells[Math.floor((x - row.offset) / this.stepX) + 1];
    }
    // The six cells touching each cell (-1 past an edge), for things that spread.
    neighbors() {
      const cols = this.columns, rows = this.rows.length, out = new Int32Array(cols * rows * 6).fill(-1);
      const shifted = this.settings.rowOffset > 0;
      for (let r = 0; r < rows; r++) {
        const lean = !shifted ? 0 : (this.rows[r].row & 1) ? 1 : -1;
        for (let c = 0; c < cols; c++) {
          const at = (r * cols + c) * 6;
          [[r, c - 1], [r, c + 1], [r - 1, c], [r - 1, c + lean], [r + 1, c], [r + 1, c + lean]].forEach(([nr, nc], k) => {
            if (nr >= 0 && nr < rows && nc >= 0 && nc < cols) out[at + k] = nr * cols + nc;
          });
        }
      }
      return out;
    }
    // Call fn(cell, distance) for every cell within reach of the segment a-b.
    near(a, b, reach, fn) {
      const dx = b.x - a.x, dy = b.y - a.y, length2 = dx * dx + dy * dy || 1;
      const r0 = Math.max(0, Math.floor((Math.min(a.y, b.y) - reach) / this.stepY));
      const r1 = Math.min(this.rows.length - 1, Math.floor((Math.max(a.y, b.y) + reach) / this.stepY) + 2);
      const minX = Math.min(a.x, b.x) - reach, maxX = Math.max(a.x, b.x) + reach;
      for (let ri = r0; ri <= r1; ri++) {
        const row = this.rows[ri];
        const c0 = Math.max(0, Math.floor((minX - row.offset) / this.stepX));
        const c1 = Math.min(row.cells.length - 1, Math.floor((maxX - row.offset) / this.stepX) + 2);
        for (let ci = c0; ci <= c1; ci++) {
          const cell = row.cells[ci];
          const u = clamp(((cell.x - a.x) * dx + (cell.y - a.y) * dy) / length2, 0, 1);
          const ex = cell.x - a.x - u * dx, ey = cell.y - a.y - u * dy, dist2 = ex * ex + ey * ey;
          if (dist2 < reach * reach) fn(cell, Math.sqrt(dist2));
        }
      }
    }

    // ---- glyphs ----
    // 'text' keeps a character's real size, so a period stays a dot. The other
    // kinds stretch it to fill the cell, which is what makes the grass dense.
    _mask(glyph, kind) {
      const key = kind + ':' + glyph;
      if (this.masks.has(key)) return this.masks.get(key);
      const s = this.settings;
      const cv = document.createElement('canvas'); cv.width = this.spriteW; cv.height = this.spriteH;
      const c = cv.getContext('2d');
      if (kind === 'text' || kind === 'bloom') {
        const size = cv.height * (kind === 'bloom' ? 1.45 : s.glyphScale);
        c.font = `${kind === 'bloom' ? 800 : s.fontWeight} ${size}px ${MONO}`; c.textAlign = 'center'; c.textBaseline = 'alphabetic';
        c.fillStyle = '#fff'; c.fillText(glyph, cv.width / 2, cv.height / 2 + size * 0.32);
        this.masks.set(key, cv); return cv;
      }
      c.font = `${s.fontWeight} 64px ${MONO}`;
      c.textAlign = 'left'; c.textBaseline = 'alphabetic';
      const m = c.measureText(glyph);
      const left = m.actualBoundingBoxLeft || 0, right = m.actualBoundingBoxRight || m.width || 32;
      const asc = m.actualBoundingBoxAscent || 45, desc = m.actualBoundingBoxDescent || 0;
      const iw = Math.max(1, left + right), ih = Math.max(1, asc + desc);
      const usable = s.glyphFill * (1 - s.jitter * 2);
      const tw = cv.width * usable, th = cv.height * usable;
      let sx = tw / iw, sy = th / ih;
      if (kind === 'standing') {
        // A single upright blade must stay a thin stroke, not become a solid tile.
        if (/^[|¦│┃]+$/u.test(glyph)) sx = Math.min(sx, th / 55);
      } else {
        // Keep horizontal lines thin and vertical strokes narrow. A token such
        // as ||| or /// is squeezed into ONE cell, never allowed to reflow it.
        sy = Math.min(th / ih, th / 55);
        if (kind === 'vertical') sx = Math.min(tw / iw, th / 55);
      }
      c.fillStyle = '#fff';
      c.setTransform(sx, 0, 0, sy, cv.width / 2 - (right - left) * sx / 2, cv.height / 2 + (asc - desc) * sy / 2);
      c.fillText(glyph, 0, 0);
      this.masks.set(key, cv); return cv;
    }
    sprite(glyph, kind, color) {
      const key = kind + '|' + glyph + '|' + color;
      if (this.atlas.has(key)) return this.atlas.get(key);
      if (this.atlas.size > 7000) this.atlas.clear();
      const cv = document.createElement('canvas'); cv.width = this.spriteW; cv.height = this.spriteH;
      const c = cv.getContext('2d'); c.drawImage(this._mask(glyph, kind), 0, 0);
      c.globalCompositeOperation = 'source-in'; c.fillStyle = color; c.fillRect(0, 0, cv.width, cv.height);
      this.atlas.set(key, cv); return cv;
    }
    draw(ctx, cell, sprite, alpha = 1) {
      if (alpha <= 0.005) return;
      ctx.globalAlpha = alpha;
      if (cell.jx || cell.jy) {
        // Clip the shifted sprite to its own cell. Even a one-pixel antialiasing
        // fringe must not accumulate on neighboring cells during crossfades.
        const x = cell.px + cell.jx, y = cell.py + cell.jy;
        const left = Math.max(cell.px, x), top = Math.max(cell.py, y);
        const w = Math.min(cell.px + cell.pw, x + cell.pw) - left;
        const h = Math.min(cell.py + cell.ph, y + cell.ph) - top;
        ctx.drawImage(sprite, (left - x) / cell.pw * sprite.width, (top - y) / cell.ph * sprite.height,
          w / cell.pw * sprite.width, h / cell.ph * sprite.height, left, top, w, h);
      } else ctx.drawImage(sprite, cell.px, cell.py, cell.pw, cell.ph);
      ctx.globalAlpha = 1;
    }
    // A look is a glyph and color already on the background, so replacing a cell
    // is one draw instead of a clear and a draw. Water repaints thousands a frame.
    look(glyph, color) {
      const key = 'look|' + glyph + '|' + color;
      if (this.atlas.has(key)) return this.atlas.get(key);
      if (this.atlas.size > 7000) this.atlas.clear();
      const cv = document.createElement('canvas'); cv.width = this.spriteW; cv.height = this.spriteH;
      const c = cv.getContext('2d', { alpha: false });
      c.fillStyle = this.settings.background; c.fillRect(0, 0, cv.width, cv.height);
      if (glyph !== ' ') c.drawImage(this.sprite(glyph, 'text', color), 0, 0);
      this.atlas.set(key, cv); return cv;
    }
    paint(cell, look) { this.ctx.drawImage(look, cell.px, cell.py, cell.pw, cell.ph); }

    // A small ASCII drawing for the air layer. rows are [text, colors], one color
    // code per character. Lowercase codes also get a solid backing, so the
    // drawing reads as a body in front of a busy field.
    figure(name, rows, palette, size, backing) {
      if (this.figures.has(name)) return this.figures.get(name);
      const d = this.dpr, probe = this.airCtx, font = `800 ${size * d}px ${MONO}`;
      probe.save(); probe.font = font; const wide = probe.measureText('0').width; probe.restore();
      const high = size * d * 0.9, across = Math.max(...rows.map(([text]) => text.length));
      const cv = document.createElement('canvas'); cv.width = Math.ceil(wide * (across + 1)); cv.height = Math.ceil(high * rows.length + high * 0.15);
      const c = cv.getContext('2d'); c.font = font; c.textBaseline = 'alphabetic'; c.textAlign = 'center';
      if (backing) {
        c.fillStyle = backing;
        rows.forEach(([, codes], r) => {
          for (const run of codes.matchAll(/[a-z]+/g)) {
            c.beginPath();
            c.roundRect(wide * (run.index + 0.62), r * high + high * 0.04, wide * (run[0].length - 0.24), high * 1.06, wide * 0.42);
            c.fill();
          }
        });
      }
      rows.forEach(([text, codes], r) => [...text].forEach((glyph, k) => {
        if (glyph === ' ') return;
        c.fillStyle = palette[codes[k]]; c.fillText(glyph, wide * (k + 1), r * high + high * 0.8);
      }));
      const made = { canvas: cv, width: cv.width / d, height: cv.height / d };
      this.figures.set(name, made); return made;
    }

    // ---- visitors ----
    _invite(soon = false) {
      clearTimeout(this.inviting);
      if (!this.visitor || document.hidden || !this.motionAllowed() || this.visitor.busy()) return;
      const [least, most] = soon ? this.settings.firstVisitMs : this.settings.visitGapMs;
      // Someone who left the app open gets fewer and fewer visits.
      const wait = (least + Math.random() * (most - least)) * (soon ? 1 : 1 + Math.min(4, this.visits));
      this.inviting = setTimeout(() => this._welcome(), wait);
    }
    _welcome() {
      if (!this.visitor || document.hidden || !this.motionAllowed() || this.visitor.busy()) return;
      const now = performance.now();
      if (now - this.pointer.moved < 2500 || !this.inView || !this.welcomeVisitors()) {
        this.inviting = setTimeout(() => this._welcome(), 3000); return;
      }
      this.visits++; this.visitor.arrive(now); this._wake();
    }

    // ---- loop ----
    _wake() {
      if (this.raf || !this.width || !this.height || document.hidden || !this.inView || !this.motionAllowed()) return;
      if (this.path.length || this.material.busy() || this.visitor?.busy()) this.raf = requestAnimationFrame(t => this._tick(t));
    }
    _sleep() { cancelAnimationFrame(this.raf); this.raf = 0; this.lastTime = 0; }
    _clearMotion() {
      this._sleep(); this.path = []; this.drawPoint = null; this._endInput();
      this.airCtx.clearRect(0, 0, this.air.width, this.air.height);
      if (this.material.laid) this.material.clear();
      this.visitor?.clear();
    }
    _tick(now) {
      this.raf = 0;
      if (document.hidden || !this.inView || !this.motionAllowed()) return;
      const start = performance.now(), dt = Math.min(64, this.lastTime ? now - this.lastTime : 16.67);
      this.lastTime = now;
      this._advancePath(now);
      if (this.visitor?.busy()) {
        this.visitor.step(now, dt);
        if (!this.visitor.busy()) this._invite();
      }
      this.material.step(now, dt);
      this.frameCount++; this.lastDrawMs = performance.now() - start;
      this._wake();
    }
  }
  window.TouchField = TouchField;
  window.TouchKit = { clamp, smooth, hash, noise, random, mix, tint, ramp, heading };
  window.TouchSurfaces = Object.create(null);
  window.TouchVisitors = Object.create(null);
})();
