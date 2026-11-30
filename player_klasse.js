// ERZEUGT aus player.js durch tools/klasse_bauen.mjs – nicht von Hand ändern.
// Interaktiver Film-Player: spielt Clips aus clips/<id>.mp4 ab, blendet über,
// zeigt Kapitelkarten, Untertitel und Entscheidungen. Fehlt ein Clip, wird
// stills/<id>.png mit Ken-Burns-Fahrt gezeigt, fehlt auch das, eine Textkarte.

import { startAudio, setAmbience, duck } from './ambience.js';
import { KAPITEL, GESPROCHEN } from './latein.js';
import { entsperre } from './ambience.js';
import { SAETZE } from './sprecher.js';
// Szenen mit eigener Aufnahme (voice_eigen/) – haben Vorrang vor den KI-Stimmen
const EIGENE_STIMME = new Set(SAETZE.flatMap((s) => [s.id, ...(s.auch || [])]));

const $ = (s) => document.querySelector(s);

const AMBIENCE = [['hafen', 'sea'], ['sturm', 'storm'], ['warten', 'night'], ['traum', 'dream'], ['ufer', 'dawn'], ['mole', 'dawn'], ['finale', 'calm'], ['ende', 'calm']];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const story = await (await fetch('story.json')).json();
// Klassenversion: Kapitelverse wörtlich aus dem Unterrichtstext, Untertitel = was der Sprecher sagt
for (const [id, k] of Object.entries(KAPITEL)) if (story.scenes[id]) story.scenes[id].verse = [`${k.la}  ·  Met. XI, ${k.v}`, k.de];
for (const [id, t] of Object.entries(GESPROCHEN)) if (story.scenes[id]) story.scenes[id].subtitle = t;
// Klassenversion: am Ufer keine Abstimmung – es geht immer weiter zur Mole (Ovids Ende)
if (story.scenes.ufer_nah && story.scenes.mole_1) { delete story.scenes.ufer_nah.choice; story.scenes.ufer_nah.next = 'mole_1'; story.scenes.mole_1.set = { end: 'mole' }; }
const layers = [$('#layerA'), $('#layerB')];
let front = 0;
let flags = {};
let path = [];
let skip = null;           // Auflöser zum Überspringen der aktuellen Wartezeit

const vorhanden = new Map();
const vorgeladen = new Set();
function vorladen(scene) {
  const ziele = [scene.next, ...(scene.next_if || []).map((c) => c.goto), ...((scene.choice && scene.choice.options) || []).map((o) => o.goto)];
  for (const z of ziele) {
    if (!z || vorgeladen.has(z)) continue;
    vorgeladen.add(z);
    for (const u of [`clips/${z}.mp4`, `voice_eigen/${z}.mp3`, `voice_el/${z}.mp3`, `voice/${z}.mp3`]) {
      fetch(u, { priority: 'low' }).then((r) => { vorhanden.set(u, r.ok && !(r.headers.get('content-type') || '').includes('text/html')); return r.blob(); }).catch(() => {});
    }
  }
}
async function exists(url) {
  if (vorhanden.has(url)) return vorhanden.get(url);
  vorhanden.set(url, await existsNetz(url));
  return vorhanden.get(url);
}
async function existsNetz(url) {
  try { const r = await fetch(url, { method: 'HEAD' }); return r.ok && !(r.headers.get('content-type') || '').includes('text/html'); }
  catch { return false; }
}

// Testmodus: ?speed=10 spielt alles zehnmal schneller ab
const SPEED = Number(new URLSearchParams(location.search).get('speed')) || 1;

// ---- Klassenversion: anhaltbare Wartezeiten, Szenensprünge ----
let pausiert = false;
let lauf = 0;              // jede Szene bekommt eine Nummer; ein Sprung macht alte Abläufe ungültig
let jetzt = null;          // laufende Szene
const wartende = new Set();

function wait(ms) {
  ms /= SPEED;
  return new Promise((resolve) => {
    const w = { rest: ms, seit: 0, t: 0 };
    w.los = () => { w.seit = performance.now(); w.t = setTimeout(w.fertig, w.rest); };
    w.halt = () => { clearTimeout(w.t); w.rest = Math.max(0, w.rest - (performance.now() - w.seit)); };
    w.fertig = () => { clearTimeout(w.t); wartende.delete(w); if (skip === w.fertig) skip = null; resolve(); };
    wartende.add(w);
    skip = w.fertig;
    if (!pausiert) w.los();
  });
}
/** Wie wait, löst aber nie auf, wenn inzwischen eine andere Szene gestartet wurde. */
const warte = (ich, ms) => wait(ms).then(() => (ich === lauf ? undefined : new Promise(() => {})));

