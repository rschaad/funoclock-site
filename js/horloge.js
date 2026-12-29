// Horloge simulée : même comportement que le firmware, sans la carte.
// donnees.js vient du firmware (tools/site.py) : grille, mots, phrases, liste des animations, réglages d'usine.
// Le reste est la traduction de words.ino, display.ino, phrases.ino, animations.ino et web.ino.
// Après un changement dans l'un d'eux : tools/tests/simulation.py compare les deux, image par image.
import { MOTS, HEURES, PHRASES, REGLAGES_WEB, CONSTANTES, USINE, VERSION } from './donnees.js';
import { creerAnimation, ANIMATIONS } from './animations.js';

const ent = (v) => { const n = parseInt(v, 10); return Number.isNaN(n) ? 0 : n; };
const borne = (v, min, max) => Math.min(max, Math.max(min, v));
const suite = ([l, c, n]) => Array.from({ length: n }, (_, i) => l * 16 + c + i);

// Correction gamma de la bibliothèque des LED
const GAMMA = Array.from({ length: 256 }, (_, i) => Math.floor(Math.pow(i / 255, 2.6) * 255 + 0.5));
const gamma = ([r, g, b]) => [GAMMA[r], GAMMA[g], GAMMA[b]];

// Adafruit_NeoPixel::ColorHSV
function hsv(teinte, sat, val) {
  const t = Math.floor(((teinte & 0xffff) * 1530 + 32768) / 65536);
  let r = 0, g = 0, b = 0;
  if (t < 255) { r = 255; g = t; } else if (t < 510) { r = 510 - t; g = 255; }
  else if (t < 765) { g = 255; b = t - 510; } else if (t < 1020) { g = 1020 - t; b = 255; }
  else if (t < 1275) { r = t - 1020; b = 255; } else if (t < 1530) { r = 255; b = 1530 - t; } else r = 255;
  return [r, g, b].map((v) => ((((v * (1 + sat)) >> 8) + 255 - sat) * (1 + val)) >> 8);
}

// Mots de l'heure (cases de la grille), dans l'ordre de lecture ; les points des minutes à part
export function motsHeure(heure, minute) {
  const tranche = Math.floor(minute / 5);
  const h = (heure + (tranche >= 7 ? 1 : 0)) % 24, h12 = h % 12;
  const noms = ['il', 'est'];
  const fin = [[], ['cinq'], ['dix'], ['et', 'quart'], ['vingt'], ['vingt', 'cinq'], ['et', h12 ? 'demie' : 'demi'],
    ['moins', 'vingt', 'cinq'], ['moins', 'vingt'], ['moins', 'le', 'quart'], ['moins', 'dix'], ['moins', 'cinq']][tranche];
  const mots = noms.map((n) => suite(MOTS[n]));
  mots.push(suite(HEURES[h === 12 ? 12 : h12]));
  if (h12) mots.push(suite(MOTS[h12 === 1 ? 'heure' : 'heures']));
  mots.push(...fin.map((n) => suite(MOTS[n])));
  return { mots, points: suite(MOTS.dots).slice(0, minute % 5) };
}

// options : reglages (config.json), maintenant() en secondes UTC, millis(), hasard(a, b) entier dans [a, b[
export class Horloge {
  constructor({ reglages, maintenant, millis, hasard } = {}) {
    const debut = Date.now();
    this.maintenant = maintenant || (() => Math.floor(Date.now() / 1000));
    this.millis = millis || (() => Date.now() - debut);
    this.hasard = hasard || ((a, b) => a + Math.floor(Math.random() * (b - a)));
    this.reglages = structuredClone(reglages || USINE);
    this.leds = Array.from({ length: 256 }, () => [0, 0, 0]);
    this.changements = 0;   // Augmente à chaque nouvelle image : inutile de redessiner l'écran sinon
    this.heure = -1; this.minute = -1; this.redessiner = false;
    this.phrase = -1; this.phraseEntiere = false; this.phraseForcee = false; this.phraseSource = 0;
    this.entiereDepuis = 0; this.entiereProchaine = 0; this.phraseVue = 0;
    this.manuelle = -1; this.manuelleA = 0; this.manuelleMs = 0;
    this.auHasard = -1; this.auHasardA = 0; this.auHasardCommence = false; this.auHasardPrecedente = -1;
    this.anim = null; this.animIndex = -1; this.animVitesse = 1; this.animReste = 0; this.animDernier = 0; this.animDebut = 0;
    this.animPlanifiee = false; this.planDernier = 0; this.planCommence = false; this.planPosition = -1;
    this.images = 0; this.imagesDepuis = 0; this.ips = 0;
    this.regles = [];
    this.lireRegles(this.texte('phrases', 'rules', ''), true);
    const v = parseFloat((this.reglages.animation || {}).speed);
    if (v >= 0.1 && v <= 4) this.animVitesse = v;
  }

