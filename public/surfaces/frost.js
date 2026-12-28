// A frosted window. Wipe it to see the night outside; the ferns creep back.
(() => {
  'use strict';
  const { clamp, smooth, hash, noise, random, tint, heading } = window.TouchKit;

  // ===== EDIT THE FROST HERE =====
  const settings = {
    cellWidth: 9, cellHeight: 11, glyphScale: 1.25, fontWeight: 600, background: '#0a1422',
    radius: 56,
    holdMs: 5000,    // how long the glass stays clear
    spreadMs: 2100,  // time for frost to creep from one cell to the next
    drips: 5,        // most drops running down the glass at once
    seed: 11
  };
  const STEPS = 5; // shades between clear glass and full frost
  const STROKE = ['-', '\\', '|', '/'];

  class Frost {
    constructor(field) { this.field = field; this.active = new Set(); this.state = ['ice', 'touched']; this.drips = []; }
    layout() {
      const f = this.field, s = f.settings, n = f.cells.length;
      this.active.clear(); this.drips = []; this.travel = 0;
      this.ice = new Float32Array(n).fill(1); this.touched = new Float64Array(n).fill(-Infinity);
      this.edge = new Float32Array(n); this.pace = new Float32Array(n); this.shown = new Int8Array(n).fill(-1);
      this.around = f.neighbors();
      this.outside = this._scene(); this.crystal = this._ferns();
      for (const { i, row, col } of f.cells) {
        this.edge[i] = 0.32 + hash(row, col, s.seed, 7) * 0.4;
        this.pace[i] = (0.6 + hash(row, col, s.seed, 43) * 0.9) * (this.crystal[i].fern ? 0.5 : 1.15);
      }
      for (const cell of f.cells) this._show(cell);
    }
    carried() {
      for (const cell of this.field.cells) if (this.ice[cell.i] < 1) { this.active.add(cell); this._show(cell); }
    }
    _show(cell) {
      const i = cell.i, ice = this.ice[i], frosted = ice > this.edge[i];
      const step = Math.round(clamp(frosted ? (ice - this.edge[i]) / (1 - this.edge[i]) : ice / this.edge[i], 0, 1) * (STEPS - 1));
      const key = (frosted ? STEPS : 0) + step;
      if (key === this.shown[i]) return;
      this.shown[i] = key;
      const { glyph, color } = frosted ? this.crystal[i] : this.outside[i];
      const haze = frosted ? 0.45 * (1 - step / (STEPS - 1)) : 0.6 * step / (STEPS - 1);
      this.field.paint(cell, this.field.look(glyph, tint(color, frosted ? '#1b3047' : '#2c4560', haze)));
    }
    press(at, now) { this.sweep(at, { x: at.x + 0.1, y: at.y, session: this.field.session }, now); }
    sweep(a, b, now) {
      const s = this.field.settings, R = s.radius;
      this.field.near(a, b, R, (cell, distance) => {
        const i = cell.i, clear = smooth(clamp((distance / R - 0.66) / 0.34, 0, 1));
        if (clear < this.ice[i]) this.ice[i] = clear;
        this.touched[i] = now; this.active.add(cell);
      });
      // Meltwater gathers at the bottom of a wipe and now and then runs.
      this.travel += Math.hypot(b.x - a.x, b.y - a.y);
      if (this.travel > 130 && this.drips.length < s.drips) {
        this.travel = Math.random() * 50;
        this.drips.push({ x: b.x + (Math.random() - 0.5) * R, y: b.y + R * 0.7, left: 60 + Math.random() * 190, speed: 30 + Math.random() * 50, wait: 200 + Math.random() * 900 });
      }
    }
    _run(now, dt) {
      const f = this.field;
      this.drips = this.drips.filter(d => {
        if ((d.wait -= dt) > 0) return true;
        // Drops stick, then slip.
        const go = d.speed * (0.35 + 1.3 * noise(d.y / 26, d.x, 3)) * dt / 1000;
        d.y += go; d.left -= go;
        const cell = f.cellAt(d.x, d.y);
        if (cell && cell !== d.at) {
          if (d.at) { this.shown[d.at.i] = -1; this._show(d.at); }
          this.ice[cell.i] = 0; this.touched[cell.i] = now; this.active.add(cell); d.at = cell;
          this.shown[cell.i] = -1; f.paint(cell, f.look('o', '#d8f0ff'));
        }
        if (cell && d.left > 0) return true;
        if (d.at) { this.shown[d.at.i] = -1; this._show(d.at); }
        return false;
      });
    }
    step(now, dt) {
      const s = this.field.settings, { ice, touched, pace, around } = this;
      const drop = new Set(this.drips.map(d => d.at));
      for (const cell of this.active) {
        const i = cell.i;
        if (now - touched[i] > s.holdMs) {
          // Frost grows out of frost, so a clear patch closes from its edges.
          let near = 0, count = 0;
          for (let k = i * 6; k < i * 6 + 6; k++) if (around[k] >= 0) { near += ice[around[k]]; count++; }
          near = count ? near / count : 1;
          ice[i] = Math.min(1, ice[i] + dt / (s.spreadMs * pace[i]) * (0.004 + near * near * 0.9));
        }
        if (!drop.has(cell)) this._show(cell);
        if (ice[i] === 1) this.active.delete(cell);
      }
      if (this.drips.length) this._run(now, dt);
    }
    busy() { return this.active.size > 0 || this.drips.length > 0; }
    clear() {
      this.ice.fill(1); this.drips = [];
      for (const cell of this.active) { this.shown[cell.i] = -1; this._show(cell); }
      this.active.clear();
    }

    // Ferns grow in from the frame, with a few loose stars between them.
    _ferns() {
      const f = this.field, s = f.settings, rand = random(s.seed), { width: w, height: h } = f;
      const out = f.cells.map(({ row, col, x, y }) => {
        const thick = noise(x / 80, y / 70, s.seed) * 0.8 + hash(row, col, s.seed, 61) * 0.35;
        const at = clamp(Math.floor(thick * 8), 0, 7);
        return { glyph: '.:::+x*%'[at], color: tint('#24425c', '#628aa8', thick), fern: false };
      });
      const mark = (x, y, angle, bright, tip) => {
        const cell = f.cellAt(x, y); if (!cell) return;
        const at = out[cell.i]; if (at.fern && at.bright >= bright) return;
        out[cell.i] = { glyph: tip ? '*' : STROKE[heading(Math.cos(angle), Math.sin(angle))], color: tint('#5f8fb0', '#ffffff', bright), fern: true, bright };
      };
      // A stem with paired side branches that shorten toward the tip.
      const line = (x, y, angle, length, from, to) => {
        for (let at = 0; at <= length; at += 4) {
          mark(x, y, angle, from + (to - from) * at / length, false);
          x += Math.cos(angle) * 4; y += Math.sin(angle) * 4;
        }
      };
      const grow = (x, y, angle, length, bright) => {
        const bend = (rand() - 0.5) * 0.008, gap = 25 + rand() * 7; let next = 12;
        for (let at = 0; at < length; at += 4) {
          mark(x, y, angle, bright, at + 4 >= length);
          if (at > next && length - at > 16) {
            next += gap;
            for (const side of [-1, 1]) line(x, y, angle + side * 0.95, (length - at) * 0.36 + 6, bright * 0.72, bright * 0.12);
          }
          x += Math.cos(angle) * 4; y += Math.sin(angle) * 4; angle += bend * 4;
        }
      };
      const around = 2 * (w + h), count = Math.round(around / 170);
      for (let k = 0; k < count; k++) {
        let at = (k + rand() * 0.7) / count * around, x, y, inward;
        if (at < w) { x = at; y = 0; inward = Math.PI / 2; } else if ((at -= w) < h) { x = w; y = at; inward = Math.PI; }
        else if ((at -= h) < w) { x = w - at; y = h; inward = -Math.PI / 2; } else { x = 0; y = h - (at - w); inward = 0; }
        grow(x, y, inward + (rand() - 0.5) * 1.2, clamp(Math.min(w, h) * (0.35 + rand() * 0.4), 110, 420), 0.75 + rand() * 0.25);
      }
      for (let k = Math.round(w * h / 60000); k > 0; k--) {
        const x = w * (0.15 + rand() * 0.7), y = h * (0.15 + rand() * 0.7), turn = rand() * 3, size = 18 + rand() * 30;
        for (let arm = 0; arm < 6; arm++) line(x, y, turn + arm * Math.PI / 3, size, 1, 0.35);
        mark(x, y, 0, 1.01, true);
      }
      return out;
    }

    // The night outside: moon, hills, pines and somebody else's warm house.
    _scene() {
      const f = this.field, s = f.settings, rand = random(s.seed + 5), { width: w, height: h } = f;
      const ground = x => h * 0.75 + Math.sin(x / 130) * h * 0.018 + Math.sin(x / 47 + 2) * 4;
      const hill = x => h * 0.6 - noise(x / 170, 3, s.seed) * h * 0.16 - noise(x / 40, 9, s.seed) * 10;
      const moon = { x: w * 0.76, y: h * 0.17, r: clamp(Math.min(w, h) * 0.105, 34, 64) };
      const pines = [], houses = [];
      for (let k = 0, m = Math.max(1, Math.round(w / 520)); k < m; k++) houses.push({ x: w * (k + 0.33) / m, w: 118, h: 58, roof: 44 });
      for (let x = -10; x < w + 30; x += 30 + rand() * 46) {
        if (houses.some(q => Math.abs(q.x - x) < q.w * 0.62 + 16)) continue;
        const tall = 78 + rand() * Math.min(120, h * 0.14);
        pines.push({ x, tall, wide: tall * 0.3, foot: ground(x) + 6 + rand() * 24 });
      }
      pines.sort((p, q) => p.foot - q.foot);
      return f.cells.map(({ row, col, x, y }) => {
        const r = hash(row, col, s.seed, 17), pick = list => list[Math.floor(r * list.length)];
        for (let k = pines.length - 1; k >= 0; k--) {
          const p = pines[k], up = p.foot - y; if (up < 0 || up > p.tall || Math.abs(x - p.x) > p.wide) continue;
          if (up < 11) { if (Math.abs(x - p.x) < 5) return { glyph: '|', color: '#8a6a4c' }; continue; }
          // Three stacked skirts, each with snow on its shoulders.
          const t = (up - 11) / (p.tall - 11), tier = (t * 3) % 1, half = p.wide * (1 - t) * (1.08 - tier * 0.42);
          const off = x - p.x;
          if (Math.abs(off) > half) continue;
          if (half - Math.abs(off) < 9) return tier > 0.45 ? { glyph: off < 0 ? '/' : '\\', color: '#e6f1f8' } : { glyph: off < 0 ? '/' : '\\', color: '#58936d' };
          return { glyph: pick('^A*^4^'), color: tint('#2b6147', '#4b8c66', r) };
        }
        for (const q of houses) {
          const base = ground(q.x) + 14, up = base - y, off = x - q.x, half = q.w / 2;
          if (up >= 0 && up < q.h && Math.abs(off) < half) {
            if (Math.abs(off) < 9 && up < 34) return { glyph: '|', color: '#c98e58' };
            const pane = Math.abs(Math.abs(off) - 34);
            if (pane < 13 && up > 17 && up < 43) return { glyph: pane < 4 ? '+' : '#', color: pick(['#ffd479', '#ffc65c', '#ffe3a1']) };
            return { glyph: pick('==-='), color: '#7d5a48' };
          }
          const lift = up - q.h;
          if (lift >= 0 && lift < q.roof && Math.abs(off) < (half + 12) * (1 - lift / q.roof)) return { glyph: pick('*%#*'), color: tint('#cfe0ec', '#ffffff', r) };
          if (off > 24 && off < 40 && lift >= 0 && lift < q.roof + 8) return { glyph: '#', color: '#96604c' };
          const smoke = lift - q.roof - 8, sway = 32 + Math.sin(smoke / 19) * 9 + smoke * 0.12;
          if (smoke > 0 && smoke < 110 && Math.abs(off - sway) < 5 + smoke * 0.05) return { glyph: pick("~'~\"."), color: tint('#a9b9c8', '#33485e', smoke / 110) };
        }
        if (y > ground(x)) return r > 0.8 ? { glyph: '*', color: '#dcebf5' } : { glyph: pick('.:.-.,'), color: tint('#7f9bb4', '#c5d8e6', noise(x / 60, y / 22, s.seed)) };
        if (y > hill(x)) return y < hill(x) + 12 ? { glyph: '^', color: '#7f9cb6' } : { glyph: pick("^.^ ' "), color: '#38536d' };
        const off = Math.hypot(x - moon.x, y - moon.y);
        if (off < moon.r) return { glyph: pick('@O0@o'), color: tint('#fff3c9', '#d9c78f', noise(x / 17, y / 15, 4)) };
        if (off < moon.r + 26) return { glyph: r < 0.3 ? '.' : ' ', color: '#8b8a72' };
        if (r < 0.05) return { glyph: pick(".*.+'."), color: hash(row, col, s.seed, 19) > 0.6 ? '#fff6dd' : '#a8c4dc' };
        return { glyph: ' ', color: '#0a1422' };
      });
    }
  }

  window.TouchSurfaces.frost = {
    id: 'frost', name: 'Frost', settings, Material: Frost,
    theme: {
      ground: '#0a1422', ink: '#e8f4fb', quiet: '#adc6d8', accent: '#ffd479', line: '#a5cbe4',
      panel: '#101f31', raised: '#192f48', hover: '#22405f', soft: '#b9cede', dim: '#98b0c4', 'on-accent': '#2a1c04'
    },
    words: {
      mark: '-*- | -*-', title: 'touch frost.', tagline: 'stay inside.',
      drag: 'wipe the glass. look out.', hover: 'wipe the glass. look out.',
      blurb: 'There is a whole world out there.<br>You have a very good view of it.',
      help: 'Move your mouse or drag one finger to wipe the frost off a window and see the night outside. The frost grows back. With the window focused, arrow keys wipe and Space clears a spot.'
    }
  };
})();
