// Zwischenablage für Folienbilder im privaten Blob-Speicher.
//   POST   /api/folie?name=x.jpg   (Header x-schluessel)  → speichern, Antwort enthält eine Einmal-Marke t
//   GET    /api/folie?name=x.jpg&t=<marke>                 → abrufen (mit CORS, für OneDrive im Browser);
//                                                            der Abholschlüssel verlässt so nie den eigenen Rechner
//   DELETE /api/folie?name=x.jpg&t=<marke> (Header x-schluessel) → löschen
import { put, get, del, list } from '@vercel/blob';
import { randomBytes } from 'node:crypto';

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (req.method === 'OPTIONS') { res.setHeader('Access-Control-Allow-Headers', '*'); return res.status(204).end(); }
  const name = String(req.query.name || '').replace(/[^a-z0-9_.-]/gi, '');
  if (!/^[a-z0-9_-]+\.(jpg|png)$/i.test(name)) return res.status(400).json({ fehler: 'Ungültiger Name' });
  const marke = String(req.query.t || '');
  const mitMarke = /^[a-f0-9]{32}$/.test(marke);

  if (req.method !== 'GET' || !mitMarke) {
    const soll = process.env.ABHOL_SCHLUESSEL;
    const k = req.headers['x-schluessel'] || req.query.k;
    if (!soll || k !== soll) return res.status(403).json({ fehler: 'Kein Zugriff' });
  }

  if (req.method === 'POST') {
    const t = randomBytes(16).toString('hex');
    const teile = []; let n = 0;
    for await (const s of req) { n += s.length; if (n > 4 * 1024 * 1024) return res.status(413).end(); teile.push(s); }
    await put(`folien/${t}/${name}`, Buffer.concat(teile), { access: 'private', contentType: name.endsWith('.png') ? 'image/png' : 'image/jpeg', addRandomSuffix: false, allowOverwrite: true });
    return res.status(200).json({ ok: true, groesse: n, t });
  }
  if (req.method === 'DELETE') {
    const { blobs } = await list({ prefix: mitMarke ? `folien/${marke}/` : `folien/${name}` });
    if (blobs.length) await del(blobs.map((b) => b.url));
    return res.status(200).json({ ok: true, geloescht: blobs.length });
  }
  const pfad = mitMarke ? `folien/${marke}/${name}` : `folien/${name}`;
  const b = await get(pfad, { access: 'private', useCache: false });
  if (!b || !b.stream) return res.status(404).end();
  res.setHeader('Content-Type', b.blob.contentType);
  res.setHeader('Cache-Control', 'no-store');
  const leser = b.stream.getReader();
  for (;;) { const { done, value } = await leser.read(); if (done) break; res.write(Buffer.from(value)); }
  return res.end();
}
