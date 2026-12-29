// FunOClock : interface web (Preact + htm, sans compilation).
// Pages servies par l'horloge ; toutes les données viennent de son API (config.json, /config, *.json).
import { h, render } from './preact.js';
import { useState, useEffect, useRef, useCallback } from './hooks.js';
import htm from './htm.js';
const html = htm.bind(h);

// ---------- Face avant 16×16 (vue de face, ligne 0 en haut)
// Grille v4 (prototypes/horloge_mots.html)
const GRID = ["ILXESTXFAITXUNEK","QUATRETROISCHAUD","SIXXDEUXCINQHUIT","NEUFDIXONZEFROID","SEPTXMIDIKMINUIT",
  "L'HEURESXETMOINS","VINGTXCINQXDIXZB","LEXDEMIEXQUARTLA","1234X0123456789°","BONNEXPAUSEXPIPE",
  "ACTION!XJOURNÉEV","ANNIVERSAIREXGO!","SOIRÉEXNUITXFÊTE","APÉRO!XAPPÉTITDU","WEEK-ENDXFILMTHÉ","JEUXQUIZXZEN••••"]
  .map((r) => Array.from(r));

const DAYS = ['dimanche','lundi','mardi','mercredi','jeudi','vendredi','samedi'];
const MONTHS = ['janvier','février','mars','avril','mai','juin','juillet','août','septembre','octobre','novembre','décembre'];

// ---------- Accès à l'horloge
async function getJson(url) {
  const r = await fetch(url, { cache: 'no-store' });
  if (!r.ok) throw new Error(url + ' : ' + r.status);
  return r.json();
}
async function post(url, params) {
  // The header is required by /online/... : another web site cannot send it to the clock
  const r = await fetch(url, { method: 'POST', body: new URLSearchParams(params), headers: { 'X-FunOClock': '1' } });
  if (!r.ok) throw new Error(url + ' : ' + r.status);
  return r;
}
const saveConfig = (params) => post('/config', { dynamic: '1', ...params });

// Polls a json url while the page is visible; skips a round when the previous request is still running
function usePoll(url, ms, enabled = true) {
  const [data, setData] = useState(null);
  const busy = useRef(false);
  const load = useCallback(async () => {
    if (busy.current || document.hidden) return;
    busy.current = true;
    try { setData(await getJson(url)); } catch (e) { /* the next round retries */ }
    busy.current = false;
  }, [url]);
  useEffect(() => {
    if (!enabled) return;
    load();
    const id = setInterval(load, ms);
    return () => clearInterval(id);
  }, [load, ms, enabled]);
  return [data, load, setData];
}

// ---------- Petits utilitaires
const toHex = (c) => '#' + [c.r, c.g, c.b].map((v) => (+v).toString(16).padStart(2, '0')).join('');
const toRgbArg = (hex) => `rgb(${parseInt(hex.slice(1, 3), 16)},${parseInt(hex.slice(3, 5), 16)},${parseInt(hex.slice(5, 7), 16)})`;
const fromHex = (hex) => ({ r: String(parseInt(hex.slice(1, 3), 16)), g: String(parseInt(hex.slice(3, 5), 16)), b: String(parseInt(hex.slice(5, 7), 16)) });
const signalBars = (rssi) => (rssi >= -55 ? 4 : rssi >= -65 ? 3 : rssi >= -75 ? 2 : 1);
const fmtNum = (n) => String(n).replace('.', ',');

function uptimeText(t) {
  // "0j 2h 0m 57s" -> "2 h 00"
  const m = /(\d+)j (\d+)h (\d+)m/.exec(t || '');
  if (!m) return '';
  const [d, hh, mm] = [+m[1], +m[2], +m[3]];
  return (d ? d + ' j ' : '') + hh + ' h ' + String(mm).padStart(2, '0');
}

// Causes of the last restart, as the firmware names them
const REASONS = {
  'Normal startup by power on': 'mise sous tension', 'Software restart': 'redémarrage logiciel',
  'Brownout reset (power supply too weak)': 'alimentation trop faible', 'Power glitch reset': 'coupure d\'alimentation',
  'Exception reset': 'plantage', 'CPU lock up reset': 'processeur bloqué', 'External system reset': 'remise à zéro externe',
  'Hardware watch dog reset': 'chien de garde matériel', 'Software watch dog reset': 'chien de garde logiciel',
  'Watch dog reset': 'chien de garde', 'USB reset (flash or serial port opened)': 'USB (flash ou port série ouvert)',
  'Wake up from deep-sleep': 'réveil de veille profonde' };
const reasonText = (r) => REASONS[r] || r;

// Converts the led values (gamma applied by the firmware) into colors for the screen:
// undo the gamma, then raise everything so that the brightest led is fully lit
function faceColors(leds) {
  if (!leds || leds.length < 1536) return null;
  const px = [];
  let max = 1;
  for (let i = 0; i < 256; i++) {
    const c = [0, 2, 4].map((o) => parseInt(leds.substr(i * 6 + o, 2), 16));
    const lin = c.map((v) => (v ? 255 * Math.pow(v / 255, 1 / 2.6) : 0));
    max = Math.max(max, ...lin);
    px.push(lin);
  }
  const k = 255 / max;
  return px.map((c) => (c[0] + c[1] + c[2] === 0 ? null : `rgb(${c.map((v) => Math.round(v * k)).join(',')})`));
}

// ---------- Composants de base
const Bars = ({ n }) => html`<span class="bars" aria-hidden="true">${[8, 12, 17, 22].map((hgt, i) =>
  html`<i class=${i < n ? 'on' : ''} style=${'height:' + hgt + 'px'}></i>`)}</span>`;

function Seg({ value, options, onChange, label }) {
  return html`<div class="seg" role="group" aria-label=${label}>${options.map(([v, text]) =>
    html`<button type="button" aria-pressed=${String(v) === String(value)} onClick=${() => onChange(v)}>${text}</button>`)}</div>`;
}

// Range with its value; saved when released
function Range({ id, label, value, min = 0, max = 255, step = 1, unit = '', onSave }) {
  const [v, setV] = useState(+value);
  useEffect(() => setV(+value), [value]);
  return html`<div class="row"><label for=${id}>${label}</label><span class="val">
    <input type="range" id=${id} min=${min} max=${max} step=${step} value=${v}
      onInput=${(e) => setV(+e.target.value)} onChange=${(e) => onSave(e.target.value)} />
    <span class="num">${fmtNum(v)}${unit}</span></span></div>`;
}

