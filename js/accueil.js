// Page d'accueil : horloges vivantes, essai, prix selon les options, thème
import { Horloge, motsHeure, ANIMATIONS, PHRASES, USINE } from './horloge.js';
import { GRILLE } from './donnees.js';
import { Cadran, CadranPhoto } from './cadran.js';

const CONTACT = '';   // Adresse de contact. Vide : la section Contact et son lien restent masqués

const $ = (s) => document.querySelector(s), $$ = (s) => [...document.querySelectorAll(s)];
const rgb = (r, g, b) => ({ r: String(r), g: String(g), b: String(b) });
const PALETTES = {
  Chaleureux: [rgb(255, 196, 110), rgb(255, 196, 110), rgb(255, 150, 50)],
  Glacier: [rgb(235, 245, 255), rgb(120, 190, 255), rgb(120, 190, 255)],
  Jardin: [rgb(150, 235, 130), rgb(255, 225, 120), rgb(255, 225, 120)],
  'Arc-en-ciel': null,
};
function reglages(palette = 'Chaleureux') {
  const r = structuredClone(USINE), p = PALETTES[palette];
  r.timezone = r.dst = '0';   // maintenant() donne déjà l'heure du visiteur
  r.brightness.day.back = '0';
  if (p) [r.colors.hours_on, r.colors.minutes_on, r.colors.seconds_on] = p; else r.colors.hourmin_mode = '1';
  return r;
}
const heureVisiteur = () => Math.floor(Date.now() / 1000) - new Date().getTimezoneOffset() * 60;

// Une horloge simulée et les cadrans qui la montrent ; elle ne tourne que si l'un d'eux est à l'écran
const scenes = [];
function scene(cadrans, maintenant = heureVisiteur) {
  const s = { horloge: new Horloge({ reglages: reglages(), maintenant }), cadrans, vue: -1, visibles: new Set() };
  s.horloge.boucle();   // Première heure tout de suite : les animations partent de ses mots
  const oeil = new IntersectionObserver((e) => e.forEach((x) => (x.isIntersecting ? s.visibles.add(x.target) : s.visibles.delete(x.target))));
  cadrans.forEach((c) => oeil.observe(c.canvas));
  scenes.push(s);
  return s;
}
function image() {
  for (const s of scenes) {
    if (!s.visibles.size) continue;
    s.horloge.boucle();
    if (s.vue !== s.horloge.changements) { s.vue = s.horloge.changements; s.cadrans.forEach((c) => c.montrer(s.horloge.leds)); s.suite?.(); }
  }
  requestAnimationFrame(image);
}

// « Il est dix heures vingt », lu sur la grille elle-même
function phraseHeure(h, m) {
  const { mots, points } = motsHeure(h, m);
  const texte = mots.map((mot) => mot.map((i) => Array.from(GRILLE[i >> 4])[i & 15]).join('')).join(' ').toLowerCase().replace('vingt cinq', 'vingt-cinq');
  return texte[0].toUpperCase() + texte.slice(1) + (points.length ? `, plus ${points.length} minute${points.length > 1 ? 's' : ''}` : '');
}
const chiffres = (h, m) => `${h} h ${String(m).padStart(2, '0')}`;

// ---------- En-tête de page : l'heure du visiteur
const accueil = scene([new Cadran($('#cadran-accueil'))]);
accueil.suite = () => {
  const { heure: h, minute: m } = accueil.horloge, t = `${phraseHeure(h, m)}.`;
  $('#lecture').textContent = `${chiffres(h, m)} · ${t}`;
  $('#cadran-accueil').setAttribute('aria-label', `Horloge en mots : ${t}`);
};

