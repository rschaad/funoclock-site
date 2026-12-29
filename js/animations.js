// Traduction de firmware/horloge/animations.ino : mêmes noms, même ordre, mêmes tirages au hasard.
// Vérifiée image par image par tools/tests/simulation.py. La liste et les vitesses viennent du firmware (donnees.js).
import { ANIMATIONS } from './donnees.js';

const AN = 16, ANN = 256, WARM = 0xFFF0B7;
const clampi = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const round = (v) => Math.sign(v) * Math.floor(Math.abs(v) + 0.5);   // roundf() du C
const { floor, sin, cos, abs, min, max, hypot, atan2, PI } = Math;

export function hsl(h, s, l) {
  h = ((h % 360) + 360) % 360;
  const c = (1 - abs(2 * l - 1)) * s, x = c * (1 - abs((h / 60) % 2 - 1)), m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  const o = (v) => Math.trunc((v + m) * 255);
  return (o(r) << 16) | (o(g) << 8) | o(b);
}

class Anim {
  constructor(horloge) { this.h = horloge; this.cycles = -1; }
  frnd(a, b) { return a + (b - a) * (this.h.hasard(0, 1000001) / 1000000); }
  irnd(a, b) { return this.h.hasard(a, b + 1); }
  heure() { return this.h.casesHeure(); }
  // Image courante : 256 cases, null (éteinte) ou [couleur, intensité]
  image() { this.fb = new Array(ANN).fill(null); this.draw(); return this.fb; }
  put(i, c, a) { if (i >= 0 && i < ANN) this.fb[i] = [c, a]; }
  max(i, c, a) { if (i >= 0 && i < ANN && (!this.fb[i] || this.fb[i][1] < a)) this.fb[i] = [c, a]; }
}

