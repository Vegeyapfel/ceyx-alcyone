// Liste aller hochgeladenen Aufnahmen – nur mit dem geheimen Abholschlüssel
// (Umgebungsvariable ABHOL_SCHLUESSEL im Vercel-Projekt, steht nicht im Quelltext).
// GET /api/aufnahmen   Header: x-schluessel: <ABHOL_SCHLUESSEL>
import { list } from '@vercel/blob';

export default async function handler(req, res) {
  const soll = process.env.ABHOL_SCHLUESSEL;
  if (!soll || req.headers['x-schluessel'] !== soll) return res.status(403).json({ fehler: 'Kein Zugriff' });
  const alle = [];
  let cursor;
  do {
    const seite = await list({ prefix: 'aufnahmen/', cursor, limit: 1000 });
    alle.push(...seite.blobs.map((b) => ({ pfad: b.pathname, url: b.url, groesse: b.size, zeit: b.uploadedAt })));
    cursor = seite.hasMore ? seite.cursor : undefined;
  } while (cursor);
  res.setHeader('Cache-Control', 'no-store');
  return res.status(200).json(alle);
}
