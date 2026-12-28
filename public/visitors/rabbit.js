// A rabbit. It travels under the grass, so you see the rustle first, then the
// ears. It minds sudden movement and is curious about anyone who holds still.
(() => {
  'use strict';
  const { clamp } = window.TouchKit;
  const between = (a, b) => a + Math.random() * (b - a);

  const SIZE = 16;
  const PALETTE = { f: '#f4e3c8', p: '#f7a8ae', e: '#fffaf0', n: '#ff9aa9', T: '#ffffff', b: '#f4e3c8' };
  const FUR = '#6a4d36';
  const PAWS = ['(" ")', 'fbbbf'], EARS_UP = ['(\\ /)', 'fp pf'];
  const face = (eyes, tips = EARS_UP) => [tips, EARS_UP, [`(${eyes})`, 'fenef'], PAWS];
  const POSES = {
    front: face('o.o'), sniff: face('o,o'), blink: face('-.-'), wide: face('O.O'), happy: face('^.^'), chewA: face('-o-'), chewB: face('-.-'),
    twitchL: face('o.o', ['   /)', '   pf']), twitchR: face('o.o', ['(\\   ', 'fp   ']),
    left: [['\\\\\\\\ ', 'fpfp '], ['(\\(\\ ', 'fpfp '], ['(o.  )', 'fenbbf'], ['(" " )', 'fbbbbf']],
    right: [['  ////', '  pfpf'], ['  /)/)', '  pfpf'], ['(  .o)', 'fbbnef'], ['( " ")', 'fbbbbf']],
    // Running, ears back and tail up.
    runR: [['     \\\\\\\\  ', '     fpfp  '], ['  .--~\\\\.o)', '  ffffbbnef'], ['*(  _)  /  ', 'Tfbbbfbbf  '], ['  ``  ``   ', '  ff  ff   ']],
    runL: [['  ////     ', '  pfpf     '], ['(o.//~--.  ', 'fenbbffff  '], ['  \\  (_  )*', '  fbbfbbbfT'], ['   ``  ``  ', '   ff  ff  ']]
  };
  const EARS = 0.5, HEAD = 0.78, WHOLE = 1; // how much of it is showing
  const GAITS = {
    sneak: { stride: [34, 50], ms: 190, rest: [110, 380], arc: 0, push: 25 },
    amble: { stride: [40, 52], ms: 270, rest: [130, 330], arc: 11, push: 25 },
    bolt: { stride: [84, 108], ms: 215, rest: [0, 25], arc: 27, push: 32 }
  };

  class Rabbit {
    constructor(field) { this.field = field; this.mode = 'away'; this.puffs = []; }
    busy() { return this.mode !== 'away' || this.puffs.length > 0; }
    clear() {
      this.mode = 'away'; this.puffs = [];
      this.field.airCtx.clearRect(0, 0, this.field.air.width, this.field.air.height);
    }
    arrive(now) {
      const { width: w, height: h } = this.field;
      this.x = Math.random() < 0.5 ? -28 : w + 28; this.y = this._line(between(0.3, 0.85) * h);
      this.born = now; this.stay = between(17000, 26000); this.fed = false; this.rise = 0; this.want = 0; this.pose = 'front';
      this._go(this._spot(), 'sneak');
    }
    // Stand on a row boundary, so whole blades of grass are in front.
    _line(y) { const { stepY } = this.field; return Math.round(y / stepY) * stepY; }
    _spot() {
      const f = this.field, { width: w, height: h, pointer } = f, garden = f.material.flowers || [];
      if (!this.fed && garden.length && Math.random() < 0.7) {
        const flower = garden[Math.floor(Math.random() * garden.length)], at = f.material.whereIs(flower);
        if (at && at.x > 20 && at.x < w - 20 && at.y > 70 && at.y < h - 20) {
          const side = at.x < 80 ? 1 : at.x > w - 80 ? -1 : this.x < at.x ? -1 : 1;
          return { x: at.x + side * 44, y: this._line(at.y + f.stepY), flower, side };
        }
      }
      let spot;
      for (let tries = 0; tries < 14; tries++) {
        spot = { x: between(46, w - 46), y: this._line(between(0.22, 0.88) * h) };
        const near = Math.hypot(spot.x - this.x, spot.y - this.y);
        if (near > 80 && !(pointer.here && Math.hypot(spot.x - pointer.x, spot.y - pointer.y) < 170) && Math.hypot(spot.x - w + 41, spot.y - h + 41) > 90) break;
      }
      return spot;
    }

    // ---- moving ----
    _go(to, gait) { this.mode = 'travel'; this.to = to; this.gait = GAITS[gait]; this.want = 0; this._hop(); }
    _hop() {
      const { stride, ms, rest } = this.gait, dx = this.to.x - this.x, dy = this.to.y - this.y, left = Math.hypot(dx, dy);
      if (left < 3) { this.hop = null; return; }
      const far = Math.min(left, between(...stride)), last = far >= left - 14, go = last ? 1 : far / left;
      // It does not walk in straight lines.
      const stray = last ? 0 : between(-9, 9);
      this.hop = { ax: this.x, ay: this.y, bx: this.x + dx * go - dy / left * stray, by: this.y + dy * go + dx / left * stray, t: 0, ms, rest: last ? 0 : between(...rest), last };
    }
    _travel(now, dt) {
      const f = this.field, hop = this.hop;
      if (!hop) { this._arrived(now); return; }
      hop.t += dt;
      const u = clamp(hop.t / hop.ms, 0, 1), from = { x: this.x, y: this.y };
      this.x = hop.ax + (hop.bx - hop.ax) * u; this.y = hop.ay + (hop.by - hop.ay) * u; this.lift = Math.sin(u * Math.PI);
      if (u < 1 || from.x !== this.x) f.material.sweep({ x: from.x, y: from.y - 4 }, { x: this.x, y: this.y - 4, session: -1 }, now, this.gait.push, 1);
      if (hop.t >= hop.ms + hop.rest) this._hop();
    }
    _arrived(now) {
      const { width: w } = this.field;
      if (this.x < -20 || this.x > w + 20) { this.mode = 'away'; return; }
      this.mode = 'up'; this.beat = 0; this.wait = between(260, 620); this.lift = 0; this.side = this.to.side;
      this.flower = this.to.flower; this.calm = !!this.to.calm; this.heart = 900;
    }
    _leave() {
      const { width: w } = this.field, right = this.x > w / 2;
      this._go({ x: right ? w + 60 : -60, y: this._line(this.y + between(-40, 40)) }, 'amble');
    }

    // ---- noticing ----
    _alarm(now) {
      const f = this.field, p = f.pointer; if (!p.here) return false;
      const far = Math.hypot(p.x - this.x, p.y - this.y + 18), speed = f.pointerSpeed(now);
      if (this.mode === 'travel') return this.gait === GAITS.sneak && speed > 220 && far < Math.max(48, f.settings.radius * 0.62);
      return (speed > 520 && far < 240) || (speed > 210 && far < 120) || (now - p.pressed < 90 && far < 60);
    }
    _startle() {
      this.mode = 'startle'; this.wait = 240; this.pose = 'wide'; this.want = WHOLE; this.rise = Math.max(this.rise, HEAD);
      this._puff('!', '#ffe27a', 0);
    }
    _bolt() {
      const { width: w, height: h, pointer } = this.field, right = this.x >= pointer.x;
      this._go({ x: right ? w + 80 : -80, y: this._line(clamp(this.y + between(-70, 70), 60, h - 10)) }, 'bolt');
    }
    // Popped up and deciding what to do next.
    _look(now, dt) {
      const f = this.field, p = f.pointer, dx = p.x - this.x, far = Math.hypot(dx, p.y - this.y + 18);
      const still = p.here && now - p.moved > 1300, age = now - this.born;
      if (p.here && far < 112 && (this.calm || still)) {
        // Friends. Slow strokes count as petting.
        const petted = now - p.moved < 500;
        this.calm = true; this.want = WHOLE; this.pose = petted ? 'blink' : (now % 3100 < 160 ? 'blink' : 'happy');
        if ((this.heart -= dt * (petted ? 2 : 1)) < 0) { this.heart = 2300; this._puff('<3', '#ff8fa8', between(-9, 9)); }
        // It stays for company, not for a mouse somebody walked away from.
        if (now - p.moved < 6000) this.stay = Math.min(45000, Math.max(this.stay, age + 6000));
        if (age > this.stay) this._leave();
        return;
      }
      if (this.calm) { this.calm = false; this.wait = 500; this.pose = 'front'; }
      if ((this.wait -= dt) > 0) return;
      const beat = this.beat++;
      if (beat === 0) { this.want = EARS; this.pose = 'front'; this.wait = between(420, 800); return; }
      if (beat === 1) { this.want = HEAD; this.wait = between(500, 900); return; }
      if (this.flower) { this.mode = 'eat'; this.wait = 1900; this.want = HEAD; return; }
      if (still && beat > 2) {
        // Closer, to whichever side of you it is already on.
        const side = dx > 0 ? -1 : 1, x = clamp(p.x + side * 64, 34, f.width - 34);
        this._go({ x, y: this._line(clamp(p.y + 24, 62, f.height - 6)), calm: true }, 'sneak'); return;
      }
      if (age > this.stay) { this._leave(); return; }
      if (beat > 7 && Math.random() < 0.4) { this._go(this._spot(), 'sneak'); return; }
      if (p.here && now - p.moved < 900) { this.pose = Math.abs(dx) < 40 ? 'front' : dx < 0 ? 'left' : 'right'; this.wait = 350; return; }
      const idle = ['left', 'right', 'front', 'sniff', 'blink', 'twitchL', 'twitchR', 'sniff'];
      this.pose = idle[Math.floor(Math.random() * idle.length)];
      this.wait = this.pose === 'blink' || this.pose.startsWith('twitch') ? 150 : this.pose === 'sniff' ? 260 : between(550, 1300);
    }
    _eat(dt) {
      const before = this.wait; this.wait -= dt;
      this.pose = Math.floor(this.wait / 150) % 2 ? 'chewA' : 'chewB';
      for (const at of [1700, 1050]) if (before > at && this.wait <= at) this._puff('nom', '#f4e3c8', this.side * 12);
      if (before > 1000 && this.wait <= 1000) this.field.material.pick(this.flower);
      if (this.wait <= 0) { this.mode = 'up'; this.flower = null; this.fed = true; this.pose = 'happy'; this.wait = 1000; }
    }

    // ---- drawing ----
    _puff(text, color, dx) { this.puffs.push({ text, color, x: this.x + dx, y: this.y - 58, age: 0 }); }
    step(now, dt) {
      if (this.mode !== 'away' && this.mode !== 'startle' && this._alarm(now)) this._startle();
      if (this.mode === 'travel') this._travel(now, dt);
      else if (this.mode === 'up') this._look(now, dt);
      else if (this.mode === 'eat') this._eat(dt);
      else if (this.mode === 'startle' && (this.wait -= dt) <= 0) this._bolt();
      this.rise += (this.want - this.rise) * (1 - Math.exp(-dt / (this.mode === 'startle' ? 35 : this.want < this.rise ? 45 : 85)));
      this._draw(dt);
    }
    _draw(dt) {
      const f = this.field, d = f.dpr, ctx = f.airCtx, running = this.mode === 'travel' && this.gait.arc;
      ctx.clearRect(0, 0, f.air.width, f.air.height);
      if (this.mode !== 'away') {
        const name = running ? (this.to.x > this.x ? 'runR' : 'runL') : this.pose;
        const art = f.figure('rabbit ' + name, POSES[name], PALETTE, SIZE, FUR);
        // A sneaking rabbit shows its ear tips at the top of its last hop.
        const peek = this.mode === 'travel' && !running && this.hop?.last && this.gait === GAITS.sneak ? this.lift * 0.3 : 0;
        const shown = running ? 0.7 + this.lift * 0.3 : Math.max(this.rise, peek), floor = this.y + f.stepY * 0.9;
        const top = this.y - shown * art.height - (running ? this.lift * this.gait.arc : 0);
        if (shown > 0.02) {
          // Cut the bottom into tufts, so it sits in the grass and not on a line.
          const west = this.x - art.width / 2, tufts = Math.ceil(art.width / 5);
          ctx.save(); ctx.beginPath(); ctx.moveTo(west * d, 0);
          for (let k = 0; k <= tufts; k++) ctx.lineTo((west + k * 5) * d, (floor - (k % 2 ? 2 : 9 + (k * 7) % 5)) * d);
          ctx.lineTo((west + tufts * 5) * d, 0); ctx.closePath(); ctx.clip();
          ctx.drawImage(art.canvas, Math.round((this.x - art.width / 2) * d), Math.round(top * d));
          ctx.restore();
          // The row it stands in grows in front of it.
          const x = Math.round((this.x - art.width / 2 - 4) * d), y = Math.round(this._line(this.y) * d), w = Math.round((art.width + 8) * d), h = Math.round(f.stepY * d);
          if (x + w > 0 && x < f.canvas.width) {
            ctx.globalAlpha = f.settings.opacity;
            const left = Math.max(0, x), wide = Math.min(f.canvas.width, x + w) - left;
            if (wide > 0) ctx.drawImage(f.canvas, left, y, wide, h, left, y, wide, h);
            ctx.globalAlpha = 1;
          }
        }
      }
      this.puffs = this.puffs.filter(p => (p.age += dt) < 1300);
      for (const p of this.puffs) {
        const u = p.age / 1300, art = f.figure('puff ' + p.text, [[p.text, 'x'.repeat(p.text.length)]], { x: p.color }, 15, '#0b150b');
        ctx.globalAlpha = Math.min(1, u * 8) * (1 - u * u);
        ctx.drawImage(art.canvas, Math.round((p.x - art.width / 2) * d), Math.round((p.y - 14 - u * 24) * d));
      }
      ctx.globalAlpha = 1;
    }
  }

  window.TouchVisitors.rabbit = Rabbit;
})();
