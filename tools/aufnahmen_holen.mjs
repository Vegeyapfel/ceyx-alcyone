// Holt die eigenen Sprachaufnahmen aus dem privaten Vercel-Blob-Speicher.
// Je Satz zählt die neueste Aufnahme. Rohdateien landen in ../aufnahmen_roh/ (außerhalb des Repos).
// Der Abholschlüssel liegt in ../abholschluessel.txt (nicht im Repo).
// Aufruf: node tools/aufnahmen_holen.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const film = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const schluessel = fs.readFileSync(path.join(film, '..', 'abholschluessel.txt'), 'utf8').trim();
const BASIS = 'https://ceyx-max-henri-julian.vercel.app/api/aufnahmen';
const ziel = path.join(film, '..', 'aufnahmen_roh');
fs.mkdirSync(ziel, { recursive: true });

const liste = await (await fetch(BASIS, { headers: { 'x-schluessel': schluessel } })).json();
const neueste = {};
for (const b of liste) {
  if (b.pfad.startsWith('aufnahmen/probe/')) continue;
  const datei = b.pfad.split('/')[2];
  const id = datei.replace(/-[A-Za-z0-9]+\.\w+$/, '');
  if (!neueste[id] || b.zeit > neueste[id].zeit) neueste[id] = b;
}
for (const [id, b] of Object.entries(neueste)) {
  const endung = b.pfad.split('.').pop();
  const r = await fetch(`${BASIS}?datei=${encodeURIComponent(b.pfad)}`, { headers: { 'x-schluessel': schluessel } });
  if (!r.ok) { console.log('FEHLER', id, r.status); continue; }
  fs.writeFileSync(path.join(ziel, `${id}.${endung}`), Buffer.from(await r.arrayBuffer()));
  console.log('geholt', id, endung, b.groesse, 'Bytes', b.zeit);
}
console.log(Object.keys(neueste).length, 'Aufnahmen in', ziel);