const angehalten = { videos: [], stimme: false };
window.__film = {
  get pausiert() { return pausiert; },
  get szene() { return jetzt; },
  pause() {
    if (pausiert || !jetzt) return;
    pausiert = true;
    wartende.forEach((w) => w.halt());
    angehalten.videos = [...document.querySelectorAll('.layer video')].filter((v) => !v.paused);
    angehalten.videos.forEach((v) => v.pause());
    angehalten.stimme = !voice.paused;
    voice.pause();
    duck(true);
    document.body.classList.add('k-pause');
  },
  weiter() {
    if (!pausiert) return;
    pausiert = false;
    angehalten.videos.forEach((v) => v.play().catch(() => {}));
    if (angehalten.stimme) voice.play().catch(() => {}); else duck(false);
    wartende.forEach((w) => w.los());
    document.body.classList.remove('k-pause');
  },
  /** Springt in eine Szene (die laufende von vorn oder die vorige). */
  springe(ziel) {
    const id = ziel === 'zurueck' ? (path.length >= 2 ? (path.pop(), path.pop()) : path.pop()) : (path.pop(), jetzt);
    if (!id) return;
    lauf++;
    pausiert = false;
    document.body.classList.remove('k-pause');
    wartende.forEach((w) => clearTimeout(w.t));
    wartende.clear();
    skip = null;
    voice.pause();
    duck(false);
    subtitle(null);
    $('#choice').classList.add('hidden');
    $('#chapter').classList.add('hidden');
    playScene(id);
  },
};

async function showChapter(scene) {
  if (!scene.chapter) return;
  const el = $('#chapter');
  el.querySelector('.mark').textContent = scene.chapter;
  el.querySelector('.latin').textContent = scene.verse ? scene.verse[0] : '';
  el.querySelector('.german').textContent = scene.verse ? scene.verse[1] : '';
  el.classList.remove('hidden');
  await wait(4200);
  el.classList.add('hidden');
}

function subtitle(text) {
  const el = $('#subtitle');
  if (!text) { el.classList.add('hidden'); return; }
  el.textContent = text;
  el.classList.remove('hidden');
}

const voice = new Audio();
voice.volume = 0.95;
voice.onplay = () => duck(true);
voice.onended = () => duck(false);
/** Spielt voice/<id>.mp3 und liefert seine Dauer in ms (0, falls keine Datei). */
async function speak(id) {
  voice.pause();
  // Bessere Aufnahmen (ElevenLabs) haben Vorrang vor den Edge-Stimmen
  let ok = false;
  for (const dir of [...(EIGENE_STIMME.has(id) ? ['voice_eigen'] : []), 'voice_el', 'voice']) {
    voice.src = `${dir}/${id}.mp3`;
    ok = await new Promise((r) => { voice.onloadedmetadata = () => r(true); voice.onerror = () => r(false); });
    if (ok) break;
  }
  if (!ok) return 0;
  voice.play().catch(() => {});
  return voice.duration * 1000;
}

/** Lesezeit: gut 60 ms pro Zeichen, mindestens 3,5 s. */
const readTime = (t) => (t ? Math.max(3500, t.length * 62) : 0);