// ---------- Essai
let choisie = null;   // Minute du jour choisie au curseur, sinon l'heure du visiteur
const essai = scene([new Cadran($('#cadran-essai'))], () => { const t = heureVisiteur(); return choisie === null ? t : t - t % 86400 + choisie * 60; });
const curseur = $('#heure');
const bouton = (texte, action, groupe) => {
  const b = Object.assign(document.createElement('button'), { type: 'button', className: 'puce', textContent: texte });
  b.setAttribute('aria-pressed', 'false');
  b.addEventListener('click', () => action(b.getAttribute('aria-pressed') !== 'true'));
  groupe.append(b);
  return b;
};
const lister = (h, id, liste, nom) => liste.map((x) => [x, bouton(nom(x), (oui) => h(x, oui), $(id))]);
const phrases = lister((p, oui) => essai.horloge.requete('/phrase', oui ? { action: 'show', name: p.cle, minutes: '60' } : { action: 'stop' }), '#phrases',
  ['bonjour', 'bon-appetit', 'pause-the', 'apero', 'soiree-film', 'bon-anniversaire', 'bon-week-end', 'l-heure-du-jeu'].map((k) => PHRASES.find((p) => p.cle === k)).filter(Boolean), (p) => p.nom);
const animations = lister((a, oui) => essai.horloge.requete('/animation', oui ? { action: 'start', name: a.cle } : { action: 'stop' }), '#animations', ANIMATIONS, (a) => a.nom);
let palette = 'Chaleureux';
const palettes = lister((p) => {
  palette = p;
  const r = reglages(p);
  essai.horloge.reglages = r; essai.horloge.redessiner = true;
}, '#couleurs', Object.keys(PALETTES), (p) => p);
curseur.addEventListener('input', () => { choisie = +curseur.value; essai.horloge.arreterAnimation(); });
$('#maintenant').addEventListener('click', () => { choisie = null; });
essai.suite = () => {
  const h = essai.horloge, enCours = h.etatAnimations().running, phrase = h.phrase >= 0 ? PHRASES[h.phrase].cle : '';
  const cle = [h.heure, h.minute, enCours, phrase, palette].join();
  if (cle === essai.cle) return;
  essai.cle = cle;
  if (document.activeElement !== curseur || choisie === null) curseur.value = h.heure * 60 + h.minute;
  curseur.setAttribute('aria-valuetext', chiffres(h.heure, h.minute));
  $('#heure-choisie').textContent = chiffres(h.heure, h.minute);
  $('#lecture-essai').textContent = `${phraseHeure(h.heure, h.minute)}.`;
  $('#maintenant').hidden = choisie === null;
  animations.forEach(([a, b]) => b.setAttribute('aria-pressed', a.cle === enCours));
  phrases.forEach(([p, b]) => b.setAttribute('aria-pressed', p.cle === phrase));
  palettes.forEach(([p, b]) => b.setAttribute('aria-pressed', p === palette));
};
$$('[data-nombre]').forEach((e) => { e.textContent = { phrases: PHRASES, animations: ANIMATIONS }[e.dataset.nombre].length; });

// ---------- Modèles : les trois horloges à la même échelle, prix selon les options
const modeles = scene($$('.echelle canvas').map((c) => new Cadran(c)));
function options() {
  const couleur = $('input[name=boitier]:checked'), total = +couleur.dataset.prix + ($('#facade').checked ? 100 : 0);
  modeles.cadrans.forEach((c) => { c.boitier = couleur.value; c.dessiner(); });
  $$('[data-prix-base]').forEach((e) => { e.textContent = `CHF ${+e.dataset.prixBase + total}`; });
}
$$('input[name=boitier], #facade').forEach((e) => e.addEventListener('change', options));
options();

// ---------- Photos en situation : la grille du firmware, à l'heure du visiteur
scene($$('[data-photo]').map((c) => new CadranPhoto(c)));

// ---------- Contact et thème
if (CONTACT) $$('[data-contact]').forEach((e) => { e.hidden = false; });
if (CONTACT) $('#contact-lien').innerHTML = `<a class="bouton plein" href="mailto:${CONTACT}">${CONTACT}</a>`;
const theme = $('#theme');
theme.value = document.documentElement.dataset.theme;
theme.addEventListener('change', () => { document.documentElement.dataset.theme = theme.value; localStorage.setItem('theme', theme.value); });

image();
