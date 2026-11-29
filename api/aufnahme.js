// Nimmt eine Sprachaufnahme von aufnahme.html an und legt sie im Vercel-Blob-Speicher ab.
// POST /api/aufnahme?id=<satz>&geraet=<zufallskennung>   Body: die Audiodatei
// Erlaubt sind nur die Satz-Kennungen aus sprecher.js und kleine Audiodateien.
import { put } from '@vercel/blob';
import { SAETZE } from '../sprecher.js';

const ERLAUBT = new Set(SAETZE.map((s) => s.id));
const MAX_BYTES = 4 * 1024 * 1024;
const ENDUNG = { 'audio/webm': 'webm', 'audio/mp4': 'm4a', 'audio/ogg': 'ogg', 'audio/mpeg': 'mp3', 'audio/wav': 'wav' };

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ fehler: 'Nur POST' });
  const id = String(req.query.id || '');
  const geraet = String(req.query.geraet || '').replace(/[^a-z0-9]/gi, '').slice(0, 16);
  if (!ERLAUBT.has(id) || !geraet) return res.status(400).json({ fehler: 'Unbekannter Satz' });
  const typ = String(req.headers['content-type'] || '').split(';')[0].trim();
  if (!ENDUNG[typ]) return res.status(415).json({ fehler: 'Kein Audioformat' });

  const teile = [];
  let groesse = 0;
  for await (const t of req) {
    groesse += t.length;
    if (groesse > MAX_BYTES) return res.status(413).json({ fehler: 'Datei zu groß' });
    teile.push(t);
  }
  if (!groesse) return res.status(400).json({ fehler: 'Leere Datei' });

  await put(`aufnahmen/${geraet}/${id}.${ENDUNG[typ]}`, Buffer.concat(teile), {
    access: 'private', contentType: typ, addRandomSuffix: true,
  });
  return res.status(200).json({ ok: true, groesse });
}