  // ---------- Réglages et heure
  texte(groupe, cle, defaut) { const v = (this.reglages[groupe] || {})[cle]; return typeof v === 'string' ? v : defaut; }
  nombre(groupe, cle, defaut) { const v = (this.reglages[groupe] || {})[cle]; return v === undefined || v === null ? defaut : ent(v); }
  epoqueLocale() { return this.maintenant() + (ent(this.reglages.timezone) + ent(this.reglages.dst)) * 3600; }
  dateLocale(decalage = 0) { return new Date((this.epoqueLocale() + decalage) * 1000); }   // À lire avec getUTC...()

  // ---------- Affichage (display.ino)
  luminosite(partie) { return ent(this.reglages.brightness.day[partie]); }
  couleur(nom, niveau) { const c = this.reglages.colors[nom] || {}; return gamma(['r', 'g', 'b'].map((k) => Math.trunc(ent(c[k]) * niveau) & 255)); }
  couleurPhrases(niveau) {
    return this.reglages.colors.phrases ? this.couleur('phrases', niveau) : gamma([255, 214, 10].map((v) => Math.trunc(v * niveau)));
  }
  couleurDynamique(valeur, etendue, lum) {
    const c = this.reglages.colors;
    return gamma(hsv(Math.trunc(65536 * valeur / etendue) + Math.trunc(65535 * ent(c.offset) / 360), ent(c.saturation), lum));
  }
  peindre(cases, couleur) { for (const i of cases) this.leds[i] = couleur; }
  casesPhrase(k) { return k < 0 ? [] : PHRASES[k].mots.flatMap(([i, n]) => Array.from({ length: n }, (_, j) => i + j)); }
  phraseAvecHeure() { return this.phrase >= 0 && !PHRASES[this.phrase].entiere ? this.phrase : -1; }

  montrerHeure() {
    const lum = this.luminosite('hours'), niveau = lum / 255;
    this.changements++;
    this.leds.fill(this.couleur('back', this.luminosite('back') / 255));
    if (this.phraseEntiere && this.phrase >= 0) { this.peindre(this.casesPhrase(this.phrase), this.couleurPhrases(niveau)); return; }
    const mode = ent(this.reglages.colors.hourmin_mode), dyn = mode === 1, theme = mode === 2 && !!this.reglages.colors.theme_hours, { heure: h, minute: m } = this;
    const cHeure = dyn ? this.couleurDynamique(h % 12, 12, lum) : this.couleur(theme ? 'theme_hours' : 'hours_on', niveau);
    const cMinutes = dyn ? this.couleurDynamique(Math.floor(m / 5), 12, lum) : this.couleur(theme ? 'theme_minutes' : 'minutes_on', niveau);
    const cPoints = dyn ? this.couleurDynamique(m % 5, 5, lum) : this.couleur(theme ? 'theme_seconds' : 'seconds_on', niveau);
    const { mots, points } = motsHeure(h, m);
    const motsDeHeure = (h + (m >= 35 ? 1 : 0)) % 12 ? 4 : 3;
    mots.forEach((mot, i) => this.peindre(mot, i < motsDeHeure ? cHeure : cMinutes));
    this.peindre(points, cPoints);
    this.peindre(this.casesPhrase(this.phraseAvecHeure()), this.couleurPhrases(niveau));
  }

