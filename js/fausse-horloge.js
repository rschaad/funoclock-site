// Simulateur : la page de gestion est celle du firmware, inchangée. Ce script, chargé avant elle, répond à la place
// de l'horloge (fetch) et anime la face à chaque image au lieu de deux fois par seconde.
import { Horloge, couleursEcran, USINE, VERSION } from './horloge.js';

const MEMOIRE = 'simulateur';   // Réglages gardés le temps de la visite : la page se recharge après un « redémarrage »
let decalage = 0;               // Secondes ajoutées à l'heure réelle par le choix de l'heure
let verifie = null;             // Dernière recherche de mise à jour

function reglagesDepart() {
  try { const s = JSON.parse(sessionStorage.getItem(MEMOIRE)); if (s) return s; } catch (e) { /* illisible : usine */ }
  // Réglages d'usine, au fuseau du visiteur
  const an = new Date().getFullYear(), utc = (mois) => -new Date(an, mois, 1).getTimezoneOffset() / 60;
  const hiver = Math.min(utc(0), utc(6)), ici = -new Date().getTimezoneOffset() / 60;
  return { ...structuredClone(USINE), timezone: String(Math.trunc(hiver)), dst: ici > hiver ? '1' : '0' };
}
const horloge = new Horloge({ reglages: reglagesDepart(), maintenant: () => Math.floor(Date.now() / 1000) + decalage });
const heureLocale = () => horloge.dateLocale().toISOString().slice(0, 16).replace('T', ' ');

const WIFI = { ssid: 'Exemple', ip: '192.0.2.10', rssi: -52, hostname: horloge.reglages.hostname, tx_power: 8.5, tx_power_config: 'auto', bssid: '02:00:00:00:00:01', channel: 6,
  rssi_avg: -52.4, disconnects: 0, last_reason: '', version: VERSION, product: 'horloge', ota: true, ota_pending: false, last_outage: null, avoided: '', last_roam: null };

function repondre(chemin, args) {
  switch (chemin) {
    case '/getWifiInfo.json': return { statut: 200, json: { ...WIFI, tx_power_config: horloge.reglages.wifi_tx_power } };
    case '/getWifiScan.json': return { statut: 200, json: { connected: WIFI.bssid, networks: [{ ssid: 'Exemple', bssid: WIFI.bssid, rssi: -52, channel: 6 }, { ssid: 'Exemple voisin', bssid: '02:00:00:00:00:02', rssi: -78, channel: 11 }] } };
    case '/getResetInfo.json': {
      const s = Math.floor(horloge.millis() / 1000);
      return { statut: 200, json: { reason: 'Normal startup by power on', time: `0j ${Math.floor(s / 3600)}h ${Math.floor(s / 60) % 60}m ${s % 60}s` } };
    }
    case '/online/check': verifie = heureLocale(); return { statut: 200, json: {} };
    case '/online.json': return { statut: 200, json: { version: VERSION, enabled: true, daily: horloge.reglages.update_check !== '0', checking: false, error: '', installing: false,
      progress: 0, restarting: false, install_error: '', failed: '', checked: verifie, available: null } };
  }
  const reponse = horloge.requete(chemin, args);
  if (args) sessionStorage.setItem(MEMOIRE, JSON.stringify(horloge.reglages));
  return reponse;
}
const vraiFetch = window.fetch.bind(window);
window.fetch = async (url, options = {}) => {
  if (typeof url !== 'string' || !url.startsWith('/')) return vraiFetch(url, options);
  const { statut, json } = repondre(url, options.body ? Object.fromEntries(options.body) : null);
  return new Response(JSON.stringify(json), { status: statut, headers: { 'Content-Type': 'application/json' } });
};

// ---------- Barre au-dessus de la page : retour au site, heure choisie, remise à zéro
const barre = document.createElement('div');
barre.className = 'simulation';
barre.innerHTML = `<a href="../index.html">← Retour au site</a><span class="quoi">Simulateur : la vraie page de réglages de l’horloge</span>
  <span class="outils"><label>Essayer une heure <input type="time"></label><button type="button" class="btn small">Tout remettre à zéro</button></span>`;
const style = document.createElement('style');
style.textContent = `.simulation{display:flex;flex-wrap:wrap;gap:8px 20px;align-items:center;padding:10px 28px;border-bottom:1px solid var(--line);background:var(--card);font-size:14px}
  .simulation a{font-weight:650}.simulation .quoi{color:var(--sub);flex:1 1 260px}.simulation .outils{display:flex;flex-wrap:wrap;gap:8px 12px;align-items:center}
  .simulation label{display:flex;gap:8px;align-items:center}.face span{transition:none!important}@media(max-width:640px){.simulation{padding:10px 14px}}`;
document.head.append(style);
document.body.prepend(barre);
barre.querySelector('input').addEventListener('change', (e) => {
  decalage = 0;
  if (!e.target.value) return;
  const [h, m] = e.target.value.split(':').map(Number), d = horloge.dateLocale();
  decalage = (h * 60 + m - d.getUTCHours() * 60 - d.getUTCMinutes()) * 60 - d.getUTCSeconds();
});
barre.querySelector('button').addEventListener('click', () => { sessionStorage.removeItem(MEMOIRE); location.reload(); });

// ---------- Face de l'horloge, à chaque image de l'écran
let vues = null, dernieres = -1;
function image() {
  horloge.boucle();
  const cases = document.querySelectorAll('.face span');
  if (cases.length === 256) {
    if (horloge.changements !== dernieres) { dernieres = horloge.changements; vues = couleursEcran(horloge.leds); }
    // La page réécrit ces styles deux fois par seconde : ne toucher que ce qui diffère
    cases.forEach((c, i) => { const v = vues[i] || ''; if (c.style.color !== v.replace(/,/g, ', ')) { c.style.color = v; c.style.textShadow = v && `0 0 9px ${v}`; } });
  }
  requestAnimationFrame(image);
}
image();
