// Dessine une horloge sur un <canvas> : boîtier, face noire, lettres éteintes et allumées
import { GRILLE } from './donnees.js';
import { couleursEcran } from './horloge.js';

export const BOITIERS = { noir: '#26262A', ivoire: '#E9E0CC', sauge: '#8E9E86', bordeaux: '#6B2430' };
const LETTRES = GRILLE.flatMap((l) => Array.from(l));

export class Cadran {
  constructor(canvas, boitier = 'noir') {
    this.canvas = canvas; this.boitier = boitier; this.couleurs = null;
    new ResizeObserver(() => this.dessiner()).observe(canvas);
  }
  montrer(leds) { this.couleurs = couleursEcran(leds); this.dessiner(); }
  dessiner() {
    const cote = this.canvas.clientWidth, dpr = Math.min(2, devicePixelRatio || 1);
    if (!cote || !this.couleurs) return;
    if (this.canvas.width !== Math.round(cote * dpr)) this.canvas.width = this.canvas.height = Math.round(cote * dpr);
    const c = this.canvas.getContext('2d');
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, cote, cote);
    const bord = cote * .022, marge = cote * .085, pas = (cote - 2 * marge) / 16;
    c.fillStyle = BOITIERS[this.boitier];
    c.beginPath(); c.roundRect(0, 0, cote, cote, cote * .03); c.fill();
    c.fillStyle = '#0B0B0C';
    c.beginPath(); c.roundRect(bord, bord, cote - 2 * bord, cote - 2 * bord, cote * .016); c.fill();
    c.font = `600 ${pas * .66}px "Avenir Next", "Segoe UI", Roboto, "Helvetica Neue", sans-serif`;
    c.textAlign = 'center'; c.textBaseline = 'middle';
    const place = (i) => [marge + (i % 16 + .5) * pas, marge + (Math.floor(i / 16) + .54) * pas];
    // Lueur sous les lettres allumées
    c.globalCompositeOperation = 'lighter';
    this.couleurs.forEach((v, i) => {
      if (!v) return;
      const [x, y] = place(i), g = c.createRadialGradient(x, y, 0, x, y, pas);
      g.addColorStop(0, v.replace(')', ',.34)').replace('rgb', 'rgba')); g.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = g; c.fillRect(x - pas, y - pas, 2 * pas, 2 * pas);
    });
    c.globalCompositeOperation = 'source-over';
    LETTRES.forEach((l, i) => { const [x, y] = place(i); c.fillStyle = this.couleurs[i] || '#2F2F33'; c.fillText(l, x, y); });
  }
}

// Photos dont la face a été vidée de ses lettres : la grille y est posée en perspective.
// grille : centre des lettres des quatre coins (haut gauche, haut droite, bas droite, bas gauche), en pixels de l'image
const PHOTOS = {
  original: { grille: [[402, 190], [1051, 190], [1047, 839], [406, 839]], eteintes: 'rgba(214,196,178,.42)' },
  mini: { largeur: 720, grille: [[174, 208], [355, 199], [353, 398], [176, 412]], eteintes: 'rgba(196,196,196,.3)', lueur: .2 },
  xxl: { grille: [[649, 141], [1021, 102], [1022, 536], [650, 540]], eteintes: 'rgba(226,212,192,.55)' },
};

// Transformation CSS qui envoie un carré de côté c sur quatre points
function perspective(c, [[x0, y0], [x1, y1], [x2, y2], [x3, y3]]) {
  const sx = x0 - x1 + x2 - x3, sy = y0 - y1 + y2 - y3, dx1 = x1 - x2, dx2 = x3 - x2, dy1 = y1 - y2, dy2 = y3 - y2;
  const det = dx1 * dy2 - dx2 * dy1, g = (sx * dy2 - dx2 * sy) / det, h = (dx1 * sy - sx * dy1) / det;
  return `matrix3d(${[(x1 - x0 + g * x1) / c, (y1 - y0 + g * y1) / c, 0, g / c, (x3 - x0 + h * x3) / c, (y3 - y0 + h * y3) / c, 0, h / c, 0, 0, 1, 0, x0, y0, 0, 1].join()})`;
}

export class CadranPhoto {
  constructor(cadre) {
    this.photo = PHOTOS[cadre.dataset.photo]; this.cadre = cadre; this.image = cadre.querySelector('img'); this.couleurs = null;
    this.canvas = document.createElement('canvas');
    this.canvas.setAttribute('aria-hidden', 'true');
    cadre.append(this.canvas);
    new ResizeObserver(() => this.dessiner()).observe(cadre);
  }
  montrer(leds) { this.couleurs = couleursEcran(leds); this.dessiner(); }
  dessiner() {
    if (!this.couleurs || !this.cadre.clientWidth) return;
    const k = this.cadre.clientWidth / (this.photo.largeur || 1448), points = this.photo.grille.map((p) => p.map((v) => v * k));
    // Le canevas dépasse la grille d'une lettre de chaque côté, pour les lueurs
    const pas = Math.max(4, Math.round((points[1][0] - points[0][0]) / 15 * Math.min(2, devicePixelRatio || 1) * 1.5)), cote = pas * 17;
    if (this.canvas.width !== cote) this.canvas.width = this.canvas.height = cote;
    this.canvas.style.width = this.canvas.style.height = `${cote}px`;
    // Le carré intérieur (centres des lettres) va sur la grille de la photo : décaler l'origine d'une lettre
    this.canvas.style.transform = `${perspective(pas * 15, points)} translate(${-pas}px,${-pas}px)`;
    const c = this.canvas.getContext('2d');
    c.clearRect(0, 0, cote, cote);
    c.textAlign = 'center'; c.textBaseline = 'middle';
    LETTRES.forEach((l, i) => {
      const x = (i % 16 + 1) * pas, y = (Math.floor(i / 16) + 1.03) * pas, v = this.couleurs[i];
      if (v) {
        const g = c.createRadialGradient(x, y, 0, x, y, pas);
        g.addColorStop(0, v.replace(')', `,${this.photo.lueur || .4})`).replace('rgb', 'rgba')); g.addColorStop(1, v.replace(')', ',0)').replace('rgb', 'rgba'));
        c.fillStyle = g; c.fillRect(x - pas, y - pas, 2 * pas, 2 * pas);
      }
      c.font = `${v ? 600 : 400} ${pas * .62}px "Avenir Next", "Segoe UI", Roboto, "Helvetica Neue", sans-serif`;
      c.fillStyle = v ? `color-mix(in srgb, ${v} 72%, white)` : this.photo.eteintes;
      c.fillText(l, x, y);
    });
  }
}
