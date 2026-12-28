// Grass bends the way you drag, then stands back up.
(() => {
  'use strict';
  const { clamp, smooth, hash, mix, heading } = window.TouchKit;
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
    blendColors: false, seed: 42
  };

  class Grass {
    constructor(field) {
      this.field = field; this.active = new Set(); this.sweepSerial = 0;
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
          dir: 0, last: -Infinity, value: 0, strength: 0, signature: '',
          contactSweep: -1, contactSession: -1, contactPeak: 0, threshold: 0.24 + at(89) * 0.14
        });
        this._draw(this.baseCtx, cell, false, 0, 1);
      }
      f.ctx.drawImage(this.base, 0, 0);
    }
    _draw(ctx, cell, flat, blend, alpha) {
      if (alpha <= 0.005) return;
      const s = this.field.settings;
      const pool = flat ? POOLS[cell.dir + 1] : 'standing';
      const glyph = flat ? s[pool][Math.floor(cell.random * s[pool].length)] : s.standing[cell.flower];
      const color = flat ? mix(s.palette[cell.color], s.flatPalette[cell.flatColor], blend) : s.palette[cell.color];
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
    sweep(a, b, now) {
      const s = this.field.settings, sweep = ++this.sweepSerial, dir = heading(b.x - a.x, b.y - a.y);
      this.field.near(a, b, s.radius, (cell, distance) => {
        const radial = clamp((1 - distance / s.radius) / 0.82, 0, 1);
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
            this.active.add(cell);
          }
          cell.contactPeak = Math.max(cell.contactPeak, strength);
        }
      });
    }
    step(now, dt) {
      const s = this.field.settings, ctx = this.field.ctx;
      for (const cell of this.active) {
        const target = this._envelope(cell, now);
        if (target < 0.003 && now > cell.last + 10) { this._restore(cell); this.active.delete(cell); continue; }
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
    }
    busy() { return this.active.size > 0; }
    clear() { for (const cell of this.active) this._restore(cell); this.active.clear(); }
  }

  window.TouchSurfaces.grass = {
    id: 'grass', name: 'Grass', settings, Material: Grass,
    theme: {
      ground: '#0b150b', ink: '#e0eacf', quiet: '#a6b697', accent: '#c2dc83', line: '#b4d482',
      panel: '#101c10', raised: '#1b2a17', hover: '#263a20', soft: '#b4c3a7', dim: '#93a488', 'on-accent': '#17200f'
    },
    words: {
      mark: '/\\ | /\\', title: 'touch grass.', tagline: 'stay inside.',
      drag: 'drag a finger. let it grow.', hover: 'move your mouse. let it grow.',
      blurb: 'Someone told you to touch grass.<br>You have technically complied.',
      help: 'Move your mouse or drag one finger to bend the grass. Stop moving and it grows back. With the grass focused, arrow keys brush through it.'
    }
  };
})();
