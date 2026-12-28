// Ice takes scratches, cracks where you tap it, and gives way if you push it.
(() => {
  'use strict';
  const { clamp, hash, noise, tint, heading } = window.TouchKit;

  // ===== EDIT THE ICE HERE =====
  const settings = {
    cellWidth: 9, cellHeight: 11, glyphScale: 1.3, fontWeight: 600, background: '#0b2331',
    radius: 60,           // size of the hole when it gives way
    pressOn: 'tap',
    cracks: 7,            // cracks from one tap
    reach: 190,           // how far they run, in pixels
    crackSpeed: 1500,     // pixels per second
    crackMs: 24000,       // how long a crack takes to heal
    scratchMs: 9000,      // how long a skate mark lasts
    weakMs: 16000,        // how long a tapped spot stays weak
    holdMs: 3000,         // how long a hole stays open
    freezeMs: 2300,       // time for ice to creep from one cell to the next
    seed: 23
  };
  const STROKE = ['-', '\\', '|', '/'];
  const FADES = 6;
  const SCRATCH = 1, CRACK = 2;

  class Ice {
    constructor(field) { this.field = field; this.active = new Set(); this.tips = []; this.state = ['mark', 'kind', 'way', 'open', 'weak', 'touched']; }
    layout() {
      const f = this.field, s = f.settings, n = f.cells.length;
      this.active.clear(); this.tips = []; this.slid = 0; this.clock = 0;
      this.mark = new Float32Array(n); this.kind = new Uint8Array(n); this.way = new Uint8Array(n);
      this.open = new Float32Array(n); this.weak = new Float32Array(n); this.touched = new Float64Array(n).fill(-Infinity);
      this.pace = new Float32Array(n); this.grain = new Float32Array(n); this.owner = new Int32Array(n);
      this.shown = new Array(n).fill('?'); this.around = f.neighbors(); this.serial = 0;
      this.rest = f.cells.map(({ i, row, col, x, y }) => {
        const r = hash(row, col, s.seed, 7); this.grain[i] = r; this.pace[i] = 0.6 + hash(row, col, s.seed, 43) * 0.8;
        // Broad diagonal reflections, cloudy patches and a few trapped bubbles.
        const band = Math.sin((x + y * 1.15) / 74 + noise(x / 120, y / 120, s.seed) * 5), cloud = noise(x / 62, y / 48, s.seed + 1);
        const shine = clamp(band * 0.6 + cloud * 0.75 - 0.12, 0, 1);
        if (hash(row, col, s.seed, 61) > 0.993) return f.look(r > 0.5 ? 'O' : 'o', '#8fc6da');
        const glyph = shine > 0.62 ? '/=/-%/'[Math.floor(r * 6)] : shine > 0.36 ? "-/':-."[Math.floor(r * 6)] : shine > 0.16 ? " .' -."[Math.floor(r * 6)] : r > 0.8 ? '.' : ' ';
        return f.look(glyph, tint('#2b5b70', '#8ecbdc', shine));
      });
      for (const cell of f.cells) this._show(cell, 0);
    }
    carried() {
      for (const cell of this.field.cells) {
        const i = cell.i;
        if (this.mark[i] > 0 || this.open[i] > 0 || this.weak[i] > 0) { this.active.add(cell); this._show(cell, 0); }
      }
    }
    _show(cell, now) {
      const i = cell.i, f = this.field, open = this.open[i], r = this.grain[i];
      let key = '', look = null;
      if (open > 0.5) {
        // Black water, just barely moving.
        const lap = Math.floor(now / 520 + r * 9) % 4;
        key = 'w' + lap; if (key !== this.shown[i]) look = f.look('~ -.'[lap], ['#2f8296', '#1b5a6b', '#24697b', '#1b5a6b'][lap]);
      } else if (open > 0.12) {
        const step = Math.ceil(open * 6);
        key = 's' + step; if (key !== this.shown[i]) look = f.look('%:#*'[Math.floor(r * 4)], tint('#9fd6e6', '#ffffff', step / 3));
      } else if (this.mark[i] > 0) {
        const fade = Math.ceil(this.mark[i] * FADES), crack = this.kind[i] === CRACK;
        key = this.kind[i] + ':' + this.way[i] + ':' + fade;
        if (key !== this.shown[i]) {
          const glyph = this.way[i] < 4 ? STROKE[this.way[i]] : '*x#%'[Math.floor(r * 4)];
          look = f.look(glyph, tint('#3d7389', crack ? '#ffffff' : '#c5e6f0', fade / FADES));
        }
      } else if (this.shown[i] !== '') look = this.rest[i];
      if (key === this.shown[i]) return;
      this.shown[i] = key; f.paint(cell, look);
    }
    _mark(cell, kind, way, owner) {
      const i = cell.i;
      if (this.open[i] > 0.12 || (kind === SCRATCH && this.kind[i] === CRACK && this.mark[i] > 0.35)) return;
      this.mark[i] = 1; this.kind[i] = kind; this.way[i] = way; this.owner[i] = owner; this.active.add(cell);
    }
    _burst(at, count, reach) {
      const owner = ++this.serial, turn = Math.random() * 6.3;
      for (let k = 0; k < count; k++) {
        this.tips.push({
          x: at.x, y: at.y, angle: turn + (k + (Math.random() - 0.5) * 0.7) / count * Math.PI * 2,
          left: reach * (0.55 + Math.random() * 0.75), ran: 0, turnAt: 10, owner
        });
      }
    }
    press(at, now) {
      const s = this.field.settings, cell = this.field.cellAt(at.x, at.y); if (!cell) return;
      // On a phone the brush is smaller, so shrink the cracks to match.
      const scale = clamp(s.radius / 60, 0.7, 1.2);
      if (this.open[cell.i] > 0.4) return;
      if (this.weak[cell.i] > 0.25) { this._break(at, now); this._burst(at, s.cracks, s.reach * scale * 1.15); return; }
      this.field.near(at, at, s.radius, (c, distance) => {
        this.weak[c.i] = Math.max(this.weak[c.i], 1 - distance / s.radius * 0.5); this.active.add(c);
        if (distance < 11) this._mark(c, CRACK, 4, 0);
      });
      this._burst(at, s.cracks, s.reach * scale);
    }
    _break(at, now) {
      const R = this.field.settings.radius, salt = Math.random() * 99;
      this.field.near(at, at, R * 1.45, (c, distance) => {
        const angle = Math.atan2(c.y - at.y, c.x - at.x), jag = 0.78 + noise(Math.cos(angle) * 2.2 + salt, Math.sin(angle) * 2.2 + salt, 3) * 0.55;
        const inside = R * jag - distance;
        if (inside > 0) { this.open[c.i] = 1; this.mark[c.i] = 0; } else if (inside > -9) this.open[c.i] = Math.max(this.open[c.i], 0.42);
        if (inside > -9) { this.weak[c.i] = 0; this.touched[c.i] = now; this.active.add(c); }
      });
    }
    sweep(a, b, now) {
      const f = this.field, way = heading(b.x - a.x, b.y - a.y), length = Math.hypot(b.x - a.x, b.y - a.y);
      for (let at = 0; at <= length; at += 4) {
        const cell = f.cellAt(a.x + (b.x - a.x) * at / (length || 1), a.y + (b.y - a.y) * at / (length || 1));
        if (cell) this._mark(cell, SCRATCH, way, 0);
      }
      // Every so often a skate catches and a hairline runs off to the side.
      this.slid += length;
      if (this.slid > 210) {
        this.slid = Math.random() * 90;
        this.tips.push({
          x: b.x, y: b.y, angle: Math.atan2(b.y - a.y, b.x - a.x) + (Math.random() < 0.5 ? 1 : -1) * (0.6 + Math.random() * 0.6),
          left: 35 + Math.random() * 60, ran: 0, turnAt: 12, owner: ++this.serial
        });
      }
    }
    // Cracks run, zigzag, branch, and stop where they meet an older crack.
    // That last rule is what makes real ice break into plates.
    _run(dt) {
      const f = this.field, go = f.settings.crackSpeed * dt / 1000, born = [];
      this.tips = this.tips.filter(t => {
        for (let went = 0; went < go; went += 4) {
          t.x += Math.cos(t.angle) * 4; t.y += Math.sin(t.angle) * 4; t.ran += 4; t.left -= 4;
          const cell = f.cellAt(t.x, t.y);
          if (!cell || t.left <= 0 || this.open[cell.i] > 0.5) return false;
          const i = cell.i;
          if (t.ran > 14 && this.kind[i] === CRACK && this.mark[i] > 0.3 && this.owner[i] !== t.owner && this.owner[i]) return false;
          this._mark(cell, CRACK, heading(Math.cos(t.angle), Math.sin(t.angle)), t.owner);
          if (t.ran > t.turnAt) {
            t.turnAt += 12 + Math.random() * 22; t.angle += (Math.random() - 0.5) * 0.95;
            if (Math.random() < 0.3 && t.left > 34 && this.tips.length + born.length < 90) {
              born.push({ ...t, angle: t.angle + (Math.random() < 0.5 ? 1 : -1) * (0.6 + Math.random() * 0.6), left: t.left * 0.6, turnAt: t.ran + 14 });
            }
          }
        }
        return true;
      }).concat(born);
    }
    step(now, dt) {
      const s = this.field.settings, { mark, kind, open, weak, touched, pace, around } = this;
      if (this.tips.length) this._run(dt);
      for (const cell of this.active) {
        const i = cell.i;
        if (mark[i] > 0) mark[i] = Math.max(0, mark[i] - dt / ((kind[i] === CRACK ? s.crackMs : s.scratchMs) * pace[i]));
        if (weak[i] > 0) weak[i] = Math.max(0, weak[i] - dt / s.weakMs);
        if (open[i] > 0 && now - touched[i] > s.holdMs) {
          let near = 0, count = 0;
          for (let k = i * 6; k < i * 6 + 6; k++) if (around[k] >= 0) { near += 1 - open[around[k]]; count++; }
          near = count ? near / count : 1;
          open[i] = Math.max(0, open[i] - dt / (s.freezeMs * pace[i]) * (0.004 + near * near * 0.9));
        }
        this._show(cell, now);
        if (!mark[i] && !weak[i] && !open[i]) this.active.delete(cell);
      }
    }
    busy() { return this.active.size > 0 || this.tips.length > 0; }
    clear() {
      this.tips = []; this.mark.fill(0); this.open.fill(0); this.weak.fill(0);
      for (const cell of this.active) this._show(cell, 0);
      this.active.clear();
    }
  }

  window.TouchSurfaces.ice = {
    id: 'ice', name: 'Ice', settings, Material: Ice,
    theme: {
      ground: '#0b2331', ink: '#e8f7fb', quiet: '#a8cbd8', accent: '#aee6f4', line: '#8fcadb',
      panel: '#0f2c3c', raised: '#163d51', hover: '#1f4f67', soft: '#b3d2de', dim: '#90b4c3', 'on-accent': '#08293a'
    },
    words: {
      mark: '/_\\ | /_\\', title: 'touch ice.', tagline: 'stay upright.',
      drag: 'drag to skate. tap at your own risk.', hover: 'move to skate. click at your own risk.',
      blurb: 'It is probably thick enough.<br>Do not tap the same spot twice.',
      help: 'Move your mouse or drag one finger to scratch the ice. Tap or click to crack it, and tap a cracked spot again to break through. It freezes over again. With the ice focused, arrow keys skate and Space taps.'
    }
  };
})();