// Color picker with its own state: the page redraws twice a second (live preview), which would
// otherwise put back the saved color while the picker of a desktop browser is still open.
// The color is sent while it is being chosen (at most every 400 ms), so the clock shows it right away.
function ColorRow({ id, label, value, onSave }) {
  const [v, setV] = useState(value);
  const timer = useRef(null), sent = useRef(value);
  useEffect(() => { if (!timer.current) { setV(value); sent.current = value; } }, [value]);
  const send = (c) => { clearTimeout(timer.current); timer.current = null; if (c !== sent.current) { sent.current = c; onSave(c); } };
  return html`<div class="row"><label for=${id}>${label}</label>
    <input type="color" id=${id} value=${v}
      onInput=${(e) => { const c = e.target.value; setV(c); clearTimeout(timer.current); timer.current = setTimeout(() => send(c), 400); }}
      onChange=${(e) => send(e.target.value)} /></div>`;
}

function Select({ id, label, value, options, onSave }) {
  const opts = options.some(([v]) => String(v) === String(value)) ? options : [[value, String(value)], ...options];
  return html`<div class="row"><label for=${id}>${label}</label>
    <select id=${id} value=${value} onChange=${(e) => onSave(e.target.value)}>
      ${opts.map(([v, t]) => html`<option value=${v}>${t}</option>`)}
    </select></div>`;
}

// ---------- Cadran et tuiles d'état
function Face({ frame, animLabel }) {
  const cols = faceColors(frame && frame.leds);
  return html`<section class="card facecard" aria-label="Face de l'horloge">
    <div class="face" role="img" aria-label="Lettres allumées sur l'horloge">
      ${GRID.map((row, r) => row.map((ch, c) => {
        const col = cols && cols[r * 16 + c];
        return html`<span style=${col ? `color:${col};text-shadow:0 0 9px ${col}` : ''}>${ch}</span>`;
      }))}
    </div>
    <div class="facebar"><span class="sub">Aperçu en direct${animLabel ? ' · ' + animLabel : ''}</span>
      <span class="sub">${frame ? '' : 'connexion…'}</span></div>
  </section>`;
}

function Tiles({ frame, wifi, light, cfg, anim, animLabel, onStop }) {
  let time = '--:--', date = '', synced = false;
  if (frame && frame.date) {
    const [d, t] = frame.date.split(' ');
    const [y, mo, da] = d.split('-').map(Number);
    time = t.slice(0, 5);
    date = DAYS[new Date(Date.UTC(y, mo - 1, da)).getUTCDay()] + ' ' + da + ' ' + MONTHS[mo - 1];
    synced = frame.time_set;
  }
  const sensor = light && light.sensor;
  let next = '';
  if (anim) {
    if (anim.night) next = 'pause de nuit';
    else if (anim.running) next = anim.scheduled ? 'planifiée' : 'lancée à la main';
    else if (anim.next_in >= 0) next = 'suivante dans ' + anim.next_in + ' s';
    else next = 'planification désactivée';
    if (anim.running && anim.scheduled && anim.next_in > 0) next += ' · suivante dans ' + anim.next_in + ' s';
  }
  return html`<div class="tiles">
    <div class="card tile"><span class="k">Heure</span><span class="v">${time}</span>
      <span class="sub detail">${date}<br />${synced ? 'heure synchronisée' : 'heure pas encore réglée'}</span></div>
    <div class="card tile"><span class="k">Wi-Fi</span>
      <span style="display:flex;align-items:flex-end;gap:10px"><span class="v">${wifi ? wifi.rssi : '…'}<span class="hide-phone"> dBm</span></span>
        ${wifi && html`<span class="hide-phone"><${Bars} n=${signalBars(wifi.rssi)} /></span>`}</span>
      <span class="sub detail">${wifi ? `${wifi.ssid} · ${wifi.disconnects} décrochage${wifi.disconnects > 1 ? 's' : ''}` : ''}<br />
        ${wifi ? `moyenne ${fmtNum(wifi.rssi_avg)} dBm` : ''}</span></div>
    <div class="card tile"><span class="k">${sensor ? 'Lumière' : 'Luminosité'}</span>
      <span class="v">${sensor ? light.average : cfg.brightness.day.hours}</span>
      <span class="sub detail">${sensor ? `seuil du mode nuit : ${cfg.brightness.threshold}` : 'fixe (pas de capteur de lumière)'}</span></div>
    <div class="card tile anim ${anim && anim.running ? 'hot' : ''}">
      <span class="k">Animation</span>
      <span class="v" style="font-size:22px">${animLabel || 'Aucune'}</span>
      <span class="sub">${next}</span>
      ${anim && anim.running && html`<button class="btn dark" style="align-self:flex-start" onClick=${onStop}>Arrêter</button>`}
    </div>
  </div>`;
}

// ---------- Onglet Affichage
// Themes: hour, minutes, dots; none = rainbow. Also read by tools/site.py for the web site: keep it valid JSON
const PALETTES = [
  ["Chaleureux", [[255, 196, 110], [255, 196, 110], [255, 150, 50]]],
  ["Glacier", [[235, 245, 255], [120, 190, 255], [120, 190, 255]]],
  ["Jardin", [[150, 235, 130], [255, 225, 120], [255, 225, 120]]],
  ["Matrix", [[40, 255, 90], [234, 255, 234], [40, 255, 90]]],
  ["Arc-en-ciel", null]
];
const THEME_KEYS = ['theme_hours', 'theme_minutes', 'theme_seconds'];   // Apart from the colors chosen by hand, which are kept
const MANUAL_KEYS = ['hours_on', 'minutes_on', 'seconds_on'];
const themeOn = (col, rgbs) => (rgbs ? col.hourmin_mode === '2' && THEME_KEYS.every((k, i) => col[k] && ['r', 'g', 'b'].every((ch, j) => +col[k][ch] === rgbs[i][j]))
  : col.hourmin_mode === '1');

