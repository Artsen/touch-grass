// Snow keeps your tracks, banks up at the edges, and slowly fills back in.
(() => {
  'use strict';
  const { clamp, smooth, hash, noise, ramp } = window.TouchKit;

  // ===== EDIT THE SNOW HERE =====
  const settings = {
    cellWidth: 9, cellHeight: 11, glyphScale: 1.3, fontWeight: 600, background: '#101d2e',
    radius: 52,
    firstPass: 0.2,     // snow left after one pass, from 0 (bare) to 1 (fresh)
    bank: 0.6,          // height of the ridge pushed up beside a track
    holdMs: 5000,       // how long a track stays crisp
    refillMs: 38000,    // roughly how long it takes to fill back in
    flakes: 1,          // falling snow, 0 for none
    seed: 7
  };
  // From bare to banked. Each level mixes a few characters so it reads as texture.
  const LEVELS = [
    [' ', ' ', '.', ' ', ' '], ['.', ' ', '.', ',', ' '], ['.', ':', '.', '-', ','], [':', '+', '-', ':', '='],
    ['+', '*', '=', 'x', 'o'], ['*', '%', 'x', '8', 'o'], ['%', '#', '8', '&', '*'], ['#', '@', '%', '#', '&']
  ];
  const SHADES = 7;
  const COLORS = [
    ['#2b4058', '#3f5a77', '#5f7f9e'], ['#33506d', '#4a6a8a', '#7496b6'], ['#3d5d7d', '#5b7fa1', '#8fb0cc'], ['#4a6c8e', '#7497b6', '#aac6dc'],
    ['#5d80a1', '#8fafc9', '#c6dbea'], ['#7495b3', '#aac5da', '#deebf5'], ['#86a5c1', '#bfd5e6', '#f1f7fc'], ['#9dbad2', '#dbe8f2', '#ffffff']
  ];

  class Snow {
    constructor(field) { this.field = field; this.active = new Set(); this.state = ['depth', 'touched']; this.fall = new Snowfall(field); }
    layout() {
      const f = this.field, s = f.settings, n = f.cells.length;
      this.active.clear(); this.now = performance.now();
      this.depth = new Float32Array(n).fill(1); this.touched = new Float64Array(n).fill(-Infinity);
      this.pass = new Int32Array(n).fill(-1); this.floor = new Float32Array(n);
      this.pick = new Uint8Array(n); this.pace = new Float32Array(n); this.grain = new Float32Array(n);
      this.drift = new Float32Array(n); this.shown = new Int16Array(n).fill(-1);
      const shades = COLORS.map(stops => ramp(stops, SHADES));
      this.looks = LEVELS.map((pool, level) => pool.map(glyph => shades[level].map(color => f.look(glyph, color))));
      for (const { i, row, col, x, y } of f.cells) {
        this.pick[i] = Math.floor(hash(row, col, s.seed, 7) * 5);
        this.pace[i] = 0.6 + hash(row, col, s.seed, 43) * 0.8;
        this.grain[i] = hash(row, col, s.seed, 61) - 0.5;
        // Wind-shaped dunes: the light side of a slow, slanted wave.
        const at = (dx, dy) => noise((x + dx + (y + dy) * 0.7) / 210, (y + dy) / 85, s.seed);
        this.drift[i] = clamp((at(14, 10) - at(-14, -10)) * 3.4, -0.6, 0.6);
      }
      for (const cell of f.cells) this._show(cell);
    }
    carried() {
      for (const cell of this.field.cells) if (Math.abs(this.depth[cell.i] - 1) > 0.004) this.active.add(cell);
      for (const cell of this.active) this._show(cell);
    }
    // Light falls from the top left, so a slope facing it is bright.
    _show(cell) {
      const { depth, field: { columns } } = this, i = cell.i, n = depth.length;
      const rise = (i + 1 < n ? depth[i + 1] : 1) - (i ? depth[i - 1] : 1)
        + (i + columns < n ? depth[i + columns] : 1) - (i >= columns ? depth[i - columns] : 1);
      const d = depth[i], level = clamp(Math.round((d < 1 ? d * 5.6 : 5.6 + (d - 1) * 3) + this.grain[i] * 1.1), 0, 7);
      const light = 0.5 + rise * 0.55 + this.drift[i] * Math.min(1, d) + this.grain[i] * 0.22;
      const shade = clamp(Math.round(light * (SHADES - 1)), 0, SHADES - 1);
      const key = level * SHADES + shade;
      if (key === this.shown[i]) return;
      this.shown[i] = key;
      this.field.paint(cell, this.looks[level][this.pick[i]][shade]);
    }
    press(at, now) { this.sweep(at, { x: at.x + 0.1, y: at.y, session: this.field.session }, now); }
    sweep(a, b, now) {
      const s = this.field.settings, { depth, pass, floor } = this, R = s.radius;
      this.field.near(a, b, R * 1.42, (cell, distance) => {
        const i = cell.i, t = distance / R;
        if (t < 1) {
          // Each separate pass packs the snow further down.
          if (pass[i] !== b.session) { pass[i] = b.session; floor[i] = depth[i] > 0.75 ? s.firstPass : depth[i] * 0.4; }
          const edge = smooth(clamp((t - 0.7 + this.grain[i] * 0.14) / 0.3, 0, 1));
          depth[i] = Math.min(depth[i], floor[i] + (1 - floor[i]) * edge);
        } else if (depth[i] > 0.93) {
          const ridge = 1 - (t - 1) / 0.42;
          depth[i] = Math.max(depth[i], 1 + s.bank * ridge * (0.7 + this.grain[i] * 0.6));
        }
        this.touched[i] = now; this.active.add(cell);
      });
    }
    step(now, dt) {
      const s = this.field.settings, { depth, touched, pace } = this;
      for (const cell of this.active) {
        const i = cell.i;
        if (now - touched[i] > s.holdMs * pace[i]) {
          const by = dt / (s.refillMs * pace[i]) * (depth[i] > 1 ? 0.8 : 1);
          depth[i] = depth[i] > 1 ? Math.max(1, depth[i] - by) : Math.min(1, depth[i] + by);
        }
      }
      for (const cell of this.active) {
        this._show(cell);
        if (depth[cell.i] === 1) this.active.delete(cell);
      }
      this.fall.step(dt, this.active.size > 0);
    }
    busy() { return this.active.size > 0 || this.fall.flakes.length > 0; }
    clear() {
      this.depth.fill(1); this.fall.clear();
      for (const cell of this.active) this._show(cell);
      this.active.clear();
    }
  }

  // Flakes fall only while there is something to fill in, then the air clears
  // and the loop can stop.
  class Snowfall {
    constructor(field) { this.field = field; this.flakes = []; this.due = 0; }
    step(dt, snowing) {
      const f = this.field, { width: w, height: h, dpr } = f, ctx = f.airCtx;
      const most = Math.min(150, w * h / 6500) * f.settings.flakes;
      if (snowing && this.flakes.length < most) {
        this.due += dt * most / 9000;
        while (this.due >= 1) { this.due--; this._add(w); }
      }
      if (!this.flakes.length) return;
      ctx.clearRect(0, 0, f.air.width, f.air.height);
      this.flakes = this.flakes.filter(k => k.y < h + 12);
      for (const k of this.flakes) {
        k.age += dt; k.y += k.speed * dt / 1000;
        const x = k.x + Math.sin(k.age / k.sway + k.phase) * k.drift + k.age * 0.006;
        const size = k.size * dpr, sprite = f.sprite(k.glyph, 'text', '#ffffff');
        ctx.globalAlpha = k.alpha;
        ctx.drawImage(sprite, Math.round((x % (w + 24) - 12) * dpr), Math.round(k.y * dpr), sprite.width * size / dpr, sprite.height * size / dpr);
      }
      ctx.globalAlpha = 1;
    }
    _add(w) {
      const near = Math.random();
      this.flakes.push({
        x: Math.random() * (w + 24), y: -14, age: 0, phase: Math.random() * 6.3, glyph: near > 0.55 ? '*' : near > 0.25 ? '+' : '.',
        size: 0.8 + near * 1.1, alpha: 0.5 + near * 0.5, speed: 26 + near * 48, sway: 700 + Math.random() * 900, drift: 5 + Math.random() * 14
      });
    }
    clear() { this.flakes = []; this.field.airCtx.clearRect(0, 0, this.field.air.width, this.field.air.height); }
  }

  window.TouchSurfaces.snow = {
    id: 'snow', name: 'Snow', settings, Material: Snow,
    theme: {
      ground: '#101d2e', ink: '#eaf2f9', quiet: '#b3c6d8', accent: '#d3e6f5', line: '#a9c8e2',
      panel: '#142338', raised: '#1e3350', hover: '#294466', soft: '#bccddd', dim: '#9db2c7', 'on-accent': '#12233a'
    },
    words: {
      mark: '*.* | *.*', title: 'touch snow.', tagline: 'stay warm.',
      drag: 'drag a finger. let it snow.', hover: 'move your mouse. let it snow.',
      blurb: 'Someone told you to go play in the snow.<br>Your socks are still dry.',
      help: 'Move your mouse or drag one finger to leave tracks in the snow. They fill back in. With the snow focused, arrow keys make tracks and Space makes a dent.'
    }
  };
})();