async function playScene(id) {
  const ich = ++lauf;
  jetzt = id;
  const scene = story.scenes[id];
  path.push(id);
  vorladen(scene);
  if (scene.set) Object.assign(flags, scene.set);
  setAmbience((AMBIENCE.find(([p]) => id.startsWith(p)) || [])[1]);

  const next = layers[1 - front];
  const video = next.querySelector('video');
  const still = next.querySelector('.still');
  video.classList.remove('hold');
  still.className = 'still';
  still.style.backgroundImage = '';
  still.textContent = '';
  next.dataset.fx = scene.fx || '';
  video.removeAttribute('src');
  video.style.display = 'none';

  // Lippensynchrone Fassung (mit eigener Tonspur) hat Vorrang
  const synced = scene.lipsync && await exists(`lipsync/${id}.mp4`);
  const clip = synced ? `lipsync/${id}.mp4` : `clips/${id}.mp4`;
  video.muted = !synced;
  const img = `stills/${id}.png`;
  let duration = 6000;
  // Feinschnitt aus story.json: später einsteigen, je nach vorheriger Szene
  // (start_from), und/oder langsamer abspielen (rate)
  const ab = (scene.start_from || {})[path[path.length - 2]] || 0;
  const tempo = scene.rate || 1;

  if (await exists(clip)) {
    video.src = clip;
    video.playbackRate = 1;
    video.style.display = '';
    await new Promise((r) => { video.onloadeddata = r; video.onerror = r; video.load(); });
    if (ab) await new Promise((r) => { video.onseeked = r; video.currentTime = ab; setTimeout(r, 1500); });
    duration = ((video.duration || 5) - ab) * 1000 / tempo;
  } else if (await exists(img)) {
    still.style.backgroundImage = `url(${img})`;
    still.classList.add('kenburns');
  } else {
    still.classList.add('card');
    still.textContent = `[${id}] ${scene.image}`;
  }

  if (ich !== lauf) return;
  // Klassenversion: ohne Kapitelkarte beginnt die Stimme schon mit der Überblendung
  const frueh = !scene.chapter && scene.subtitle && !synced;
  const fruehStimme = frueh ? speak(id) : null;
  if (frueh) subtitle(scene.subtitle);
  // Kapitelkarte liegt über dem Bild; das Bild blendet darunter schon auf.
  const chapter = showChapter(scene);
  layers[front].classList.remove('on');
  next.classList.add('on');
  front = 1 - front;
  await chapter;
  if (ich !== lauf) return;

  if (video.style.display !== 'none') { video.currentTime = ab; video.playbackRate = tempo; video.play().catch(() => {}); }
  subtitle(scene.subtitle);
  if (synced) duck(true);
  const voiceMs = fruehStimme ? await fruehStimme : (scene.subtitle && !synced ? await speak(id) : 0);
  if (ich !== lauf) return;

  // Clip läuft durch; reicht er nicht zum Lesen, bleibt das letzte Bild mit
  // langsamer Fahrt stehen, statt den Untertitel abzuschneiden.
  // Die nächste Szene blendet schon 0,45 s vor Clipende ein – kein Standbild am Ende
  const need = voiceMs ? Math.max(duration - 450, voiceMs + 150) : Math.max(duration - 450, readTime(scene.subtitle));
  if (video.style.display !== 'none' && need > duration) {
    const rate = Math.max(0.65, duration / need);
    video.playbackRate = tempo * rate;
    duration /= rate;
  }
  if (video.style.display !== 'none' && need > duration) {
    await warte(ich, duration - 150);
    video.pause();
    video.classList.add('hold');
    await warte(ich, need - duration + 150);
  } else {
    await warte(ich, need);
  }

  if (synced) duck(false);

  let target;
  if (scene.choice) target = await choose(scene.choice);
  else if (scene.next_if) target = scene.next_if.find((c) => !c.flag || flags[c.flag] === c.is).goto;
  else target = scene.next;

  if (ich !== lauf) return;
  subtitle(null);
  if (scene.end) return finish(scene.end);
  return playScene(target);
}

function choose(choice) {
  return new Promise((resolve) => {
    const el = $('#choice');
    el.querySelector('.question').textContent = choice.prompt;
    const box = el.querySelector('.options');
    box.innerHTML = '';
    const pick = (o) => {
      window.removeEventListener('keydown', onKey);
      Object.assign(flags, o.set || {});
      el.classList.add('hidden');
      resolve(o.goto);
    };
    if (window.__autoChoose) { const o = window.__autoChoose(choice); setTimeout(() => pick(o), 200); }
    const onKey = (e) => { const i = Number(e.key) - 1; if (choice.options[i]) pick(choice.options[i]); };
    choice.options.forEach((o, i) => {
      const b = document.createElement('button');
      b.innerHTML = `<span class="key">${i + 1}</span>`;
      b.append(o.label);
      b.onclick = () => pick(o);
      box.append(b);
    });
    window.addEventListener('keydown', onKey);
    el.classList.remove('hidden');
  });
}

const ENDINGS = {
  ovid: ['Ende', 'Das Ende, wie Ovid es erzählt: Beide leben als Eisvögel weiter.'],
  shore: ['Ende', 'Ein anderes Ende: Alkyone bleibt am Ufer.'],
};

function finish(kind) {
  layers.forEach((l) => l.classList.remove('on'));
  const [t, p] = ENDINGS[kind];
  $('#end .endtitle').textContent = t;
  const WEGE = {
    farewell: { plea: 'Alkyone flehte Ceyx an zu bleiben', kiss: 'Alkyone ließ Ceyx mit einem Kuss ziehen' },
    storm: { name: 'Ceyx rief im Sturm ihren Namen', star: 'Ceyx blickte zum verhüllten Morgenstern' },
    waiting: { pray: 'sie betete Nacht für Nacht zu Juno', weave: 'sie webte ein Gewand für seine Rückkehr' },
    dream: { reach: 'im Traum griff sie nach ihm', ask: 'im Traum fragte sie, ob er es wirklich sei' },
  };
  const wege = Object.entries(WEGE).map(([k, m]) => m[flags[k]]).filter(Boolean);
  $('#end .path').innerHTML = `${p}<br><br><em>Dein Weg:</em> ${wege.join(' · ')}.`;
  $('#end').classList.remove('hidden');
}