function Affichage({ cfg, light, save }) {
  const [mode, setMode] = useState('day');
  const sensor = light && light.sensor;
  const col = cfg.colors, br = cfg.brightness;
  const dynamic = col.hourmin_mode === '1', manual = col.hourmin_mode === '0';
  const setColor = (key, arg) => (hex) => save({ [arg]: toRgbArg(hex) }, (c) => { c.colors[key] = fromHex(hex); });
  const setColorMode = (v) => save({ colors_hourmin_mode: v }, (c) => { c.colors.hourmin_mode = v; });
  const setTheme = (rgbs) => (rgbs ? save(
    { colors_hourmin_mode: '2', ...Object.fromEntries(THEME_KEYS.map((k, i) => ['colors_' + k, `rgb(${rgbs[i]})`])) },
    (c) => {
      c.colors.hourmin_mode = '2';
      THEME_KEYS.forEach((k, i) => { const [r, g, b] = rgbs[i].map(String); c.colors[k] = { r, g, b }; });
    }) : setColorMode('1'));
  // Hour, minutes, dots: changing a color of a theme copies its three colors into the ones chosen by hand, and goes to them
  const timeColor = (i) => toHex((!manual && col[THEME_KEYS[i]]) || col[MANUAL_KEYS[i]]);
  const setTimeColor = (i) => (hex) => {
    if (manual) return setColor(MANUAL_KEYS[i], 'colors_' + MANUAL_KEYS[i])(hex);
    const three = MANUAL_KEYS.map((_, k) => (k === i ? hex : timeColor(k)));
    save({ colors_hourmin_mode: '0', ...Object.fromEntries(MANUAL_KEYS.map((k, n) => ['colors_' + k, toRgbArg(three[n])])) },
      (c) => { c.colors.hourmin_mode = '0'; MANUAL_KEYS.forEach((k, n) => { c.colors[k] = fromHex(three[n]); }); });
  };
  const b = sensor ? br[mode === 'day' ? 'day' : 'night'] : br.day;
  const pre = 'brightness_' + (sensor && mode === 'night' ? 'night' : 'day');
  return html`
    <p class="note" style="margin:0">Chaque réglage s'applique aussitôt sur l'horloge et sur l'aperçu.</p>
    <div class="cols">
      <section class="card" aria-label="Couleurs">
        <h2>Couleurs <${Seg} label="Mode de couleurs" value=${manual ? '0' : '2'} options=${[['0', 'Fixes'], ['2', 'Thèmes']]}
          onChange=${(v) => (v === '0' ? setColorMode('0') : manual && (col.theme_hours ? setColorMode('2') : setTheme(PALETTES[0][1])))} /></h2>
        ${!manual && html`<div class="chips" role="group" aria-label="Thèmes">${PALETTES.map(([name, rgbs]) => { const on = themeOn(col, rgbs); return html`
          <button type="button" class="chip ${on ? 'on' : ''}" aria-pressed=${String(on)} onClick=${() => setTheme(rgbs)}>${name}</button>`; })}</div>`}
        ${!dynamic && html`
          <${ColorRow} id="c1" label="« IL EST » et l'heure" value=${timeColor(0)} onSave=${setTimeColor(0)} />
          <${ColorRow} id="c2" label="Minutes (cinq, dix, et quart…)" value=${timeColor(1)} onSave=${setTimeColor(1)} />
          <${ColorRow} id="c3" label="Points des minutes" value=${timeColor(2)} onSave=${setTimeColor(2)} />`}
        ${dynamic && html`
          <${Range} id="sat" label="Saturation" value=${col.saturation} onSave=${(v) => save({ colors_saturation: v }, (c) => { c.colors.saturation = v; })} />
          <${Range} id="off" label="Décalage des couleurs" value=${col.offset} max="360" unit="°" onSave=${(v) => save({ colors_offset: v }, (c) => { c.colors.offset = v; })} />`}
        <${ColorRow} id="c5" label="Phrases spéciales" value=${toHex(col.phrases || { r: 255, g: 214, b: 10 })} onSave=${setColor('phrases', 'colors_phrases')} />
        <${ColorRow} id="c4" label="Lettres éteintes" value=${toHex(col.back)} onSave=${setColor('back', 'colors_back')} />
        ${!manual && !dynamic && html`<p class="note">Modifier l'heure, les minutes ou les points copie les couleurs du thème dans « Fixes ».</p>`}
      </section>
      <section class="card" aria-label="Luminosité">
        <h2>Luminosité ${sensor && html`<${Seg} label="Mode réglé" value=${mode} options=${[['day', 'Jour'], ['night', 'Nuit']]} onChange=${setMode} />`}</h2>
        <${Range} id="lh" label="Lettres allumées" value=${b.hours}
          onSave=${(v) => save({ [pre + '_hours']: v }, (c) => { c.brightness[pre.slice(11)].hours = v; })} />
        <${Range} id="lb" label="Lettres éteintes" value=${b.back}
          onSave=${(v) => save({ [pre + '_back']: v }, (c) => { c.brightness[pre.slice(11)].back = v; })} />
        ${sensor ? html`
          <div class="row"><span>Capteur de lumière</span><span class="sub">${light.last} · moyenne ${light.average}</span></div>
          <${Range} id="th" label="Seuil du mode nuit" value=${br.threshold} onSave=${(v) => save({ brightness_threshold: v }, (c) => { c.brightness.threshold = v; })} />`
        : html`<p class="note">Pas de capteur de lumière sur cette horloge : la luminosité reste celle-ci jour et nuit.</p>`}
      </section>
    </div>`;
}

// ---------- Onglet Animation
const INTERVALS = [[30, '30 secondes'], [60, '1 minute'], [120, '2 minutes'], [300, '5 minutes'], [600, '10 minutes'], [900, '15 minutes'], [1800, '30 minutes'], [3600, '1 heure']];
const DURATIONS = [[5, '5 s'], [10, '10 s'], [15, '15 s'], [20, '20 s'], [30, '30 s'], [60, '1 min']];
const HOURS = Array.from({ length: 24 }, (_, i) => [i, i + ' h']);

function AnimationTab({ cfg, anim, setAnim, save, toast }) {
  const a = cfg.animation || {};
  const list = (anim && anim.list) || [];
  const [speed, setSpeed] = useState(anim ? anim.speed : 1);
  useEffect(() => { if (anim) setSpeed(anim.speed); }, [anim && anim.speed]);
  const act = async (params) => {
    try { setAnim({ ...anim, ...(await (await post('/animation', params)).json()) }); }
    catch (e) { toast('L\'horloge n\'a pas répondu', true); }
  };
  const chosen = a.list === undefined || a.list === '' ? list.map((x) => x.key) : a.list === 'none' ? [] : a.list.split(',');
  const setList = (keys) => {
    const v = keys.length === list.length ? '' : keys.length ? keys.join(',') : 'none';
    save({ anim_list: v }, (c) => { c.animation = { ...c.animation, list: v }; });
  };
  const setA = (arg, key) => (v) => save({ [arg]: v }, (c) => { c.animation = { ...c.animation, [key]: String(v) }; });
  return html`<div class="cols">
    <section class="card" aria-label="Tester une animation">
      <h2>Tester une animation ${anim && anim.running && html`<button class="btn dark small" onClick=${() => act({ action: 'stop' })}>Arrêter</button>`}</h2>
      <div class="chips">${list.map((x) => html`<button class=${'chip' + (anim && anim.running === x.key ? ' on' : '')}
        aria-pressed=${anim && anim.running === x.key} onClick=${() => act({ action: 'start', name: x.key })}>${x.label}</button>`)}</div>
      <div class="row"><label for="spd">Vitesse</label><span class="val">
        <input type="range" id="spd" min="0.25" max="3" step="0.25" value=${speed}
          onInput=${(e) => setSpeed(+e.target.value)} onChange=${(e) => act({ speed: e.target.value })} />
        <span class="num" style="width:46px">× ${fmtNum((+speed).toFixed(2))}</span></span></div>
      ${anim && anim.running && html`<p class="note">${anim.fps} images/s sur ${anim.target_fps} prévues</p>`}
    </section>
    <section class="card" aria-label="Planification">
      <h2>Planification <label style="display:flex;align-items:center;gap:10px;font-size:14px;font-weight:400">
        <input type="checkbox" checked=${a.enabled === '1'} onChange=${(e) => setA('anim_enabled', 'enabled')(e.target.checked ? '1' : '0')} />Activée</label></h2>
      <div class=${a.enabled === '1' ? '' : 'muted'}>
        <${Select} id="iv" label="Une animation toutes les" value=${a.interval || '60'} options=${INTERVALS} onSave=${setA('anim_interval', 'interval')} />
        <${Select} id="du" label="Durée des animations continues" value=${a.duration || '10'} options=${DURATIONS} onSave=${setA('anim_duration', 'duration')} />
        <${Select} id="or" label="Ordre" value=${a.order || 'seq'} options=${[['seq', 'À la suite'], ['random', 'Au hasard']]} onSave=${setA('anim_order', 'order')} />
        <div class="row"><span>Pause la nuit</span><span class="val">
          <select aria-label="Début de la pause" value=${a.pause_start || '23'} onChange=${(e) => setA('anim_pause_start', 'pause_start')(e.target.value)}>${HOURS.map(([v, t]) => html`<option value=${v}>${t}</option>`)}</select>
          →
          <select aria-label="Fin de la pause" value=${a.pause_end || '7'} onChange=${(e) => setA('anim_pause_end', 'pause_end')(e.target.value)}>${HOURS.map(([v, t]) => html`<option value=${v}>${t}</option>`)}</select></span></div>
        <details class="row" style="display:block">
          <summary>${chosen.length} animation${chosen.length > 1 ? 's' : ''} retenue${chosen.length > 1 ? 's' : ''} sur ${list.length} ›</summary>
          <div class="checks">${list.map((x) => html`<label><input type="checkbox" checked=${chosen.includes(x.key)}
            onChange=${(e) => setList(e.target.checked ? [...chosen, x.key] : chosen.filter((k) => k !== x.key))} />${x.label}</label>`)}</div>
          <div style="display:flex;gap:8px;padding-bottom:10px">
            <button class="btn small" onClick=${() => setList(list.map((x) => x.key))}>Toutes</button>
            <button class="btn small" onClick=${() => setList([])}>Aucune</button></div>
        </details>
        <p class="note">Les animations à cycle (Matrix, Machine à écrire, Jeu de la vie, Spirale, Sablier, Explosion, Hyperespace, Poussière, Balayage) vont au bout de leur cycle. Même heure de début et de fin : pas de pause.</p>
      </div>
    </section>
  </div>`;
}

// ---------- Onglet Phrases
// Rules are kept by the clock as text: phrase|d<days>|HHMM|HHMM|on or phrase|a<MMDD>|HHMM|HHMM|on, separated by ;
const WEEK = [['1', 'Lu', 'lundi'], ['2', 'Ma', 'mardi'], ['3', 'Me', 'mercredi'], ['4', 'Je', 'jeudi'], ['5', 'Ve', 'vendredi'], ['6', 'Sa', 'samedi'], ['0', 'Di', 'dimanche']];
const PHRASE_MIN = [[1, '1 minute'], [5, '5 minutes'], [15, '15 minutes'], [60, '1 heure'], [240, '4 heures']];
const RND_EVERY = [[15, '15 minutes'], [30, '30 minutes'], [60, '1 heure'], [120, '2 heures'], [240, '4 heures']];
const RND_DURATION = [[1, '1 minute'], [2, '2 minutes'], [5, '5 minutes'], [10, '10 minutes']];
const parseRules = (text) => (text || '').split(';').filter(Boolean).map((x) => {
  const [phrase, when, from, to, on] = x.split('|');
  return { phrase, kind: when[0], when: when.slice(1), from, to, on: on === '1' };
});
const rulesText = (rules) => rules.map((r) => [r.phrase, r.kind + r.when, r.from, r.to, r.on ? '1' : '0'].join('|')).join(';');
const fmtHour = (t) => +t.slice(0, 2) + ' h' + (t.slice(2) === '00' ? '' : ' ' + t.slice(2));
function ruleText(r) {
  let when;
  if (r.kind === 'a') when = `le ${+r.when.slice(2)} ${MONTHS[+r.when.slice(0, 2) - 1]}`;
  else if (r.when.length === 7) when = 'tous les jours';
  else if (['1', '2', '3', '4', '5'].every((d) => r.when.includes(d)) && r.when.length === 5) when = 'du lundi au vendredi';
  else when = 'le ' + WEEK.filter(([d]) => r.when.includes(d)).map(([, , t]) => t).join(', ');
  return when + (r.from === r.to ? ', toute la journée' : `, de ${fmtHour(r.from)} à ${fmtHour(r.to)}`);
}
const NEW_RULE = { phrase: 'apero', kind: 'd', when: '5', from: '1800', to: '1900', on: true };

function PhraseSelect({ id, list, value, onChange }) {
  const group = (full) => list.filter((x) => x.full === full).map((x) => html`<option value=${x.key} selected=${x.key === value}>${x.label}</option>`);
  return html`<select id=${id} value=${value} onChange=${(e) => onChange(e.target.value)}>
    <optgroup label="Avec l'heure">${group(false)}</optgroup><optgroup label="En alternance avec l'heure">${group(true)}</optgroup></select>`;
}

function RuleForm({ list, initial, editing, onSave, onCancel }) {
  const [r, setR] = useState(initial);
  const set = (o) => setR({ ...r, ...o });
  const allDay = r.from === r.to;
  const time = (v) => v.slice(0, 2) + ':' + v.slice(2);
  const [mo, da] = r.kind === 'a' ? [+r.when.slice(0, 2), +r.when.slice(2)] : [1, 1];
  const pad = (n) => String(n).padStart(2, '0');
  const setDate = (m, d) => set({ when: pad(m) + pad(Math.min(d, new Date(2024, m, 0).getDate())) });
  const setKind = (k) => k !== r.kind && set(k === 'a' ? { kind: 'a', when: '0101', from: '0000', to: '0000' } : { kind: 'd', when: '5', from: '1800', to: '1900' });
  return html`<div class="ruleform">
    <div class="row"><label for="rp">Phrase</label><${PhraseSelect} id="rp" list=${list} value=${r.phrase} onChange=${(v) => set({ phrase: v })} /></div>
    <div class="row"><span>Quand</span><${Seg} label="Type de règle" value=${r.kind} options=${[['d', 'Jours'], ['a', 'Date']]} onChange=${setKind} /></div>
    ${r.kind === 'd' ? html`<div class="row"><span>Jours</span><span class="days">${WEEK.map(([d, s, t]) => html`<button type="button" class=${'chip' + (r.when.includes(d) ? ' on' : '')}
        aria-pressed=${r.when.includes(d)} aria-label=${t} onClick=${() => set({ when: r.when.includes(d) ? r.when.replace(d, '') : r.when + d })}>${s}</button>`)}</span></div>`
    : html`<div class="row"><span>Chaque année, le</span><span class="val">
        <select aria-label="Jour" value=${da} onChange=${(e) => setDate(mo, +e.target.value)}>${Array.from({ length: new Date(2024, mo, 0).getDate() }, (_, i) => html`<option value=${i + 1} selected=${i + 1 === da}>${i + 1}</option>`)}</select>
        <select aria-label="Mois" value=${mo} onChange=${(e) => setDate(+e.target.value, da)}>${MONTHS.map((m, i) => html`<option value=${i + 1} selected=${i + 1 === mo}>${m}</option>`)}</select></span></div>`}
    <div class="row"><label for="rall">Toute la journée</label><input type="checkbox" id="rall" checked=${allDay}
      onChange=${(e) => set(e.target.checked ? { from: '0000', to: '0000' } : { from: '1800', to: '1900' })} /></div>
    ${!allDay && html`<div class="row"><span>Heures</span><span class="val">
      <input type="time" aria-label="Début" value=${time(r.from)} onChange=${(e) => e.target.value && set({ from: e.target.value.replace(':', '') })} /> →
      <input type="time" aria-label="Fin" value=${time(r.to)} onChange=${(e) => e.target.value && set({ to: e.target.value.replace(':', '') })} /></span></div>`}
    ${!allDay && r.from > r.to && html`<p class="note">Se termine le lendemain.</p>`}
    <div style="display:flex;gap:8px;padding:10px 0"><button class="btn dark" disabled=${r.kind === 'd' && !r.when} onClick=${() => onSave(r)}>${editing ? 'Enregistrer' : 'Ajouter'}</button>
      <button class="btn" onClick=${onCancel}>Annuler</button></div>
  </div>`;
}

function Phrases({ cfg, save, toast }) {
  const [state, , setState] = usePoll('/phrases.json', 3000);
  const [name, setName] = useState('bonjour');
  const [minutes, setMinutes] = useState(5);
  const [edit, setEdit] = useState(null);   // null, -1 (new rule) or the position of the rule being changed
  const p = cfg.phrases || {};
  const list = (state && state.list) || [];
  const label = (key) => (list.find((x) => x.key === key) || { label: key }).label;
  const rules = parseRules(p.rules);
  const setP = (arg, key) => (v) => save({ [arg]: v }, (c) => { c.phrases = { ...c.phrases, [key]: String(v) }; });
  const setRules = (next) => setP('phr_rules', 'rules')(rulesText(next));
  const act = async (params) => {
    try { setState({ ...state, ...(await (await post('/phrase', params)).json()) }); }
    catch (e) { toast('L\'horloge n\'a pas répondu', true); }
  };
  const chosen = p.rnd_list ? p.rnd_list.split(',') : [];
  const setList = (keys) => setP('phr_rnd_list', 'rnd_list')(keys.join(','));
  const source = state && { manual: `à la main${state.left >= 0 ? `, encore ${fmtDuration(state.left)}` : ''}`, rule: 'règle', random: 'au hasard' }[state.source];
  const a = cfg.animation || {};
  if (!state) return html`<p class="note">Lecture des phrases…</p>`;
  const max = state.max_rules || 20;
  return html`<div class="cols">
    <div class="stack">
      <section class="card" aria-label="Afficher maintenant">
        <h2>Afficher maintenant ${state.source === 'manual' && html`<button class="btn dark small" onClick=${() => act({ action: 'stop' })}>Arrêter</button>`}</h2>
        <div class="row"><label for="pn">Phrase</label><${PhraseSelect} id="pn" list=${list} value=${name} onChange=${setName} /></div>
        <div class="row"><label for="pm">Pendant</label><span class="val"><select id="pm" value=${minutes} onChange=${(e) => setMinutes(e.target.value)}>${PHRASE_MIN.map(([v, t]) => html`<option value=${v} selected=${+v === +minutes}>${t}</option>`)}</select>
          <button class="btn dark" onClick=${() => act({ action: 'show', name, minutes })}>Afficher</button></span></div>
        <div class="row"><span>En cours</span><span class="sub">${state.current ? `${label(state.current)} · ${source}` : 'aucune phrase'}</span></div>
        <p class="note">Les phrases courtes s'allument avec l'heure. Celles qui commencent par « Il » ou « L'heure de » prennent sa place 10 secondes, une fois par minute.</p>
      </section>
      <section class="card" aria-label="Au hasard">
        <h2>Au hasard <label style="display:flex;align-items:center;gap:10px;font-size:14px;font-weight:400">
          <input type="checkbox" checked=${p.rnd_enabled === '1'} onChange=${(e) => setP('phr_rnd_enabled', 'rnd_enabled')(e.target.checked ? '1' : '0')} />Activé</label></h2>
        <div class=${p.rnd_enabled === '1' ? '' : 'muted'}>
          <${Select} id="re" label="Une phrase toutes les" value=${p.rnd_every || '60'} options=${RND_EVERY} onSave=${setP('phr_rnd_every', 'rnd_every')} />
          <${Select} id="rd" label="Pendant" value=${p.rnd_duration || '2'} options=${RND_DURATION} onSave=${setP('phr_rnd_duration', 'rnd_duration')} />
          <details class="row" style="display:block" open=${p.rnd_enabled === '1' && !chosen.length}>
            <summary>${chosen.length ? `${chosen.length} phrase${chosen.length > 1 ? 's' : ''} retenue${chosen.length > 1 ? 's' : ''} sur ${list.length}` : 'Aucune phrase retenue : cochez-en'} ›</summary>
            <div class="checks">${list.map((x) => html`<label><input type="checkbox" checked=${chosen.includes(x.key)}
              onChange=${(e) => setList(e.target.checked ? [...chosen, x.key] : chosen.filter((k) => k !== x.key))} />${x.label}</label>`)}</div>
            <div style="display:flex;gap:8px;padding-bottom:10px">
              <button class="btn small" onClick=${() => setList(list.map((x) => x.key))}>Toutes</button>
              <button class="btn small" onClick=${() => setList([])}>Aucune</button></div>
          </details>
          <p class="note">Seulement quand aucune phrase planifiée n'est en cours, et avec la même pause de nuit que les animations (${a.pause_start === a.pause_end && a.pause_start !== undefined ? 'aucune' : `${a.pause_start || 23} h → ${a.pause_end || 7} h`}).</p>
        </div>
      </section>
    </div>
    <section class="card" aria-label="Phrases planifiées">
      <h2>Phrases planifiées ${edit === null && rules.length < max && html`<button class="btn small" onClick=${() => setEdit(-1)}>Ajouter…</button>`}</h2>
      ${!rules.length && edit === null && html`<p class="note">Aucune pour l'instant. Exemples : « Apéro ! » le vendredi de 18 h à 19 h, « Bon anniversaire » à une date de l'année.</p>`}
      ${rules.map((r, i) => (edit === i
        ? html`<${RuleForm} key=${'e' + i} list=${list} initial=${r} editing onCancel=${() => setEdit(null)} onSave=${(n) => { setRules(rules.map((x, k) => (k === i ? n : x))); setEdit(null); }} />`
        : html`<div class="row"><label style="display:flex;gap:12px;align-items:center;flex:1 1 200px"><input type="checkbox" checked=${r.on} aria-label=${'Activer ' + label(r.phrase)}
              onChange=${(e) => setRules(rules.map((x, k) => (k === i ? { ...x, on: e.target.checked } : x)))} />
            <span style="display:flex;flex-direction:column"><span>${label(r.phrase)}</span><span class="sub">${ruleText(r)}</span></span></label>
          <span class="val"><button class="btn small" disabled=${edit !== null} onClick=${() => setEdit(i)}>Modifier</button>
            <button class="btn small" disabled=${edit !== null} onClick=${() => confirm(`Supprimer « ${label(r.phrase)} », ${ruleText(r)} ?`) && setRules(rules.filter((_, k) => k !== i))}>Supprimer</button></span></div>`))}
      ${edit === -1 && html`<${RuleForm} key="new" list=${list} initial=${NEW_RULE} onCancel=${() => setEdit(null)} onSave=${(n) => { setRules([...rules, n]); setEdit(null); }} />`}
      <p class="note">${rules.length} sur ${max} au plus. Si plusieurs phrases tombent en même temps, elles se relaient chaque minute.</p>
    </section>
  </div>`;
}

// ---------- Onglet Réseau
const TX = [['auto', 'Auto'], ['2', '2 dBm'], ['5', '5 dBm'], ['7', '7 dBm'], ['8.5', '8,5 dBm'], ['11', '11 dBm'], ['13', '13 dBm'], ['15', '15 dBm'], ['17', '17 dBm'], ['19.5', '19,5 dBm (maximum)']];


// Last Wi-Fi outage kept by the clock across restarts (since 1.6.5)
const OUTAGE_END = { alone: 'revenue seule', reconnect: 'reconnexion forcée', radio_reset: 'radio réinitialisée', restart: 'redémarrage automatique' };
function fmtDuration(s) {
  if (s < 60) return `${s} s`;
  if (s < 3600) return `${Math.round(s / 60)} min`;
  return `${Math.floor(s / 3600)} h ${String(Math.round((s % 3600) / 60)).padStart(2, '0')}`;
}
function fmtOutage(o) {
  const when = o.when ? o.when.slice(8, 10) + '.' + o.when.slice(5, 7) + ' ' + o.when.slice(11) : 'heure inconnue';
  return `${when} · ${fmtDuration(o.duration)} · ${OUTAGE_END[o.end] || o.end}`
    + (o.reason ? ` · ${o.reason}` : '') + (o.rssi ? ` · signal ${fmtNum(o.rssi)} dBm` : '')
    + (o.count > 1 ? ` · ${o.count} coupures notées` : '');
}

function fmtRoam(r) {
  const when = r.when ? r.when.slice(8, 10) + '.' + r.when.slice(5, 7) + ' ' + r.when.slice(11) : 'heure inconnue';
  return `${when} · ${fmtNum(r.rssi_from)} → ${fmtNum(r.rssi_to)} dBm` + (r.count > 1 ? ` · ${r.count} depuis le démarrage` : '');
}

function Reseau({ cfg, wifi, save, reboot }) {
  const [scan, loadScan] = usePoll('/getWifiScan.json', 600000);
  const [host, setHost] = useState(cfg.hostname);
  const txOpts = TX.map(([v, t]) => [v, v === 'auto' && wifi ? `Auto (${fmtNum(wifi.tx_power)} dBm)` : t]);
  const nets = scan ? [...scan.networks].sort((x, y) => y.rssi - x.rssi) : [];
  const changeHost = () => {
    if (host === cfg.hostname || !/^[A-Za-z0-9-]{1,32}$/.test(host)) return setHost(cfg.hostname);
    if (confirm(`Renommer l'horloge en « ${host} » ? Elle redémarre.`)) reboot({ hostname: host });
    else setHost(cfg.hostname);
  };
  return html`<div class="cols">
    <section class="card" aria-label="Connexion">
      <h2>Connexion</h2>
      <div class="row"><span>Réseau</span><span class="sub">${wifi ? `${wifi.ssid} · ${wifi.ip}` : '…'}</span></div>
      <div class="row"><span>Point d'accès</span><span class="sub">${wifi ? `${wifi.bssid} · canal ${wifi.channel}` : ''}</span></div>
      <div class="row"><span>Signal</span><span class="val"><span class="sub">${wifi ? `${wifi.rssi} dBm · moyenne ${fmtNum(wifi.rssi_avg)}` : ''}</span>${wifi && html`<${Bars} n=${signalBars(wifi.rssi)} />`}</span></div>
      <div class="row"><span>Décrochages</span><span class="sub">${wifi ? wifi.disconnects + (wifi.last_reason ? ` (dernier : ${wifi.last_reason})` : ' depuis le démarrage') : ''}</span></div>
      ${wifi && wifi.last_outage && html`<div class="row"><span>Dernière coupure</span><span class="sub" style="text-align:right">${fmtOutage(wifi.last_outage)}</span></div>`}
      ${wifi && wifi.avoided && html`<div class="row"><span>Borne qui ne répond pas</span><span class="sub">${wifi.avoided}</span></div>`}
      ${wifi && wifi.last_roam && html`<div class="row"><span>Changement de borne</span><span class="sub" style="text-align:right">${fmtRoam(wifi.last_roam)}</span></div>`}
      <${Select} id="tx" label="Puissance d'émission" value=${cfg.wifi_tx_power || 'auto'} options=${txOpts}
        onSave=${(v) => save({ wifi_tx_power: v }, (c) => { c.wifi_tx_power = v; })} />
      <div class="row"><label for="hn">Nom d'hôte</label>
        <input type="text" id="hn" value=${host} maxlength="32" style="width:180px" onInput=${(e) => setHost(e.target.value)}
          onChange=${changeHost} onKeyDown=${(e) => e.key === 'Enter' && e.target.blur()} /></div>
      <div class="row"><span class="sub" style="flex:1 1 220px">Oublie ce réseau et redémarre en point d'accès « ${cfg.hostname} » pour en choisir un autre.</span>
        <button class="btn" onClick=${() => confirm('Oublier le réseau Wi-Fi actuel ? L\'horloge ne sera plus joignable ici avant d\'être reconfigurée.') && reboot({ resetwifi: '1' }, true)}>Changer de réseau…</button></div>
    </section>
    <section class="card" aria-label="Réseaux vus par l'horloge">
      <h2>Réseaux vus par l'horloge <button class="btn small" onClick=${loadScan}>Actualiser</button></h2>
      ${!scan && html`<p class="note">Recherche des réseaux…</p>`}
      ${nets.map((n) => html`<div class="row">
        <span style="display:flex;flex-direction:column"><span style="display:flex;gap:8px;align-items:center">${n.ssid || '(réseau caché)'}
          ${scan.connected === n.bssid && html`<span class="tag">connectée</span>`}</span>
          <span class="sub">${n.bssid} · canal ${n.channel}</span></span>
        <span class="val"><span class="sub">${n.rssi} dBm</span><${Bars} n=${signalBars(n.rssi)} /></span></div>`)}
    </section>
  </div>`;
}

