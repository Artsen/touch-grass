// Water ripples out from your finger, bounces off the edges and goes flat.
(() => {
  'use strict';
  const { clamp, hash, noise, ramp } = window.TouchKit;

  // ===== EDIT THE WATER HERE =====
  const settings = {
    cellWidth: 9, cellHeight: 11, rowOffset: 0, glyphScale: 1.3, fontWeight: 600, background: '#041820',
    radius: 34,
    speed: 170,     // how fast ripples travel, in pixels per second
    settle: 0.55,   // how quickly they die down
    drop: 2.6,      // height of the splash from a tap
    wake: 1.1,      // depth of the wake behind a moving finger
    seed: 5
  };
  // Trough to crest.
  const TONES = ' ..,--~~==+**%#@';
  const COLORS = ['#0b3a48', '#125566', '#1b7486', '#35a0ae', '#7ad3d8', '#c9f4f3', '#ffffff'];

  class Water {
    constructor(field) { this.field = field; this.state = ['height', 'speed']; this.moving = false; }
    layout() {
      const f = this.field, s = f.settings, n = f.cells.length;
      this.height = new Float32Array(n); this.speed = new Float32Array(n);
      this.calm = new Float32Array(n); this.shown = new Int8Array(n).fill(-1);
      this.moving = false; this.owed = 0;
      const colors = ramp(COLORS, TONES.length);
      this.looks = [...TONES].map((glyph, k) => f.look(glyph, colors[k]));
      // Even flat water has long, lazy bands in it.
      for (const { i, row, col, x, y } of f.cells) {
        this.calm[i] = 2 + noise(x / 120 + y / 300, y / 26, s.seed) * 3.8 + hash(row, col, s.seed, 7) * 1.4;
      }
      this._show();
    }
    carried() { this.moving = this.height.some(h => h !== 0); }
    _show() {
      const { height, calm, shown, looks } = this, { cells, columns: cols } = this.field, top = TONES.length - 1;
      for (let i = 0; i < cells.length; i++) {
        // Lit from the top left: slopes facing the light glint, the far side goes dark.
        const h = height[i], left = i % cols ? height[i - 1] : h, up = i >= cols ? height[i - cols] : h;
        // Soft limits, so faint ripples still show and big ones do not blow out.
        const glint = (h - left + h - up) * 2.6 + h * 0.5;
        const tone = clamp(Math.round(calm[i] + 10.5 * glint / (0.3 + Math.abs(glint))), 0, top);
        if (tone === shown[i]) continue;
        shown[i] = tone; this.field.paint(cells[i], looks[tone]);
      }
    }
    press(at) {
      const s = this.field.settings, R = s.radius * 1.15;
      this.field.near(at, at, R * 2, (cell, distance) => { this.height[cell.i] -= s.drop * Math.exp(-((distance / R) ** 2) * 2.4); });
      this.moving = true;
    }
    sweep(a, b, now) {
      const s = this.field.settings, R = s.radius, length = Math.hypot(b.x - a.x, b.y - a.y);
      // A slow finger barely disturbs the surface. A fast one digs in.
      const push = s.wake * clamp(length / 7, 0.12, 1);
      this.field.near(a, b, R * 1.7, (cell, distance) => {
        const dip = -push * Math.exp(-((distance / R) ** 2) * 3);
        if (dip < this.height[cell.i]) this.height[cell.i] += (dip - this.height[cell.i]) * 0.55;
      });
      this.moving = true;
    }
    // A plain wave equation on the cell grid, in fixed steps so it behaves the
    // same at any frame rate. The edges reflect.
    _advance(dt) {
      const { height: h, speed: v } = this, { settings: s, stepX, stepY, columns: cols } = this.field, n = h.length;
      const kx = s.speed * s.speed / (stepX * stepX) * dt, ky = s.speed * s.speed / (stepY * stepY) * dt, keep = Math.exp(-s.settle * dt);
      for (let i = 0, c = 0; i < n; i++) {
        const at = h[i], l = c ? h[i - 1] : at, r = c < cols - 1 ? h[i + 1] : at, u = i >= cols ? h[i - cols] : at, d = i + cols < n ? h[i + cols] : at;
        // The last term is a little thickness, which stops cell-sized jitter.
        v[i] = (v[i] + (l + r - 2 * at) * kx + (u + d - 2 * at) * ky) * keep;
        if (++c === cols) c = 0;
      }
      let energy = 0;
      for (let i = 0; i < n; i++) { h[i] = (h[i] + v[i] * dt) * (1 - 0.35 * dt); energy = Math.max(energy, Math.abs(h[i]), Math.abs(v[i]) * 0.05); }
      return energy;
    }
    step(now, dt) {
      this.owed = Math.min(0.064, this.owed + dt / 1000);
      let energy = 1;
      while (this.owed >= 1 / 60) { energy = this._advance(1 / 60); this.owed -= 1 / 60; }
      if (energy < 0.01) { this.height.fill(0); this.speed.fill(0); this.moving = false; }
      this._show();
    }
    busy() { return this.moving; }
    clear() { this.height.fill(0); this.speed.fill(0); this.moving = false; this._show(); }
  }

  window.TouchSurfaces.water = {
    id: 'water', name: 'Water', settings, Material: Water,
    theme: {
      ground: '#041820', ink: '#e2f8f8', quiet: '#9fc9cd', accent: '#8be0e2', line: '#79c9cf',
      panel: '#07232d', raised: '#0c3642', hover: '#124857', soft: '#a9d0d3', dim: '#87b1b6', 'on-accent': '#04262b'
    },
    words: {
      mark: '~~~ | ~~~', title: 'touch water.', tagline: 'stay dry.',
      drag: 'tap or drag. let it settle.', hover: 'move or click. let it settle.',
      blurb: 'All of the calm.<br>None of the wet sleeves.',
      help: 'Move your mouse, tap or drag one finger to make ripples. They bounce off the edges and settle. With the water focused, arrow keys make a wake and Space makes a splash.'
    }
  };
})();