  // ---------- Phrases (phrases.ino)
  lireRegles(texte, appliquer) {
    const regles = [];
    for (let debut = 0; debut < texte.length;) {
      let fin = texte.indexOf(';', debut);
      if (fin < 0) fin = texte.length;
      const m = /^([a-z0-9-]{1,31})\|(.)(\d{1,8})\|(\d{1,4})\|(\d{1,4})\|([01])$/s.exec(texte.slice(debut, fin));
      debut = fin + 1;
      if (!m) return false;
      const [f, t] = [ent(m[4]), ent(m[5])], phrase = PHRASES.findIndex((p) => p.cle === m[1]);
      if (phrase < 0 || f / 100 >= 24 || f % 100 > 59 || t / 100 >= 24 || t % 100 > 59) return false;
      let quand = 0;
      if (m[2] === 'd') { for (const c of m[3]) { if (c > '6') return false; quand |= 1 << +c; } }
      else if (m[2] === 'a') { quand = ent(m[3]); if (quand < 100 || quand >= 1300 || quand % 100 < 1 || quand % 100 > 31) return false; }
      else return false;
      const minutes = (v) => Math.floor(v / 100) * 60 + v % 100;
      regles.push({ phrase, genre: m[2], quand, de: minutes(f), a: minutes(t), active: m[6] === '1' });
      if (regles.length > CONSTANTES.PHRASE_MAX_RULES) return false;
    }
    if (appliquer) { this.regles = regles; this.phraseForcee = true; }
    return true;
  }
  jourDeRegle(r, epoque) {
    const d = new Date(epoque * 1000);
    if (r.genre === 'd') return !!(r.quand & (1 << d.getUTCDay()));
    const an = d.getUTCFullYear(), bissextile = (an % 4 === 0 && an % 100 !== 0) || an % 400 === 0;
    return (d.getUTCMonth() + 1) * 100 + d.getUTCDate() === (r.quand === 229 && !bissextile ? 228 : r.quand);
  }
  regleActive(r, e) {
    if (!r.active) return false;
    const minute = Math.floor((e % 86400) / 60);
    if (r.de === r.a) return this.jourDeRegle(r, e);
    if (r.de < r.a) return minute >= r.de && minute < r.a && this.jourDeRegle(r, e);
    return (minute >= r.de && this.jourDeRegle(r, e)) || (minute < r.a && this.jourDeRegle(r, e - 86400));
  }
  phraseAuHasard() {
    if (this.nombre('phrases', 'rnd_enabled', 0) !== 1 || this.pauseDeNuit()) { this.auHasard = -1; return -1; }
    const ms = this.millis();
    if (this.auHasard >= 0) {
      if (ms - this.auHasardA < this.nombre('phrases', 'rnd_duration', 2) * 60000) return this.auHasard;
      this.auHasard = -1;
    }
    if (this.auHasardCommence && ms - this.auHasardA < this.nombre('phrases', 'rnd_every', 60) * 60000) return -1;
    const liste = this.texte('phrases', 'rnd_list', '').split(',');
    const choix = PHRASES.map((_, k) => k).filter((k) => liste.includes(PHRASES[k].cle));
    if (!choix.length) return -1;
    let n = this.hasard(0, choix.length);
    if (choix.length > 1 && choix[n] === this.auHasardPrecedente) n = (n + 1) % choix.length;
    this.auHasard = this.auHasardPrecedente = choix[n];
    this.auHasardA = ms; this.auHasardCommence = true;
    return this.auHasard;
  }
  choisirPhrase() {
    if (this.manuelle >= 0) {
      if (this.millis() - this.manuelleA < this.manuelleMs) { this.phraseSource = 1; return this.manuelle; }
      this.manuelle = -1;
    }
    const e = this.epoqueLocale();
    const actives = [...new Set(this.regles.filter((r) => this.regleActive(r, e)).map((r) => r.phrase))];
    if (actives.length) { this.phraseSource = 2; return actives[Math.floor(e / 60) % actives.length]; }
    const r = this.phraseAuHasard();
    this.phraseSource = r >= 0 ? 3 : 0;
    return r;
  }
  suivrePhrase() {
    const ms = this.millis();
    if (!this.phraseForcee && ms - this.phraseVue < 200) return;
    this.phraseVue = ms;
    if (this.phraseForcee || !this.phraseEntiere) {
      this.phraseForcee = false;
      const voulue = this.choisirPhrase();
      if (voulue !== this.phrase) { this.phrase = voulue; this.phraseEntiere = false; this.entiereProchaine = ms; this.redessiner = true; }
    }
    if (this.phrase < 0 || !PHRASES[this.phrase].entiere) return;
    if (this.phraseEntiere) {
      if (ms - this.entiereDepuis >= CONSTANTES.PHRASE_FULL_MS) {
        this.phraseEntiere = false; this.entiereProchaine = this.entiereDepuis + CONSTANTES.PHRASE_EVERY_MS; this.redessiner = true;
      }
    } else if (!this.anim && ms >= this.entiereProchaine) { this.phraseEntiere = true; this.entiereDepuis = ms; this.redessiner = true; }
  }

