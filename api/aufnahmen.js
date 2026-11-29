// Abholen der Aufnahmen – nur mit dem geheimen Abholschlüssel
// (Umgebungsvariable ABHOL_SCHLUESSEL im Vercel-Projekt, steht nicht im Quelltext).
// Der Speicher ist privat: ohne diesen Weg kommt niemand an die Dateien.
//   GET /api/aufnahmen                 → Liste aller Aufnahmen
//   GET /api/aufnahmen?datei=<pfad>    → eine Aufnahme herunterladen
//   Header jeweils: x-schluessel: <ABHOL_SCHLUESSEL>
import { list, get } from '@vercel/blob';

export default async function handler(req, res) {
  const soll = process.env.ABHOL_SCHLUESSEL;
  if (!soll || req.headers['x-schluessel'] !== soll) return res.status(403).json({ fehler: 'Kein Zugriff' });
  res.setHeader('Cache-Control', 'no-store');

  const datei = String(req.query.datei || '');
  if (datei) {
    if (!datei.startsWith('aufnahmen/')) return res.status(400).json({ fehler: 'Ungültiger Pfad' });
    const b = await get(datei, { access: 'private', useCache: false });
    if (!b) return res.status(404).json({ fehler: 'Nicht gefunden' });
    res.setHeader('Content-Type', b.blob.contentType || 'application/octet-stream');
    const leser = b.stream.getReader();
    for (;;) {
      const { done, value } = await leser.read();
      if (done) break;
      res.write(Buffer.from(value));
    }
    return res.end();
  }

  const alle = [];
  let cursor;
  do {
    const seite = await list({ prefix: 'aufnahmen/', cursor, limit: 1000 });
    alle.push(...seite.blobs.map((b) => ({ pfad: b.pathname, groesse: b.size, zeit: b.uploadedAt })));
    cursor = seite.hasMore ? seite.cursor : undefined;
  } while (cursor);
  return res.status(200).json(alle);
}