// ---------- Onglet Système
const TZ = Array.from({ length: 25 }, (_, i) => [i - 12, 'UTC ' + (i >= 12 ? '+' : '') + (i - 12)]);
const RDAYS = [['never', 'Jamais'], ['all', 'Tous les jours'], ['1', 'Le lundi'], ['2', 'Le mardi'], ['3', 'Le mercredi'], ['4', 'Le jeudi'], ['5', 'Le vendredi'], ['6', 'Le samedi'], ['0', 'Le dimanche']];

// "2026-12-28 09:12" -> "aujourd'hui à 9 h 12" (today: date of the clock, "2026-12-28")
function whenText(when, today) {
  const [d, t] = when.split(' ');
  const [, mo, da] = d.split('-').map(Number);
  return (d === today ? 'aujourd\'hui' : 'le ' + da + (da === 1 ? 'er ' : ' ') + MONTHS[mo - 1]) + ' à ' + +t.slice(0, 2) + ' h ' + t.slice(3);
}

// New versions of the firmware, found and installed by the clock itself (online.ino)
function MiseAJour({ cfg, wifi, frame, save, toast, install, paused }) {
  const [asked, setAsked] = useState(false);   // Search asked, no answer yet
  const [st, load] = usePoll('/online.json', asked ? 1000 : 10000, !paused);
  useEffect(() => { if (st && !st.checking) setAsked(false); }, [st]);
  useEffect(() => { if (st && st.installing && !paused) install(); }, [st]);   // Page opened during an installation
  const search = async () => {
    setAsked(true);
    try { await post('/online/check', {}); load(); }
    catch (e) { setAsked(false); toast('L\'horloge n\'a pas répondu', true); }
  };
  const searching = asked || (st && st.checking);
  const today = frame && frame.date ? frame.date.split(' ')[0] : '';
  const found = st && st.available;
  let state = '';
  if (searching) state = 'Recherche en cours…';
  else if (st && st.error) state = 'Vérification impossible : ' + st.error;
  else if (st && found) state = 'Nouvelle version disponible';
  else if (st && st.checked) state = 'À jour, vérifié ' + whenText(st.checked, today);
  else if (st) state = 'Pas encore vérifié depuis le démarrage';

  return html`<section class="card" aria-label="Mise à jour">
    <h2>Mise à jour</h2>
    <div class="row"><span>Version installée</span><span class="sub">${wifi ? wifi.version : ''}</span></div>
    ${st && st.failed && html`<p class="note bad" role="alert">La ${st.failed} n'a pas démarré, retour à la ${st.version}.</p>`}
    ${st && st.install_error && html`<p class="note bad" role="alert">Installation impossible : ${st.install_error}. L'horloge garde la ${st.version}.</p>`}
    ${st && !st.enabled ? html`<div class="row"><span class="sub">Mise à jour en ligne indisponible dans cette version.</span></div>` : html`
      <div class="row"><span class="sub" style="flex:1 1 200px" aria-live="polite">${state}</span>
        <button class="btn" disabled=${!st || searching} onClick=${search}>Rechercher</button></div>
      ${found && !searching && html`<div class="row"><span style="flex:1 1 200px"><strong>Version ${found.version}</strong>
          ${found.notes && html`<br /><span class="sub">${found.notes}</span>`}</span>
        <button class="btn dark" onClick=${() => confirm('Installer la version ' + found.version + ' ? L\'horloge redémarre ensuite.') && install(found.version)}>Installer</button></div>`}
      <div class="row"><label for="upd">Rechercher chaque jour</label><input type="checkbox" id="upd" checked=${cfg.update_check !== '0'}
        onChange=${(e) => { const v = e.target.checked ? '1' : '0'; save({ update_check: v }, (c) => { c.update_check = v; }); }} /></div>`}
  </section>`;
}

function Systeme({ cfg, wifi, frame, reset, save, reboot, toast, install, paused }) {
  const [ntp, setNtp] = useState(cfg.ntp_server);
  return html`<div class="cols">
    <div class="stack">
      <section class="card" aria-label="Heure">
        <h2>Heure</h2>
        <${Select} id="tz" label="Fuseau horaire" value=${cfg.timezone} options=${TZ} onSave=${(v) => save({ timezone: v }, (c) => { c.timezone = v; })} />
        <div class="row"><label for="dst">Heure d'été</label><input type="checkbox" id="dst" checked=${cfg.dst === '1'}
          onChange=${(e) => { const v = e.target.checked ? '1' : '0'; save({ dst: v }, (c) => { c.dst = v; }); }} /></div>
        <div class="row"><label for="ntp">Serveur de temps</label><input type="text" id="ntp" value=${ntp} style="width:200px"
          onInput=${(e) => setNtp(e.target.value)} onKeyDown=${(e) => e.key === 'Enter' && e.target.blur()}
          onChange=${() => ntp.trim() && ntp !== cfg.ntp_server && save({ ntp_server: ntp.trim() }, (c) => { c.ntp_server = ntp.trim(); })} /></div>
      </section>
      <section class="card" aria-label="Redémarrages">
        <h2>Redémarrages</h2>
        <div class="row"><span>Automatique</span><span class="val">
          <select aria-label="Jour" value=${cfg.restart.day} onChange=${(e) => save({ restart_day: e.target.value }, (c) => { c.restart.day = e.target.value; })}>${RDAYS.map(([v, t]) => html`<option value=${v}>${t}</option>`)}</select>
          <select aria-label="Heure" value=${cfg.restart.hour} disabled=${cfg.restart.day === 'never'} onChange=${(e) => save({ restart_hour: e.target.value }, (c) => { c.restart.hour = e.target.value; })}>${HOURS.map(([v, t]) => html`<option value=${v}>à ${t}</option>`)}</select></span></div>
        <div class="row"><span>Dernier</span><span class="sub">${reset ? `${reasonText(reset.reason)} · il y a ${uptimeText(reset.time)}` : ''}</span></div>
        <div class="row"><span>Maintenant</span><button class="btn" onClick=${() => confirm('Redémarrer l\'horloge ?') && reboot({ restart: '1' })}>Redémarrer</button></div>
      </section>
    </div>
    <div class="stack">
      <${MiseAJour} cfg=${cfg} wifi=${wifi} frame=${frame} save=${save} toast=${toast} install=${install} paused=${paused} />
      <section class="card" aria-label="Configuration">
        <h2>Configuration</h2>
        <div class="row"><span class="sub" style="flex:1 1 220px">Revient aux réglages d'usine. Le réseau Wi-Fi est conservé.</span>
          <button class="btn danger" onClick=${() => confirm('Restaurer tous les réglages d\'usine ? L\'horloge redémarre.') && reboot({ restoreconfig: '1' })}>Restaurer…</button></div>
      </section>
    </div>
  </div>`;
}

// ---------- Application
const TABS = [['affichage', 'Affichage'], ['phrases', 'Phrases'], ['animation', 'Animation'], ['reseau', 'Réseau'], ['systeme', 'Système']];

const RESTARTING = { text: 'Redémarrage de l\'horloge…', sub: 'La page se recharge d\'elle-même dès que l\'horloge répond.' };

function App() {
  const [cfg, setCfg] = useState(null);
  const [tab, setTabState] = useState(() => (TABS.some(([k]) => '#' + k === location.hash) ? location.hash.slice(1) : 'affichage'));
  const [theme, setThemeState] = useState(document.documentElement.dataset.theme);
  const [msg, setMsg] = useState(null);
  const [overlay, setOverlay] = useState(null);
  const paused = !!overlay;
  const [frame] = usePoll('/frame.json', 500, !paused);
  const [wifi] = usePoll('/getWifiInfo.json', 5000, !paused);
  const [light] = usePoll('/getLightLevel.json', 3000, !paused);
  const [reset] = usePoll('/getResetInfo.json', 30000, !paused);
  const [anim, , setAnim] = usePoll('/animations.json', 2000, !paused);

  useEffect(() => {
    const onHash = () => { const k = location.hash.slice(1); if (TABS.some(([t]) => t === k)) setTabState(k); };
    addEventListener('hashchange', onHash);
    return () => removeEventListener('hashchange', onHash);
  }, []);
  useEffect(() => { getJson('/config.json').then(setCfg).catch(() => setMsg({ text: 'Configuration illisible', err: true })); }, []);
  useEffect(() => { if (msg && !msg.err) { const id = setTimeout(() => setMsg(null), 1800); return () => clearTimeout(id); } }, [msg]);

  const toast = (text, err) => setMsg({ text, err });
  const setTab = (k) => { setTabState(k); history.replaceState(null, '', '#' + k); };
  const setTheme = (t) => { setThemeState(t); document.documentElement.dataset.theme = t; localStorage.setItem('theme', t); };

  // Saves some settings; "apply" updates the local copy of the configuration right away
  const save = async (params, apply) => {
    if (apply) setCfg((c) => { const n = structuredClone(c); apply(n); return n; });
    try { await saveConfig(params); toast('Enregistré'); }
    catch (e) { toast('Pas enregistré : l\'horloge n\'a pas répondu', true); }
  };

  // Actions that restart the clock: wait for it to answer again, then reload the page
  const reboot = async (params, noReturn) => {
    setOverlay(noReturn ? { text: 'Réseau oublié. Connectez-vous au Wi-Fi « ' + cfg.hostname + ' » pour en choisir un autre.' } : RESTARTING);
    try { await saveConfig(params); } catch (e) { /* the clock may close the connection while restarting */ }
    if (noReturn) return;
    await new Promise((r) => setTimeout(r, 6000));
    for (;;) {
      try { await getJson('/getWifiInfo.json'); location.reload(); return; } catch (e) { await new Promise((r) => setTimeout(r, 2000)); }
    }
  };

  // Installs a version (none: follows the installation already running), then reloads the page.
  // Everything else stops asking the clock meanwhile
  const install = async (version) => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const show = (text, progress) => setOverlay({ text, progress, sub: 'Laissez l\'horloge branchée. Elle garde sa version actuelle si l\'installation échoue.' });
    show('Téléchargement…', 0);
    if (version) {
      try { await post('/online/install', { version }); }
      catch (e) { setOverlay(null); toast('L\'horloge n\'a pas accepté l\'installation', true); return; }
    }
    for (let restarting = false; ;) {
      await wait(1000);
      try {
        const st = await getJson('/online.json');
        if (!st.installing) {   // Finished: new version, previous one again, or download that failed
          if (restarting || !st.install_error) { location.reload(); return; }
          setOverlay(null);
          return;
        }
        if (st.restarting) { restarting = true; setOverlay(RESTARTING); } else show('Téléchargement…', st.progress);
      } catch (e) { /* restarting, or a request lost: ask again */ }
    }
  };

  const stopAnim = async () => {
    try { setAnim({ ...anim, ...(await (await post('/animation', { action: 'stop' })).json()) }); } catch (e) { toast('L\'horloge n\'a pas répondu', true); }
  };

  if (!cfg) return html`<p class="loading">${msg ? msg.text : 'Chargement…'}</p>`;
  const animLabel = anim && anim.running ? ((anim.list || []).find((x) => x.key === anim.running) || {}).label || anim.running : '';
  const props = { cfg, wifi, frame, light, reset, anim, setAnim, save, reboot, install, toast, paused };

  return html`<div class="wrap">
    <header class="top">
      <div class="id"><h1><svg role="img" aria-label="Fun O’Clock" width="187" height="36"><use href="logo.svg#logo" /></svg></h1>
        <span class="sub"><b>${cfg.hostname}</b>${wifi ? ` · ${wifi.version} · ${wifi.ip}` : ''}${reset ? ' · en ligne depuis ' + uptimeText(reset.time) : ''}</span></div>
      <div class="actions">
        <${Seg} label="Thème" value=${theme} options=${[['clair', 'Clair'], ['sombre', 'Sombre'], ['auto', 'Auto']]} onChange=${setTheme} />
      </div>
    </header>
    <div class="hero">
      <${Face} frame=${frame} animLabel=${animLabel} />
      <${Tiles} frame=${frame} wifi=${wifi} light=${light} cfg=${cfg} anim=${anim} animLabel=${animLabel} onStop=${stopAnim} />
    </div>
    <nav class="tabs" role="tablist" aria-label="Réglages">
      ${TABS.map(([k, t]) => html`<button role="tab" aria-selected=${tab === k} onClick=${() => setTab(k)}>${t}</button>`)}
    </nav>
    <main>
      ${tab === 'affichage' && html`<${Affichage} ...${props} />`}
      ${tab === 'phrases' && html`<${Phrases} ...${props} />`}
      ${tab === 'animation' && html`<${AnimationTab} ...${props} />`}
      ${tab === 'reseau' && html`<${Reseau} ...${props} />`}
      ${tab === 'systeme' && html`<${Systeme} ...${props} />`}
    </main>
    ${msg && html`<div class=${'toast' + (msg.err ? ' err' : '')} role="status">${msg.text}</div>`}
    ${overlay && html`<div class="overlay"><div class="card" role="status"><strong>${overlay.text}</strong>
      ${overlay.progress != null && html`<progress max="100" value=${overlay.progress} aria-label="Avancement"></progress><span class="sub">${overlay.progress} %</span>`}
      ${overlay.sub && html`<span class="sub">${overlay.sub}</span>`}</div></div>`}
  </div>`;
}

render(html`<${App} />`, document.getElementById('app'));