  // ---------- Animations (animations.ino)
  // Cases de l'heure et de la phrase courte, telles que les animations les reprennent
  casesHeure(heure = this.heure, minute = this.minute) {
    const { mots, points } = heure >= 0 ? motsHeure(heure, minute) : { mots: [suite(MOTS.il), suite(MOTS.est)], points: [] };
    return [...mots.flat(), ...this.casesPhrase(this.phraseAvecHeure()), ...points];
  }
  casesDansCinqMinutes() { const d = this.dateLocale(300); return this.casesHeure(d.getUTCHours(), d.getUTCMinutes()); }
  lancerAnimation(index, planifiee = false) {
    this.animPlanifiee = planifiee;
    this.anim = creerAnimation(ANIMATIONS[index], this);
    this.animIndex = index;
    this.anim.commence();
    this.animReste = 0; this.animDernier = this.animDebut = this.millis(); this.ips = 0;
    this.dessinerAnimation();
  }
  arreterAnimation() {
    if (!this.anim) return;
    this.anim = null; this.animIndex = -1; this.animPlanifiee = false; this.redessiner = true;
  }
  dessinerAnimation() {
    const image = this.anim.image(), lum = this.luminosite('hours') / 255;
    let total = 0;
    const rgb = image.map((p) => {
      if (!p) return [0, 0, 0];
      const a = borne(p[1], 0, 1) * lum;
      const c = [p[0] >> 16 & 255, p[0] >> 8 & 255, p[0] & 255].map((v) => GAMMA[Math.trunc(v * a)]);
      total += c[0] + c[1] + c[2];
      return c;
    });
    const ma = total * 20 / 255, limite = ma > CONSTANTES.ANIM_MAX_MA ? CONSTANTES.ANIM_MAX_MA / ma : 1;
    this.changements++;
    this.leds = rgb.map((c) => c.map((v) => Math.trunc(v * limite)));
  }
  suivreAnimation() {
    const ms = this.millis(), def = ANIMATIONS[this.animIndex];
    if (ms - this.animDebut > CONSTANTES.ANIM_TIMEOUT_MS) { this.arreterAnimation(); return; }
    const dt = Math.min(200, ms - this.animDernier); this.animDernier = ms;
    this.animReste += dt * this.animVitesse;
    const tic = 1000 / def.ips;
    let pas = 0;
    while (this.animReste >= tic && pas < 4) { this.animReste -= tic; this.anim.avance(); pas++; }
    if (pas === 4) this.animReste = 0;
    if (this.animPlanifiee) {
      const duree = ms - this.animDebut;
      if (this.anim.cycles >= 1 || duree > CONSTANTES.ANIM_CYCLE_MAX_MS) { this.arreterAnimation(); return; }
    }
    if (!pas) return;
    this.dessinerAnimation();
    this.images++;
    if (ms - this.imagesDepuis >= 2000) { this.ips = this.images * 1000 / (ms - this.imagesDepuis); this.images = 0; this.imagesDepuis = ms; }
  }
  pauseDeNuit() {
    const de = this.nombre('animation', 'pause_start', 23), a = this.nombre('animation', 'pause_end', 7);
    if (de === a) return false;
    const h = this.dateLocale().getUTCHours();
    return de < a ? h >= de && h < a : h >= de || h < a;
  }
  prochaineAnimation() {
    if (this.nombre('animation', 'enabled', 0) !== 1 || !this.planCommence || this.pauseDeNuit()) return -1;
    return Math.max(0, this.nombre('animation', 'interval', 30) - Math.floor((this.millis() - this.planDernier) / 1000));
  }
  planifierAnimation() {
    if (!this.planCommence) { this.planCommence = true; this.planDernier = this.millis(); }   // À l'allumage : l'heure d'abord, pendant un intervalle entier
    if (this.nombre('animation', 'enabled', 0) !== 1 || this.pauseDeNuit()) { if (this.animPlanifiee) this.arreterAnimation(); return; }
    if (this.phraseEntiere || this.anim) return;
    if (this.millis() - this.planDernier < this.nombre('animation', 'interval', 30) * 1000) return;
    const liste = this.texte('animation', 'list', '');
    const choix = ANIMATIONS.map((_, k) => k).filter((k) => liste === '' || liste.split(',').includes(ANIMATIONS[k].cle));
    if (!choix.length) return;
    let n;
    if (this.texte('animation', 'order', 'seq') === 'random') {
      n = choix[this.hasard(0, choix.length)];
      if (choix.length > 1 && n === this.planPosition) n = choix[(choix.indexOf(n) + 1) % choix.length];
    } else n = choix.find((k) => k > this.planPosition) ?? choix[0];
    this.planPosition = n; this.planDernier = this.millis();
    this.lancerAnimation(n, true);
  }