/**
 * Vollbild und Querformat. Beides darf nur aus einer Nutzergeste heraus
 * angefordert werden, deshalb hängt es am Startknopf. Auf iPhones lehnt Safari
 * den Vollbildmodus für die Seite ab; dort greift der Hinweis „Gerät drehen".
 */
/** Kurze Meldung unten links – nur sichtbar, wenn etwas schiefgeht. */
function toast(text) {
  let el = $('#toast');
  if (!el) { el = document.createElement('div'); el.id = 'toast'; document.body.appendChild(el); }
  el.textContent = text;
  el.classList.add('on');
  setTimeout(() => el.classList.remove('on'), 6000);
}

// iPhone und iPad: Safari kennt kein Vollbild für Seiten, nur für Videos. Als
// App auf dem Home-Bildschirm läuft die Seite dagegen ohne Safari-Leisten.
const IOS = /iP(hone|ad|od)/.test(navigator.platform)
  || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.platform));
const ALS_APP = matchMedia('(display-mode: fullscreen)').matches
  || matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

async function goFullscreen() {
  const el = document.documentElement;
  if (!document.fullscreenEnabled && !el.webkitRequestFullscreen) {
    if (IOS && !ALS_APP) toast('Für Vollbild: unten auf Teilen tippen, dann „Zum Home-Bildschirm“ – von dort startet der Film ohne Safari-Leisten.');
    else toast('Vollbild wird von diesem Browser nicht angeboten');
    return;
  }
  try {
    await (el.requestFullscreen?.({ navigationUI: 'hide' }) ?? el.webkitRequestFullscreen?.());
  } catch (e) {
    toast(`Vollbild abgelehnt: ${e.name} – ${e.message}`);
  }
  try { await screen.orientation?.lock?.('landscape'); } catch { /* nicht unterstützt */ }
}

async function toggleFullscreen() {
  if (document.fullscreenElement || document.webkitFullscreenElement) {
    try { await (document.exitFullscreen?.() ?? document.webkitExitFullscreen?.()); } catch { /* egal */ }
  } else {
    await goFullscreen();
  }
}

// Taste F schaltet um (F11 fängt der Browser selbst ab), Knopf oben rechts ebenso.
window.addEventListener('keydown', (e) => {
  if (e.key === 'f' || e.key === 'F') toggleFullscreen();
});
$('#fs').onclick = toggleFullscreen;
for (const ev of ['fullscreenchange', 'webkitfullscreenchange']) {
  document.addEventListener(ev, () => {
    const on = !!(document.fullscreenElement || document.webkitFullscreenElement);
    $('#fs').textContent = on ? '⛶' : '⛶';
    $('#fs').title = on ? 'Vollbild verlassen (F)' : 'Vollbild (F)';
  });
}

/** Chrome lehnt die erste Anfrage gelegentlich ab; dann beim nächsten Tippen erneut. */
function retryFullscreenOnTap() {
  if (document.fullscreenElement || document.webkitFullscreenElement) return;
  const once = () => { goFullscreen(); window.removeEventListener('pointerdown', once); };
  window.addEventListener('pointerdown', once, { once: true });
}

$('#start').onclick = async () => {
  // Ton zuerst – Safari erlaubt ihn nur direkt im Moment des Tippens
  startAudio();
  entsperre(voice);
  await goFullscreen();
  retryFullscreenOnTap();
  await startAudio();
  $('#title').classList.add('hidden');
  playScene(story.start);
};
$('#again').onclick = () => {
  startAudio();
  entsperre(voice);
  flags = {}; path = [];
  $('#end').classList.add('hidden');
  playScene(story.start);
};
window.addEventListener('keydown', (e) => { if (e.code === 'Space' && skip) { e.preventDefault(); skip(); } });

// Debug: ?scene=<id> springt direkt in eine Szene
const q = new URLSearchParams(location.search).get('scene');
if (q && story.scenes[q]) { $('#title').classList.add('hidden'); window.addEventListener('pointerdown', startAudio, { once: true }); playScene(q); }
