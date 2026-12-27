// import.js : import unique des anciennes listes (YAML GitHub converties en JSON) dans la base.
// Usage : node server/import.js <dossier>   avec <dossier>/<liste>.json et <dossier>/images/<liste>/*.jpg
// Ne fait rien si une liste du même nom existe déjà.
import path from 'node:path'
import { readFile, readdir } from 'node:fs/promises'
import { pool, migrate } from './db.js'

const dossier = process.argv[2]
if (!dossier) { console.error('Usage : node server/import.js <dossier>'); process.exit(1) }

await migrate()
const fichiers = (await readdir(dossier)).filter((f) => f.endsWith('.json')).sort()

for (const [position, fichier] of fichiers.entries()) {
  const slug = path.basename(fichier, '.json')
  const cadeaux = JSON.parse(await readFile(path.join(dossier, fichier), 'utf8'))
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const { rows } = await client.query(
      'INSERT INTO lists (slug, position) VALUES ($1, $2) ON CONFLICT (slug) DO NOTHING RETURNING id', [slug, position])
    if (!rows[0]) { console.log(`${slug} : déjà en base, ignorée`); await client.query('ROLLBACK'); continue }
    const listId = rows[0].id

    for (const [i, c] of cadeaux.entries()) {
      let imageId = null
      let imageUrl = ''
      if (/^https?:\/\//.test(c.image || '')) imageUrl = c.image
      else if (c.image) {
        const data = await readFile(path.join(dossier, c.image)).catch(() => null)
        if (data) {
          const mime = /\.png$/i.test(c.image) ? 'image/png' : /\.webp$/i.test(c.image) ? 'image/webp' : 'image/jpeg'
          const r = await client.query('INSERT INTO images (mime, data) VALUES ($1, $2) RETURNING id', [mime, data])
          imageId = r.rows[0].id
        } else console.warn(`${slug} : image manquante ${c.image}`)
      }
      await client.query(
        `INSERT INTO gifts (list_id, nom, titre2, titre3, lien, image_id, image_url, cadrage, position,
                            reserved, reservation_hash, reserved_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, CASE WHEN $10 THEN now() END)`,
        [listId, String(c.nom), String(c.titre2 ?? ''), String(c.titre3 ?? ''), c.lien || '', imageId, imageUrl,
          c.cadrage || '', i + 1, !!c.reserve, c.reserve && c.jeton ? c.jeton : null])
    }
    await client.query('COMMIT')
    console.log(`${slug} : ${cadeaux.length} cadeaux importés`)
  } catch (e) {
    await client.query('ROLLBACK')
    throw e
  } finally {
    client.release()
  }
}
await pool.end()