  // ---------- Boucle principale (horloge.ino), à appeler souvent
  boucle() {
    this.suivrePhrase();
    this.planifierAnimation();
    if (this.anim) { this.suivreAnimation(); return; }
    const d = this.dateLocale(), h = d.getUTCHours(), m = d.getUTCMinutes();
    if (this.heure === h && this.minute === m && !this.redessiner) return;
    this.redessiner = false; this.heure = h; this.minute = m;
    this.montrerHeure();
  }

  // ---------- API de l'horloge (web.ino, phrases.ino, animations.ino) : { statut, json } ou { redemarre }
  requete(chemin, args = null) {
    const ok = (json) => ({ statut: 200, json }), refus = (error) => ({ statut: 400, json: { error } });
    switch (chemin) {
      case '/config.json': return ok(structuredClone(this.reglages));
      case '/frame.json': return ok({ time_set: true, date: this.dateLocale().toISOString().slice(0, 19).replace('T', ' '),
        leds: this.leds.map((c) => c.map((v) => v.toString(16).padStart(2, '0')).join('')).join('') });
      case '/getLightLevel.json': return ok({ average: 0, last: 0, sensor: false });
      case '/phrases.json': return ok({ ...this.etatPhrases(), list: PHRASES.map((p) => ({ key: p.cle, label: p.nom, full: p.entiere })) });
      case '/animations.json': return ok({ ...this.etatAnimations(), list: ANIMATIONS.map((a) => ({ key: a.cle, label: a.nom })) });
      case '/phrase': {
        if (args.action === 'show') {
          const k = PHRASES.findIndex((p) => p.cle === args.name), minutes = ent(args.minutes);
          if (k < 0 || minutes < 1 || minutes > 1440) return refus('phrase ou duree inconnue');
          this.manuelle = k; this.manuelleA = this.millis(); this.manuelleMs = minutes * 60000; this.phrase = -1;
          this.arreterAnimation();
        } else if (args.action === 'stop') this.manuelle = -1;
        else return refus('action inconnue');
        this.phraseForcee = true;
        this.suivrePhrase();
        return ok(this.etatPhrases());
      }
      case '/animation': {
        const v = parseFloat(args.speed);
        if (v >= 0.1 && v <= 4 && v !== this.animVitesse) {
          this.animVitesse = v;
          this.reglages.animation = { ...this.reglages.animation, speed: v.toFixed(2) };
        }
        if (args.action === 'start') {
          const k = ANIMATIONS.findIndex((a) => a.cle === args.name);
          if (k < 0) return refus('animation inconnue');
          this.lancerAnimation(k);
        } else if (args.action === 'stop') this.arreterAnimation();
        return ok(this.etatAnimations());
      }
      case '/config': return this.regler(args);
    }
    return { statut: 404, json: {} };
  }
  etatPhrases() {
    const source = this.phrase >= 0 ? this.phraseSource : 0;
    const reste = this.phraseSource === 1 && this.manuelle >= 0 ? Math.trunc((this.manuelleMs - (this.millis() - this.manuelleA)) / 1000) : -1;
    return { current: this.phrase >= 0 ? PHRASES[this.phrase].cle : '', source: ['', 'manual', 'rule', 'random'][source], left: reste, max_rules: CONSTANTES.PHRASE_MAX_RULES };
  }
  etatAnimations() {
    const def = ANIMATIONS[this.animIndex];
    return { running: def ? def.cle : '', speed: +this.animVitesse.toFixed(2), fps: def ? +this.ips.toFixed(1) : 0, target_fps: def ? +(def.ips * this.animVitesse).toFixed(1) : 0,
      scheduled: this.animPlanifiee, next_in: this.prochaineAnimation(), night: this.nombre('animation', 'enabled', 0) === 1 && this.pauseDeNuit() };
  }
  regler(args) {
    const s = this.reglages, rempli = (k) => args[k] !== undefined && args[k] !== '';
    const groupe = (...noms) => noms.reduce((o, n) => (o[n] ??= {}), s);
    const regles = args.phr_rules;
    if (regles !== undefined && (new TextEncoder().encode(regles).length > 1400 || !this.lireRegles(regles, false))) return { statut: 400, json: { error: 'regles de phrases invalides' } };
    let redemarre = args.restart === '1';
    if (rempli('hostname') && s.hostname !== args.hostname) { s.hostname = args.hostname; redemarre = true; }
    for (const r of REGLAGES_WEB) if (rempli(r.arg)) groupe(...r.chemin.slice(0, -1))[r.chemin.at(-1)] = r.max < 0 ? args[r.arg] : String(borne(ent(args[r.arg]), 0, r.max));
    for (const nom of ['back', 'hours_on', 'minutes_on', 'seconds_on', 'phrases', 'theme_hours', 'theme_minutes', 'theme_seconds']) {
      const rgb = args['colors_' + nom];
      if (!rgb) continue;
      const v = rgb.slice(rgb.indexOf('(') + 1).split(',');
      ['r', 'g', 'b'].forEach((k, i) => { groupe('colors', nom)[k] = String(borne(ent(v[i]), 0, 255)); });
    }
    const p = args.wifi_tx_power;
    if (p === 'auto' || (parseFloat(p) >= 2 && parseFloat(p) <= 20.5)) s.wifi_tx_power = p;
    const entiers = (prefixe, nom, bornes) => { for (const [k, min, max] of bornes) if (rempli(prefixe + k)) { const v = ent(args[prefixe + k]); if (v >= min && v <= max) groupe(nom)[k] = String(v); } };
    entiers('anim_', 'animation', [['enabled', 0, 1], ['interval', 10, 86400], ['pause_start', 0, 23], ['pause_end', 0, 23]]);
    if (args.anim_order === 'seq' || args.anim_order === 'random') groupe('animation').order = args.anim_order;
    if (args.anim_list !== undefined && args.anim_list.length < 400) groupe('animation').list = args.anim_list;
    if (regles !== undefined) groupe('phrases').rules = regles;
    entiers('phr_', 'phrases', [['rnd_enabled', 0, 1], ['rnd_every', 1, 1440], ['rnd_duration', 1, 60]]);
    if (args.phr_rnd_list !== undefined && args.phr_rnd_list.length < 1000) groupe('phrases').rnd_list = args.phr_rnd_list;
    if (regles !== undefined) this.lireRegles(regles, true);
    this.redessiner = true;
    if (args.restoreconfig === '1') { this.reglages = structuredClone(USINE); redemarre = true; }
    return { statut: 200, json: { saved: true }, redemarre: redemarre || args.resetwifi === '1' };
  }
}

// Couleurs à l'écran : défait le gamma, puis éclaircit pour que la LED la plus forte soit pleinement allumée
// (faceColors() de la page du firmware). null = LED éteinte
export function couleursEcran(leds) {
  const clair = leds.map((c) => c.map((v) => (v ? 255 * Math.pow(v / 255, 1 / 2.6) : 0)));
  const k = 255 / Math.max(1, ...clair.flat());
  return clair.map((c) => (c[0] + c[1] + c[2] === 0 ? null : `rgb(${c.map((v) => Math.round(v * k)).join(',')})`));
}
export { ANIMATIONS, PHRASES, USINE, VERSION };