const CLASSES = {
  matrix: class extends Anim {
    drop(x, first) { this.d[x] = { y: first ? this.frnd(-16, 0) : this.frnd(-12, -1), v: this.frnd(.4, 1), len: this.irnd(4, 11), dead: false }; }
    init() {
      this.cycles++; this.t = 0; this.hold = 0; this.stop = false; this.revealed = new Set(); this.target = new Set(this.heure()); this.d = [];
      for (let x = 0; x < AN; x++) this.drop(x, true);
    }
    step() {
      if (++this.t > 14 * 6) this.stop = true;
      let all = true;
      for (let x = 0; x < AN; x++) {
        const p = this.d[x];
        if (p.dead) continue;
        if (this.stop && p.y < 0) { p.dead = true; continue; }
        p.y += p.v;
        const row = floor(p.y);
        if (row >= 0 && row < AN && this.target.has(row * AN + x)) this.revealed.add(row * AN + x);
        if (p.y - p.len > AN) { if (this.stop) p.dead = true; else this.drop(x, false); }
        if (!this.d[x].dead) all = false;
      }
      if (this.stop && all) { this.target.forEach((i) => this.revealed.add(i)); if (++this.hold > 14 * 4) this.init(); }
    }
    draw() {
      this.d.forEach((p, x) => {
        if (p.dead) return;
        const head = floor(p.y);
        for (let k = 0; k < p.len; k++) {
          const row = head - k;
          if (row < 0 || row >= AN) continue;
          if (k === 0) this.put(row * AN + x, 0xEAFFEA, 1); else this.max(row * AN + x, 0x28FF5A, 1 - k / p.len);
        }
      });
      for (const i of this.revealed) if (!this.fb[i] || this.fb[i][1] < .95) this.put(i, 0x7DFFA0, 1);
    }
  },

  typewriter: class extends Anim {
    init() { this.cycles++; this.cells = this.heure(); this.n = 0; this.phase = 0; this.hold = 0; this.t = 0; }
    step() {
      this.t++;
      if (this.phase === 0) { if (this.n < this.cells.length) this.n++; else this.phase = 1; }
      else if (this.phase === 1) { if (++this.hold > 9 * 3) this.phase = 2; }
      else if (this.n > 0) this.n = max(0, this.n - 3); else this.init();
    }
    draw() {
      for (let k = 0; k < this.n; k++) this.put(this.cells[k], WARM, 1);
      if (this.phase === 0 && this.n < this.cells.length && this.t % 2) this.put(this.cells[this.n], 0xFFFFFF, .8);
    }
  },

  rainbow: class extends Anim {
    init() { this.cycles++; this.t = 0; this.date = new Set(this.heure()); }
    step() { this.t++; }
    draw() { for (let i = 0; i < ANN; i++) this.put(i, hsl(((i % AN + floor(i / AN)) * 14 + this.t * 4) % 360, 1, .62), this.date.has(i) ? 1 : .35); }
  },

  snow: class extends Anim {
    init() { this.cycles++; this.flakes = []; this.pile = new Array(AN).fill(0); this.melt = false; this.t = 0; }
    step() {
      this.t++;
      const p = this.pile;
      if (!this.melt && this.frnd(0, 1) < .45) this.flakes.push({ x: this.irnd(0, AN - 1), y: 0 });
      this.flakes = this.flakes.filter((f) => {
        f.y += .5;
        if (this.frnd(0, 1) < .25) f.x = clampi(f.x + (this.frnd(0, 1) < .5 ? -1 : 1), 0, AN - 1);
        if (floor(f.y) < AN - 1 - p[f.x]) return true;
        p[f.x] = min(7, p[f.x] + 1);
        return false;
      });
      if (p.reduce((a, b) => a + b) / AN > 4.5) this.melt = true;
      if (this.melt && this.t % 4 === 0) {
        for (let x = 0; x < AN; x++) p[x] = max(0, p[x] - 1);
        if (!p.some(Boolean) && !this.flakes.length) this.melt = false;
      }
    }
    draw() {
      for (let x = 0; x < AN; x++) for (let k = 0; k < this.pile[x]; k++) this.put((AN - 1 - k) * AN + x, 0xCFE6FF, this.melt ? .6 : .85);
      for (const f of this.flakes) if (floor(f.y) < AN) this.put(floor(f.y) * AN + f.x, 0xFFFFFF, 1);
    }
  },

  fireworks: class extends Anim {
    init() { this.cycles++; this.rockets = []; this.parts = []; }
    step() {
      if (this.rockets.length < 2 && this.frnd(0, 1) < .08) this.rockets.push({ x: this.irnd(2, 13), y: AN - 1, top: this.irnd(2, 6), hue: this.irnd(0, 359) });
      this.rockets = this.rockets.filter((r) => {
        r.y -= .7;
        if (r.y > r.top) return true;
        const sp = this.frnd(.45, .7);
        for (let j = 0; j < 14; j++) { const a = 2 * PI * j / 14; this.parts.push({ x: r.x, y: r.y, vx: cos(a) * sp, vy: sin(a) * sp, life: 16, hue: r.hue }); }
        return false;
      });
      this.parts = this.parts.filter((p) => { p.x += p.vx; p.y += p.vy; p.vy += .05; p.vx *= .96; return --p.life > 0; });
    }
    draw() {
      for (const r of this.rockets) { const y = round(r.y); this.put(y * AN + r.x, 0xFFD27A, 1); if (y + 1 < AN) this.put((y + 1) * AN + r.x, 0xFF8A3D, .5); }
      for (const p of this.parts) {
        const x = round(p.x), y = round(p.y);
        if (x >= 0 && x < AN && y >= 0 && y < AN) this.max(y * AN + x, hsl(p.hue, 1, .65), p.life / 16);
      }
    }
  },

  stars: class extends Anim {
    init() { this.cycles++; this.date = this.heure(); this.stars = []; }
    step() {
      if (this.stars.length < 9 && this.frnd(0, 1) < .35) this.stars.push({ i: this.irnd(0, ANN - 1), t: 0, d: this.irnd(14, 30), c: this.frnd(0, 1) < .3 ? 0xBCD7FF : 0xFFF6D8 });
      this.stars = this.stars.filter((s) => ++s.t < s.d);
    }
    draw() { for (const i of this.date) this.put(i, WARM, .4); for (const s of this.stars) this.max(s.i, s.c, sin(PI * s.t / s.d)); }
  },

  heart: class extends Anim {
    init() { this.cycles++; this.t = 0; }
    step() { this.t++; }
    draw() {
      const p = this.t % 12, big = p < 2 || (p >= 3 && p < 5);
      const shape = big ? ['.##...##.', '####.####', '#########', '#########', '.#######.', '..#####..', '...###...', '....#....']
        : ['.##.##.', '#######', '#######', '.#####.', '..###..', '...#...'];
      const x0 = floor((AN - shape[0].length) / 2), y0 = (AN - shape.length) / 2;
      shape.forEach((l, y) => [...l].forEach((ch, x) => { if (ch === '#') this.put((y0 + y) * AN + x0 + x, 0xFF3B5C, big ? 1 : .75); }));
    }
  },

  fire: class extends Anim {
    init() { this.cycles++; this.heat = new Array(ANN).fill(0); }
    step() {
      for (let x = 0; x < AN; x++) this.heat[(AN - 1) * AN + x] = this.frnd(0, 1) < .85 ? this.frnd(.75, 1) : this.frnd(.3, .6);
      for (let y = 0; y < AN - 1; y++) for (let x = 0; x < AN; x++) {
        const sx = clampi(x + this.irnd(-1, 1), 0, AN - 1);
        this.heat[y * AN + x] = max(0, this.heat[(y + 1) * AN + sx] - this.frnd(0, .16));
      }
    }
    draw() { this.heat.forEach((v, i) => { if (v > .12) this.put(i, hsl(round(v * 52), 1, (32 + v * 36) / 100), min(1, v * 1.5)); }); }
  },

  life: class extends Anim {
    init() {
      this.cycles++; this.date = this.heure(); this.phase = 0; this.t = 0; this.gen = 0; this.seen = new Set(); this.cells = new Array(ANN).fill(false);
      for (const i of this.date) this.cells[i] = true;
      for (let k = 0; k < 22; k++) this.cells[this.irnd(0, ANN - 1)] = true;
    }
    next() {
      this.cells = this.cells.map((on, i) => {
        const x = i % AN, y = floor(i / AN);
        let n = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && this.cells[((y + dy + AN) % AN) * AN + (x + dx + AN) % AN]) n++;
        return n === 3 || (n === 2 && on);
      });
    }
    step() {
      this.t++;
      if (this.phase === 0) { if (this.t > 12) { this.phase = 1; this.t = 0; } }
      else if (this.phase === 1) {
        this.next(); this.gen++;
        const key = this.cells.map(Number).join('');
        if (this.gen > 60 || this.cells.filter(Boolean).length < 3 || this.seen.has(key)) { this.phase = 2; this.t = 0; this.todo = new Array(ANN).fill(false); for (const i of this.date) this.todo[i] = true; }
        this.seen.add(key);
      } else if (this.phase === 2) {
        for (let k = 0; k < 3; k++) {
          const extra = [], miss = [];
          for (let i = 0; i < ANN; i++) { if (this.cells[i] && !this.todo[i]) extra.push(i); if (this.todo[i] && !this.cells[i]) miss.push(i); }
          if (extra.length) this.cells[extra[this.irnd(0, extra.length - 1)]] = false;
          if (miss.length) this.cells[miss[this.irnd(0, miss.length - 1)]] = true;
        }
        if (this.cells.every((v, i) => v === this.todo[i])) { this.phase = 3; this.t = 0; }
      } else if (this.t > 20) this.init();
    }
    draw() {
      const warm = this.phase === 0 || this.phase === 3;
      this.cells.forEach((on, i) => { if (on) this.put(i, warm || (this.phase === 2 && this.todo[i]) ? WARM : 0x7FE7FF, 1); });
    }
  },

  spiral: class extends Anim {
    init() {
      this.cycles++;
      if (!this.order) {
        const seen = new Set();
        let x = 7, y = 7, dx = 1, dy = 0, len = 1;
        const push = () => { if (x >= 0 && x < AN && y >= 0 && y < AN) seen.add(y * AN + x); };
        push();
        while (seen.size < ANN) {
          for (let r = 0; r < 2; r++) { for (let k = 0; k < len; k++) { x += dx; y += dy; push(); } [dx, dy] = [-dy, dx]; }
          len++;
        }
        this.order = [...seen];
      }
      this.date = new Set(this.heure()); this.n = 0; this.hold = 0;
    }
    step() { if (this.n < ANN) this.n++; else if (++this.hold > 40 * 3) this.init(); }
    draw() {
      for (let k = 0; k < this.n; k++) if (this.date.has(this.order[k])) this.put(this.order[k], WARM, 1);
      for (let k = max(0, this.n - 8); k < this.n; k++) if (!this.fb[this.order[k]]) this.put(this.order[k], 0x6FB6FF, (k - this.n + 9) / 9);
    }
  },

  storm: class extends Anim {
    init() { this.cycles++; this.drops = []; this.bolt = []; this.flash = 0; }
    step() {
      for (let k = 0; k < 2; k++) if (this.frnd(0, 1) < .8) this.drops.push(this.frnd(0, 1) < .75 ? { x: this.irnd(0, AN + 4), y: 0 } : { x: AN - 1, y: this.irnd(0, 8) });
      this.drops = this.drops.filter((d) => { d.y += 1; d.x -= .5; return d.y < AN + 2 && d.x > -2; });
      if (this.flash > 0) this.flash--;
      else if (this.frnd(0, 1) < .025) {
        this.flash = 5; this.bolt = [];
        let x = this.irnd(3, 12);
        const len = this.irnd(9, 15);
        for (let y = 0; y < len; y++) { this.bolt.push(y * AN + x); x = clampi(x + this.irnd(-1, 1), 0, AN - 1); }
      }
    }
    draw() {
      if (this.flash >= 3) for (let i = 0; i < ANN; i++) this.put(i, 0xDFE9FF, this.flash === 5 ? .55 : .25);
      for (const d of this.drops) for (let k = 0; k < 3; k++) {
        const x = round(d.x + k * .5), y = round(d.y - k);
        if (x >= 0 && x < AN && y >= 0 && y < AN) this.max(y * AN + x, 0x5AA0FF, 1 - k / 3);
      }
      if (this.flash >= 2) for (const i of this.bolt) this.put(i, 0xFFFFFF, 1);
    }
  },

  hourglass: class extends Anim {
    init() {
      this.cycles++;
      if (!this.top) {
        const span = (y) => (y >= 1 && y <= 6 ? [y, 15 - y] : y === 7 || y === 8 ? [7, 8] : y >= 9 && y <= 14 ? [15 - y, y] : null);
        const row = (y, [a, b]) => Array.from({ length: b - a + 1 }, (_, k) => a + k).sort((p, q) => abs(p - 7.5) - abs(q - 7.5)).map((x) => y * AN + x);
        this.top = []; this.bottom = []; this.frame = [];
        for (let y = 0; y < AN; y++) {
          const s = span(y);
          if (!s) { for (let x = 0; x < AN; x++) this.frame.push(y * AN + x); continue; }
          this.frame.push(y * AN + s[0] - 1, y * AN + s[1] + 1);
          if (y <= 6) this.top.push(...row(y, s));
        }
        for (let y = 14; y >= 9; y--) this.bottom.push(...row(y, span(y)));
      }
      this.grains = this.top.length; this.moved = 0; this.t = 0; this.pause = 0;
    }
    step() { this.t++; if (this.moved < this.grains) this.moved++; else if (++this.pause > 6 * 2) this.init(); }
    draw() {
      for (const i of this.frame) this.put(i, 0x7F9CA6, .45);
      for (let k = this.moved; k < this.top.length; k++) this.put(this.top[k], 0xFFCC66, 1);
      for (let k = 0; k < this.moved; k++) this.put(this.bottom[k], 0xFFCC66, 1);
      if (this.moved < this.grains) {
        for (const i of [7 * AN + 7, 7 * AN + 8, 8 * AN + 7, 8 * AN + 8]) this.put(i, 0xFFCC66, .8);
        for (let y = 9; y < floor(this.bottom[this.moved] / AN); y++) this.put(y * AN + 7 + this.t % 2, 0xFFCC66, .6);
      }
    }
  },

  breathe: class extends Anim {
    init() { this.cycles++; this.date = this.heure(); this.t = 0; }
    step() { this.t++; }
    draw() { const a = .08 + .92 * (.5 - .5 * cos(2 * PI * this.t / (30 * 5))); for (const i of this.date) this.put(i, WARM, a); }
  },

  burst: class extends Anim {
    init() { this.cycles++; this.r = -1; this.hold = 0; this.keep = new Set(this.heure()); }
    step() { if (this.r < 14) this.r += .32; else if (++this.hold > 30 * 3) this.init(); }
    draw() {
      for (let i = 0; i < ANN; i++) {
        const x = i % AN - 7.5, y = floor(i / AN) - 7.5, d = hypot(x, y), behind = this.r - d;
        const hue = (round((d * 28 + atan2(y, x) * 57) % 360) + 360) % 360;
        if (behind >= 0 && behind < 2.6) this.put(i, hsl(hue, 1, .62), 1 - behind / 3);
        if (this.keep.has(i) && behind >= 0) this.put(i, behind < 5 ? hsl(hue, 1, .7) : WARM, 1);
      }
      if (this.r < 1.2) for (const i of [119, 120, 135, 136]) this.put(i, 0xFFFFFF, 1);
    }
  },

  ripple: class extends Anim {
    init() { this.cycles++; this.waves = []; this.date = this.heure(); }
    step() {
      if (this.frnd(0, 1) < .06 || !this.waves.length) this.waves.push({ x: this.frnd(2, 13), y: this.frnd(2, 13), age: 0 });
      this.waves = this.waves.filter((w) => ++w.age < 40);
    }
    draw() {
      for (const i of this.date) this.put(i, WARM, .45);
      for (const w of this.waves) for (let i = 0; i < ANN; i++) {
        const e = abs(hypot(i % AN - w.x, floor(i / AN) - w.y) - w.age * .3);
        if (e < .6) this.max(i, 0x4FB3FF, (1 - w.age / 40) * (1 - e / .6));
      }
    }
  },

  plasma: class extends Anim {
    init() { this.cycles++; this.t = 0; this.date = new Set(this.heure()); }
    step() { this.t++; }
    draw() {
      const t = this.t;
      for (let i = 0; i < ANN; i++) {
        const x = i % AN, y = floor(i / AN);
        const v = sin(x * .4 + t * .05) + sin(y * .3 + t * .07) + sin((x + y) * .25 + t * .03) + sin(hypot(x - 8, y - 8) * .5 - t * .06);
        if (this.date.has(i)) this.put(i, 0xFFFFFF, 1); else this.put(i, hsl((round((v + 4) * 45) + t) % 360, .95, .55), .55);
      }
    }
  },

  warp: class extends Anim {
    init() { this.cycles++; this.stars = []; this.keep = this.heure(); this.t = 0; this.fade = 0; }
    step() {
      this.t++;
      const running = this.t < 30 * 4;
      if (running) for (let k = 0; k < 3; k++) this.stars.push({ a: this.frnd(0, 2 * PI), d: this.frnd(0, 1.5), p: 0, v: this.frnd(.05, .15) });
      this.stars = this.stars.filter((s) => { s.p = s.d; s.d += s.v; s.v *= 1.12; return s.d < 14; });
      if (!running && this.fade < 1) this.fade = min(1, this.fade + .05);
      if (this.fade >= 1 && this.t > 30 * 8) this.init();
    }
    point(d, a, c, alpha) {
      const x = round(7.5 + cos(a) * d), y = round(7.5 + sin(a) * d);
      if (x >= 0 && x < AN && y >= 0 && y < AN) this.max(y * AN + x, c, alpha);
    }
    draw() {
      for (const s of this.stars) { this.point(s.p, s.a, 0x7FA8FF, .5); this.point(s.d, s.a, 0xFFFFFF, min(1, .3 + s.d / 8)); }
      if (this.fade > 0) for (const i of this.keep) this.put(i, WARM, this.fade);
    }
  },

  dust: class extends Anim {
    init() {
      this.cycles++; this.flip = !this.flip;
      const a = this.heure(), b = this.h.casesDansCinqMinutes();
      const [from, to] = this.flip ? [a, b] : [b, a];
      this.on = new Set(from); this.gone = from.filter((i) => !to.includes(i)); this.come = to.filter((i) => !from.includes(i));
      this.parts = []; this.sparks = []; this.wait = 12; this.hold = 0;
    }
    step() {
      if (this.wait > 0) { this.wait--; return; }
      if (this.gone.length) { const [i] = this.gone.splice(this.irnd(0, this.gone.length - 1), 1); this.on.delete(i); this.parts.push({ x: i % AN, y: floor(i / AN), life: 8 }); }
      else if (this.come.length) { const [i] = this.come.splice(this.irnd(0, this.come.length - 1), 1); this.on.add(i); this.sparks.push({ i, life: 4 }); }
      else if (!this.parts.length && ++this.hold > 15 * 2) this.init();
      this.parts = this.parts.filter((p) => { p.y += .5; p.x += this.frnd(-.3, .3); return --p.life > 0 && p.y < AN; });
      this.sparks = this.sparks.filter((s) => --s.life > 0);
    }
    draw() {
      for (const i of this.on) this.put(i, WARM, 1);
      for (const p of this.parts) { const x = round(p.x); if (x >= 0 && x < AN) this.put(floor(p.y) * AN + x, 0xC9A86A, p.life / 8); }
      for (const s of this.sparks) this.put(s.i, 0xFFFFFF, 1);
    }
  },

  wipe: class extends Anim {
    init() {
      this.cycles++; this.flip = !this.flip;
      const a = this.heure(), b = this.h.casesDansCinqMinutes();
      [this.from, this.to] = this.flip ? [a, b] : [b, a];
      this.x = -2; this.hold = 0;
    }
    step() { if (this.x < AN + 2) this.x += .5; else if (++this.hold > 20 * 2) this.init(); }
    draw() {
      const bx = floor(this.x);
      for (const i of this.from) if (i % AN > bx) this.put(i, WARM, 1);
      for (const i of this.to) if (i % AN < bx) this.put(i, WARM, 1);
      for (let y = 0; y < AN; y++) {
        if (bx >= 0 && bx < AN) this.put(y * AN + bx, hsl(185 + y * 6, 1, .65), 1);
        if (bx - 1 >= 0 && bx - 1 < AN) this.put(y * AN + bx - 1, hsl(185 + y * 6, 1, .65), .45);
      }
    }
  },

  aurora: class extends Anim {
    init() { this.cycles++; this.t = 0; this.date = this.heure(); }
    step() { this.t++; }
    draw() {
      const t = this.t;
      for (let x = 0; x < AN; x++) {
        const c = 5 + 2.5 * sin(x * .35 + t * .04) + 1.5 * sin(x * .8 - t * .03);
        const hue = round(130 + 60 * (.5 + .5 * sin(x * .2 + t * .02)));
        for (let y = 0; y < AN; y++) { const e = abs(y - c); if (e <= 3.2) this.put(y * AN + x, hsl(hue > 165 ? hue + 90 : hue, .9, .58), (1 - e / 3.2) * .8); }
      }
      for (const i of this.date) this.put(i, WARM, 1);
    }
  },

  daylight: class extends Anim {
    init() { this.cycles++; this.minute = 6 * 60; this.date = this.heure(); }
    step() { this.minute = (this.minute + 10) % (24 * 60); }
    draw() {
      const nuit = hsl(225, .7, .45), jour = hsl(48, 1, .92);
      const stops = [[0, nuit, .45], [6, nuit, .45], [7.5, hsl(15, 1, .68), .9], [10, jour, 1], [17, jour, 1], [19, hsl(32, 1, .62), .95], [21.5, hsl(265, .6, .62), .7], [23, nuit, .45], [24, nuit, .45]];
      const h = this.minute / 60;
      let k = 0;
      while (stops[k + 1][0] <= h) k++;
      const [a, b] = [stops[k], stops[k + 1]], f = (h - a[0]) / (b[0] - a[0]);
      for (const i of this.date) this.put(i, f < .5 ? a[1] : b[1], a[2] + (b[2] - a[2]) * f);
    }
  },
};

// Une animation ajoutée au firmware mais pas encore traduite n'est pas proposée ; le contrôle la signale
const connues = ANIMATIONS.filter((a) => CLASSES[a.cle]);
export { connues as ANIMATIONS };
export const creerAnimation = (cle, horloge) => new CLASSES[cle](horloge);
