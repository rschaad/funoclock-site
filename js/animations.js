// Traduction de firmware/horloge/animations.ino : mêmes noms, même ordre, mêmes tirages au hasard.
// Vérifiée image par image par tools/tests/simulation.py. La liste et les vitesses viennent du firmware (donnees.js).
import { ANIMATIONS } from './donnees.js';

const DUREE = 10;   // Secondes, la même pour toutes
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
  // Chaque cycle dure DUREE secondes à la vitesse 1 : init() le prépare, step() passe à l'image suivante, this.t compte les images
  constructor(horloge, ips) { this.h = horloge; this.cycles = -1; this.fin = DUREE * ips; }
  commence() { this.cycles++; this.t = 0; this.init(); }
  avance() { if (++this.t >= this.fin) this.commence(); else this.step(); }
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
      this.stop = false; this.revealed = new Set(); this.target = new Set(this.heure()); this.d = [];
      for (let x = 0; x < AN; x++) this.drop(x, true);
    }
    step() {
      if (this.t > 49) this.stop = true;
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
      if (this.stop && all) this.target.forEach((i) => this.revealed.add(i));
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

  // Le chariot tape chaque ligne de l'heure : toutes les lettres claquent, seules celles de l'heure restent. Puis tout s'efface à rebours
  typewriter: class extends Anim {
    init() {
      this.date = new Set(this.heure()); this.path = [];   // Lettres frappées, et retours du chariot (-1 - case)
      for (let y = 0; y < AN; y++) {
        let last = -1;
        for (let x = 0; x < AN; x++) if (this.date.has(y * AN + x)) last = x;
        for (let x = 0; x <= last; x++) this.path.push(y * AN + x);
        for (let x = last; x >= 0; x -= 3) this.path.push(-1 - (y * AN + x));
      }
    }
    step() {}
    draw() {
      const total = this.path.length, efface = this.t > 165;
      const n = efface ? floor(total * max(0, 196 - this.t) / 30) : this.t <= 120 ? floor(total * this.t / 120) : total + min(8, this.t - 120);
      for (let k = 0; k < min(n, total); k++) if (this.date.has(this.path[k])) this.put(this.path[k], WARM, 1);
      for (let k = max(0, n - 8); k < min(n, total); k++) {
        const i = this.path[k], a = (k - n + 9) / 8;
        if (i < 0) { if (!efface) this.max(-1 - i, 0x6FB6FF, a * .6); }
        else if (efface) this.put(i, 0xFF5A3C, a);
        else if (this.date.has(i)) { if (a > .6) this.put(i, 0xFFFFFF, 1); } else this.max(i, 0xFF8A3D, a * .8);
      }
    }
  },

  rainbow: class extends Anim {
    init() { this.date = new Set(this.heure()); }
    step() {}
    draw() { for (let i = 0; i < ANN; i++) this.put(i, hsl(((i % AN + floor(i / AN)) * 14 + floor(this.t * 1080 / this.fin)) % 360, 1, .62), this.date.has(i) ? 1 : .35); }
  },

  snow: class extends Anim {
    init() { this.flakes = []; this.pile = new Array(AN).fill(0); this.melt = false; }
    step() {
      const p = this.pile;
      if (this.t <= 52 && this.frnd(0, 1) < .95) this.flakes.push({ x: this.irnd(0, AN - 1), y: 0 });
      this.flakes = this.flakes.filter((f) => {
        f.y += .5;
        if (this.frnd(0, 1) < .25) f.x = clampi(f.x + (this.frnd(0, 1) < .5 ? -1 : 1), 0, AN - 1);
        if (floor(f.y) < AN - 1 - p[f.x]) return true;
        p[f.x] = min(7, p[f.x] + 1);
        return false;
      });
      this.melt = this.t >= 82;   // Tous les flocons sont tombés
      if (this.melt && this.t % 2 === 0) for (let x = 0; x < AN; x++) p[x] = max(0, p[x] - 1);
    }
    draw() {
      for (let x = 0; x < AN; x++) for (let k = 0; k < this.pile[x]; k++) this.put((AN - 1 - k) * AN + x, 0xCFE6FF, this.melt ? .6 : .85);
      for (const f of this.flakes) if (floor(f.y) < AN) this.put(floor(f.y) * AN + f.x, 0xFFFFFF, 1);
    }
  },

  fireworks: class extends Anim {
    init() { this.rockets = []; this.parts = []; }
    step() {
      if (this.t < this.fin - 40 && this.rockets.length < 2 && this.frnd(0, 1) < (this.rockets.length + this.parts.length ? .08 : .3)) this.rockets.push({ x: this.irnd(2, 13), y: AN - 1, top: this.irnd(2, 6), hue: this.irnd(0, 359) });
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
    init() { this.date = this.heure(); this.stars = []; }
    step() {
      if (this.t < this.fin - 30 && this.stars.length < 9 && this.frnd(0, 1) < .35) this.stars.push({ i: this.irnd(0, ANN - 1), t: 0, d: this.irnd(14, 30), c: this.frnd(0, 1) < .3 ? 0xBCD7FF : 0xFFF6D8 });
      this.stars = this.stars.filter((s) => ++s.t < s.d);
    }
    draw() { for (const i of this.date) this.put(i, WARM, .4); for (const s of this.stars) this.max(s.i, s.c, sin(PI * s.t / s.d)); }
  },

  heart: class extends Anim {
    init() {}
    step() {}
    draw() {
      const p = this.t % 10, big = p < 2 || (p >= 3 && p < 5);   // Un battement par seconde
      const shape = big ? ['..##....##..', '.####..####.', '############', '############', '############', '.##########.', '..########..', '...######...', '....####....', '.....##.....']
        : ['.##....##.', '####..####', '##########', '##########', '.########.', '..######..', '...####...', '....##....'];
      const x0 = (AN - shape[0].length) / 2, y0 = (AN - shape.length) / 2;
      shape.forEach((l, y) => [...l].forEach((ch, x) => { if (ch === '#') this.put((y0 + y) * AN + x0 + x, 0xFF3B5C, big ? 1 : .75); }));
    }
  },

  fire: class extends Anim {
    init() { this.heat = new Array(ANN).fill(0); }
    step() {
      for (let x = 0; x < AN; x++) this.heat[(AN - 1) * AN + x] = this.t >= this.fin - 15 ? 0 : this.frnd(0, 1) < .85 ? this.frnd(.75, 1) : this.frnd(.3, .6);
      for (let y = 0; y < AN - 1; y++) for (let x = 0; x < AN; x++) {
        const sx = clampi(x + this.irnd(-1, 1), 0, AN - 1);
        this.heat[y * AN + x] = max(0, this.heat[(y + 1) * AN + sx] - this.frnd(0, .16));
      }
    }
    draw() { this.heat.forEach((v, i) => { if (v > .12) this.put(i, hsl(round(v * 52), 1, (32 + v * 36) / 100), min(1, v * 1.5)); }); }
  },

  life: class extends Anim {
    init() {
      this.date = this.heure(); this.phase = 0; this.seen = new Set(); this.cells = new Array(ANN).fill(false);
      for (const i of this.date) this.cells[i] = true;
      this.seme();
    }
    seme() { for (let k = 0; k < 22; k++) this.cells[this.irnd(0, ANN - 1)] = true; }
    next() {
      this.cells = this.cells.map((on, i) => {
        const x = i % AN, y = floor(i / AN);
        let n = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && this.cells[((y + dy + AN) % AN) * AN + (x + dx + AN) % AN]) n++;
        return n === 3 || (n === 2 && on);
      });
    }
    step() {
      const reste = this.fin - 16 - this.t;   // L'heure est reformée 16 images avant la fin
      if (this.t <= 8) return;
      if (reste >= 12) {
        this.phase = 1; this.next();
        const key = this.cells.map(Number).join('');
        if (this.cells.filter(Boolean).length < 3 || this.seen.has(key)) { this.seen.clear(); this.seme(); } else this.seen.add(key);   // Figé : de nouvelles graines
      } else if (reste >= 0) {
        if (this.phase === 1) { this.phase = 2; this.todo = new Array(ANN).fill(false); for (const i of this.date) this.todo[i] = true; }
        const extra = [], miss = [];
        for (let i = 0; i < ANN; i++) { if (this.cells[i] && !this.todo[i]) extra.push(i); if (this.todo[i] && !this.cells[i]) miss.push(i); }
        for (const [cases, v] of [[extra, false], [miss, true]]) for (let n = Math.ceil(cases.length / (reste + 1)); n > 0; n--) this.cells[cases.splice(this.irnd(0, cases.length - 1), 1)[0]] = v;
      } else this.phase = 3;
    }
    draw() {
      const warm = this.phase === 0 || this.phase === 3;
      this.cells.forEach((on, i) => { if (on) this.put(i, warm || (this.phase === 2 && this.todo[i]) ? WARM : 0x7FE7FF, 1); });
    }
  },

  // Une galaxie à deux bras naît au centre, tourne de plus en plus vite, puis s'ouvre et découvre l'heure
  spiral: class extends Anim {
    init() { this.date = new Set(this.heure()); }
    step() {}
    draw() {
      const u = this.t / this.fin, bord = u * 80, trou = (u - .68) * 80, tour = 2 * PI * (2 * u + 6 * u * u);
      for (let i = 0; i < ANN; i++) {
        const x = i % AN - 7.5, y = floor(i / AN) - 7.5, d = hypot(x, y);
        if (d < trou) { if (this.date.has(i)) this.put(i, WARM, 1); continue; }
        if (d > bord) continue;
        const bras = .5 + .5 * cos(2 * atan2(y, x) + d * .75 - tour), a = trou > 0 && d - trou < 1.2 ? 1 : bras * bras;
        if (a > .04) this.put(i, d < 1 ? 0xFFFFFF : hsl(floor(200 + d * 17 + u * 360), 1, .5 + .2 * a), a);
      }
    }
  },

  storm: class extends Anim {
    init() { this.drops = []; this.bolt = []; this.flash = 0; }
    step() {
      if (this.t < this.fin - 20) for (let k = 0; k < 2; k++) if (this.frnd(0, 1) < .8) this.drops.push(this.frnd(0, 1) < .75 ? { x: this.irnd(0, AN + 4), y: 0 } : { x: AN - 1, y: this.irnd(0, 8) });
      this.drops = this.drops.filter((d) => { d.y += 1; d.x -= .5; return d.y < AN + 2 && d.x > -2; });
      if (this.flash > 0) this.flash--;
      else if (this.t < this.fin - 20 && this.frnd(0, 1) < .025) {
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
      this.grains = this.top.length; this.moved = 0;
    }
    step() { if (this.moved < this.grains) this.moved++; }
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
    init() { this.date = this.heure(); }
    step() {}
    draw() { const a = .08 + .92 * (.5 - .5 * cos(2 * PI * this.t / (30 * 5))); for (const i of this.date) this.put(i, WARM, a); }
  },

  // Un disque arc-en-ciel remplit la face depuis le centre, s'éteint, puis recommence une fois depuis le noir
  burst: class extends Anim {
    init() { this.keep = new Set(this.heure()); }
    step() {}
    draw() {
      const moitie = this.fin / 2, u = this.t % moitie, r = u * 24 / moitie, fondu = min(1, (moitie - u) / 30);
      for (let i = 0; i < ANN; i++) {
        const d = hypot(i % AN - 7.5, floor(i / AN) - 7.5);
        if (d > r) continue;
        const hue = (round(d * 24) - this.t * 4 + (this.t < moitie ? 0 : 180) + 3600) % 360;
        if (this.keep.has(i)) this.put(i, 0xFFFFFF, fondu); else this.put(i, hsl(hue, 1, .6), (r - d < 1.5 ? 1 : .65) * fondu);
      }
    }
  },

  ripple: class extends Anim {
    init() { this.waves = []; this.date = this.heure(); }
    step() {
      if (this.t < this.fin - 40 && (this.frnd(0, 1) < .06 || !this.waves.length)) this.waves.push({ x: this.frnd(2, 13), y: this.frnd(2, 13), age: 0 });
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
    init() { this.date = new Set(this.heure()); }
    step() {}
    draw() {
      const w = 2 * PI * this.t / this.fin, tour = floor(this.t * 360 / this.fin);   // Vagues entières : le cycle se referme sans saut
      for (let i = 0; i < ANN; i++) {
        const x = i % AN, y = floor(i / AN);
        const v = sin(x * .4 + w * 2) + sin(y * .3 + w * 3) + sin((x + y) * .25 + w) + sin(hypot(x - 8, y - 8) * .5 - w * 3);
        if (this.date.has(i)) this.put(i, 0xFFFFFF, 1); else this.put(i, hsl((round((v + 4) * 45) + tour) % 360, .95, .55), .55);
      }
    }
  },

  warp: class extends Anim {
    init() { this.stars = []; this.keep = this.heure(); this.fade = 0; }
    step() {
      const running = this.t < 30 * 6;
      if (running) for (let k = 0; k < 3; k++) this.stars.push({ a: this.frnd(0, 2 * PI), d: this.frnd(0, 1.5), p: 0, v: this.frnd(.05, .15) });
      this.stars = this.stars.filter((s) => { s.p = s.d; s.d += s.v; s.v *= 1.12; return s.d < 14; });
      if (!running && this.fade < 1) this.fade = min(1, this.fade + .05);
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
      this.flip = !this.flip;
      const a = this.heure(), b = this.h.casesDansCinqMinutes();
      const [from, to] = this.flip ? [a, b] : [b, a];
      this.on = new Set(from); this.gone = from.filter((i) => !to.includes(i)); this.come = to.filter((i) => !from.includes(i));
      this.parts = []; this.sparks = []; this.wait = 12;
    }
    step() {
      if (this.wait > 0) { this.wait--; return; }
      if (this.gone.length) { const [i] = this.gone.splice(this.irnd(0, this.gone.length - 1), 1); this.on.delete(i); this.parts.push({ x: i % AN, y: floor(i / AN), life: 8 }); }
      else if (this.come.length) { const [i] = this.come.splice(this.irnd(0, this.come.length - 1), 1); this.on.add(i); this.sparks.push({ i, life: 4 }); }
      this.parts = this.parts.filter((p) => { p.y += .5; p.x += this.frnd(-.3, .3); return --p.life > 0 && p.y < AN; });
      this.sparks = this.sparks.filter((s) => --s.life > 0);
    }
    draw() {
      for (const i of this.on) this.put(i, WARM, 1);
      for (const p of this.parts) { const x = round(p.x); if (x >= 0 && x < AN) this.put(floor(p.y) * AN + x, 0xC9A86A, p.life / 8); }
      for (const s of this.sparks) this.put(s.i, 0xFFFFFF, 1);
    }
  },

  // Quatre passages : vers la droite, vers le bas, vers la gauche, vers le haut. La barre colore au passage les lettres de l'heure, toujours affichée
  wipe: class extends Anim {
    init() { this.date = new Set(this.heure()); }
    step() {}
    draw() {
      const quart = this.fin / 4, bx = floor((this.t % quart) / 2) - 2, pass = floor(this.t / quart);
      for (const i of this.date) this.put(i, WARM, 1);
      for (let y = 0; y < AN; y++) for (let k = 0; k < 4; k++) {
        const x = bx - k, p = pass < 2 ? x : AN - 1 - x, i = pass % 2 ? p * AN + y : y * AN + p;
        if (x >= 0 && x < AN) this.put(i, hsl(185 + y * 6 + pass * 60, 1, .65), this.date.has(i) ? 1 : 1 - k * .25);
      }
    }
  },

  aurora: class extends Anim {
    init() { this.date = this.heure(); }
    step() {}
    draw() {
      const w = 2 * PI * this.t / this.fin;
      for (let x = 0; x < AN; x++) {
        const c = 5 + 2.5 * sin(x * .35 + w) + 1.5 * sin(x * .8 - w);
        const hue = round(130 + 60 * (.5 + .5 * sin(x * .2 + w)));
        for (let y = 0; y < AN; y++) { const e = abs(y - c); if (e <= 3.2) this.put(y * AN + x, hsl(hue > 165 ? hue + 90 : hue, .9, .58), (1 - e / 3.2) * .8); }
      }
      for (const i of this.date) this.put(i, WARM, 1);
    }
  },

  daylight: class extends Anim {
    init() { this.date = this.heure(); }
    step() {}
    draw() {
      const nuit = hsl(225, .7, .45), jour = hsl(48, 1, .92);
      const stops = [[0, nuit, .45], [6, nuit, .45], [7.5, hsl(15, 1, .68), .9], [10, jour, 1], [17, jour, 1], [19, hsl(32, 1, .62), .95], [21.5, hsl(265, .6, .62), .7], [23, nuit, .45], [24, nuit, .45]];
      const h = (6 + this.t * 24 / this.fin) % 24;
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
export const creerAnimation = (def, horloge) => new CLASSES[def.cle](horloge, def.ips);
