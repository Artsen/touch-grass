// Grass bends the way you drag, then stands back up. Sometimes a wildflower
// comes up with it, and the meadow is still there next time.
(() => {
  'use strict';
  const { clamp, smooth, hash, mix, heading } = window.TouchKit;
  const SAVED = 'touch-meadow';
  const POOLS = ['standing', 'horizontal', 'diagonalDown', 'vertical', 'diagonalUp'];

  // ===== EDIT THE GRASS HERE =====
  const settings = {
    cellWidth: 10, cellHeight: 13, rowOffset: 0.5, glyphFill: 0.94, jitter: 0, fontWeight: 500,
    background: '#0b150b', opacity: 0.92,
    palette: ['#8dba59', '#bacd73', '#628c42', '#a0b96b'],
    flatPalette: ['#476836', '#59783b'],
    standing: ['/\\', '|', '||', '^', '\\|/', '/|', '|\\'],
    horizontal: ['===', '---', '___'],
    diagonalDown: ['\\\\', '\\\\\\', '\\'],
    vertical: ['|||', '||', '|'],
    diagonalUp: ['///', '//', '/'],
    radius: 125, pressure: 1, edgeSoftness: 1.2, followMs: 25,
    pressMs: 35, holdMs: 220, recoverMs: 850, recoveryJitter: 0.4,
    transition: 'pop',     // or 'fade'
    overlapMode: 'release', // or 'refresh'
    blendColors: false, seed: 42,
    flowerChance: 0.0011,   // that a blade you bent comes back as a flower, 0 for none
    flowersPerScreen: 40,   // most on a phone-sized field; bigger ones hold more
    firstVisitMs: [14000, 22000], visitGapMs: [30000, 90000]
  };
  // Petals go left, right, then the four diagonals. Without petals it is a small
  // single-character flower.
  const RAYS = ['-', '-', '\\', '/', '/', '\\'], CUPS = ['(', ')', '(', ')', '(', ')'];
  const FLOWERS = [
    { heart: 'o', core: '#ffd94f', petals: RAYS, color: '#fbf7ea' },
    { heart: 'o', core: '#ffe79a', petals: RAYS, color: '#ff9cc6' },
    { heart: '*', core: '#e6dcff', petals: RAYS, color: '#9db4ff' },
    { heart: '*', core: '#ffd7a1', petals: CUPS, color: '#ff7a62' },
    { heart: '*', core: '#ffe14d' }, { heart: '*', core: '#ffb3d1' }, { heart: '*', core: '#c9b2ff' }
  ];

  class Grass {
    constructor(field) {
      this.field = field; this.active = new Set(); this.sweepSerial = [0, 0];
      this.flowers = []; this.changing = []; this.sprouted = -Infinity;
      try {
        for (const [row, col, kind] of JSON.parse(localStorage.getItem(SAVED)) || []) if (FLOWERS[kind]) this.flowers.push({ row, col, kind });
      } catch { /* No saved meadow, or storage is off. */ }
      this.base = document.createElement('canvas'); this.baseCtx = this.base.getContext('2d');
    }
    layout() {
      const f = this.field, s = f.settings;
      this.active.clear();
      this.base.width = f.canvas.width; this.base.height = f.canvas.height;
      for (const cell of f.cells) {
        const at = salt => hash(cell.row, cell.col, s.seed, salt);
        Object.assign(cell, {
          flower: Math.floor(at(7) * s.standing.length), color: Math.floor(at(17) * s.palette.length),
          flatColor: Math.floor(at(97) * s.flatPalette.length), variation: at(43), random: at(61),
          dir: 0, last: -Infinity, value: 0, strength: 0, signature: '', bloom: null, yours: false,
          contactSweep: -1, contactSession: -1, contactPeak: 0, threshold: 0.24 + at(89) * 0.14
        });
      }
      this.changing = [];
      for (const flower of this.flowers) this._dress(flower, 3);
      for (const cell of f.cells) this._draw(this.baseCtx, cell, false, 0, 1);
      f.ctx.drawImage(this.base, 0, 0);
    }

    // ---- wildflowers ----
    // The staggered grid gives every cell six neighbors, which is a flower.
    _parts({ row, col }) {
      const { rows } = this.field, lean = (row & 1) ? 1 : 0, at = (r, c) => rows[r + 1]?.cells[c + 1];
      return [at(row, col), at(row, col - 1), at(row, col + 1), at(row - 1, col + lean - 1), at(row - 1, col + lean), at(row + 1, col + lean - 1), at(row + 1, col + lean)];
    }
    // Stages: 0 nothing, 1 sprout, 2 bud, 3 open.
    _dress(flower, stage) {
      const look = FLOWERS[flower.kind], [heart, ...around] = this._parts(flower), changed = [];
      if (!heart) return changed;
      heart.bloom = stage === 0 ? null : { glyph: stage === 1 ? '.' : stage === 2 ? 'o' : look.heart, color: stage === 3 ? look.core : mix(look.core, '#8dba59', 0.45) };
      changed.push(heart);
      if (look.petals) around.forEach((cell, k) => { if (cell) { cell.bloom = stage === 3 ? { glyph: look.petals[k], color: look.color } : null; changed.push(cell); } });
      return changed;
    }
    _plant(cell, now) {
      const f = this.field, most = f.settings.flowersPerScreen * Math.max(1, Math.sqrt(f.width * f.height / 300000));
      if (now - this.sprouted < 450 || Math.random() < this.flowers.length / most) return;
      const spot = { row: cell.row, col: cell.col };
      if (this._parts(spot).some(part => !part) || this.flowers.some(o => Math.abs(o.row - spot.row) < 4 && Math.abs(o.col - spot.col) < 5)) return;
      const flower = { ...spot, kind: Math.floor(Math.random() * FLOWERS.length) };
      this.sprouted = now; this.flowers.push(flower); this._save();
      this.changing.push({ flower, from: 0, to: 3, age: 0, stage: 0 });
    }
    // A flower's middle in pixels, for anyone who wants to eat it.
    whereIs(flower) { return this._parts(flower)[0]; }
    pick(flower) {
      if (!this.flowers.includes(flower)) return;
      this.flowers = this.flowers.filter(o => o !== flower); this._save();
      this.changing = this.changing.filter(c => c.flower !== flower);
      this.changing.push({ flower, from: 3, to: 0, age: 0, stage: 3 }); this.field._wake();
    }
    _save() {
      try { localStorage.setItem(SAVED, JSON.stringify(this.flowers.map(o => [o.row, o.col, o.kind]))); } catch { /* It lasts for this visit. */ }
    }
    _grow(dt) {
      this.changing = this.changing.filter(c => {
        c.age += dt;
        const steps = Math.min(3, Math.floor(c.age / 260) + 1), stage = c.from + Math.sign(c.to - c.from) * steps;
        if (stage !== c.stage) {
          c.stage = stage;
          for (const cell of this._dress(c.flower, stage)) {
            this.baseCtx.clearRect(cell.px, cell.py, cell.pw, cell.ph); this._draw(this.baseCtx, cell, false, 0, 1);
            if (this.active.has(cell)) cell.signature = ''; else this._restore(cell);
          }
        }
        return c.stage !== c.to;
      });
    }
    // The menu's way to start over.
    get tidyLabel() { return this.flowers.length ? 'Mow the lawn' : ''; }
    tidy() {
      const all = this.flowers; this.flowers = []; this._save(); this.changing = [];
      for (const flower of all) this.changing.push({ flower, from: 3, to: 0, age: -Math.random() * 500, stage: 3 });
      this.field._wake(); return 'Fresh cut. Smells great.';
    }

    _draw(ctx, cell, flat, blend, alpha) {
      if (alpha <= 0.005) return;
      const s = this.field.settings;
      const pool = flat ? POOLS[cell.dir + 1] : 'standing';
      if (cell.bloom && !flat) { this.field.draw(ctx, cell, this.field.sprite(cell.bloom.glyph, 'bloom', cell.bloom.color), alpha); return; }
      const glyph = flat ? s[pool][Math.floor(cell.random * s[pool].length)] : s.standing[cell.flower];
      const color = cell.bloom ? mix(cell.bloom.color, s.background, 0.3) : flat ? mix(s.palette[cell.color], s.flatPalette[cell.flatColor], blend) : s.palette[cell.color];
      this.field.draw(ctx, cell, this.field.sprite(glyph, pool, color), alpha);
    }
    _restore(cell) {
      const { px, py, pw, ph } = cell, ctx = this.field.ctx;
      ctx.clearRect(px, py, pw, ph);
      ctx.drawImage(this.base, px, py, pw, ph, px, py, pw, ph);
      cell.signature = ''; cell.value = 0;
    }
    _envelope(cell, now) {
      const s = this.field.settings;
      const factor = 1 + (cell.variation * 2 - 1) * s.recoveryJitter;
      const since = now - cell.last - s.holdMs * factor;
      return cell.strength * (1 - smooth(clamp(since / (s.recoverMs * factor), 0, 1)));
    }
    // Anything can push through the grass. lane 0 is you, lane 1 is a visitor.
    sweep(a, b, now, radius = this.field.settings.radius, lane = 0) {
      const s = this.field.settings, sweep = ++this.sweepSerial[lane], dir = heading(b.x - a.x, b.y - a.y);
      this.field.near(a, b, radius, (cell, distance) => {
        const radial = clamp((1 - distance / radius) / 0.82, 0, 1);
        const strength = Math.pow(smooth(radial), s.edgeSoftness) * s.pressure;
        if (strength < 0.012) return;
        const sameContact = cell.contactSweep === sweep - 1 && cell.contactSession === b.session;
        if (!sameContact) cell.contactPeak = 0;
        cell.contactSweep = sweep; cell.contactSession = b.session;
        // In release mode, age each plant from its strongest push, not from
        // every overlapping stamp. Otherwise a wide brush keeps rewriting
        // the same timers until the cursor travels beyond its own footprint.
        // A fresh pass (or a new stroke after a pause) can press it again.
        if (s.overlapMode === 'refresh' || !sameContact || strength > cell.contactPeak + 0.012) {
          const current = this._envelope(cell, now);
          // Weak edges must not pin an old, fully flattened patch.
          if (strength >= current * 0.72 || !this.active.has(cell)) {
            cell.dir = dir; cell.strength = Math.max(strength, current * 0.9); cell.last = now;
            this.active.add(cell); cell.yours = !lane;
          }
          cell.contactPeak = Math.max(cell.contactPeak, strength);
        }
      });
    }
    step(now, dt) {
      const s = this.field.settings, ctx = this.field.ctx;
      for (const cell of this.active) {
        const target = this._envelope(cell, now);
        if (target < 0.003 && now > cell.last + 10) {
          this._restore(cell); this.active.delete(cell);
          if (cell.yours && !cell.bloom && Math.random() < s.flowerChance) this._plant(cell, now);
          continue;
        }
        cell.value = target > cell.value && s.pressMs > 0
          ? cell.value + (target - cell.value) * (1 - Math.exp(-dt / s.pressMs)) : target;
        const flat = cell.value > cell.threshold;
        const blend = s.blendColors ? Math.round(clamp(cell.value * 1.35, 0, 1) * 12) / 12 : 1;
        const alpha = s.transition === 'fade' ? Math.round(smooth(clamp(cell.value * 1.5, 0, 1)) * 20) / 20 : (flat ? 1 : 0);
        const signature = cell.dir + ':' + blend + ':' + alpha;
        if (signature === cell.signature) continue;
        cell.signature = signature;
        ctx.clearRect(cell.px, cell.py, cell.pw, cell.ph);
        if (alpha < 1) this._draw(ctx, cell, false, 0, 1 - alpha);
        if (alpha > 0) this._draw(ctx, cell, true, blend, alpha);
      }
      if (this.changing.length) this._grow(dt);
    }
    busy() { return this.active.size > 0 || this.changing.length > 0; }
    clear() { for (const cell of this.active) this._restore(cell); this.active.clear(); }
  }

  window.TouchSurfaces.grass = {
    id: 'grass', name: 'Grass', settings, Material: Grass, Visitor: window.TouchVisitors.rabbit,
    theme: {
      ground: '#0b150b', ink: '#e0eacf', quiet: '#a6b697', accent: '#c2dc83', line: '#b4d482',
      panel: '#101c10', raised: '#1b2a17', hover: '#263a20', soft: '#b4c3a7', dim: '#93a488', 'on-accent': '#17200f'
    },
    words: {
      mark: '/\\ | /\\', title: 'touch grass.', tagline: 'stay inside.',
      drag: 'drag a finger. let it grow.', hover: 'move your mouse. let it grow.',
      blurb: 'Someone told you to touch grass.<br>You have technically complied.',
      help: 'Move your mouse or drag one finger to bend the grass. Stop moving and it grows back. With the grass focused, arrow keys brush through it. Wildflowers sometimes grow where you have been, and now and then a rabbit visits. Hold still and it may come closer.'
    }
  };
})();
