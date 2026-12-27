// index.js : API de WishList + service des fichiers du site (site/)
import crypto from 'node:crypto'
import { promisify } from 'node:util'
import path from 'node:path'
import { readFile, readdir, access } from 'node:fs/promises'
import express from 'express'
import { pool, query, migrate } from './db.js'

const PORT = Number(process.env.PORT || 3000)
const SITE_DIR = path.resolve(import.meta.dirname, '../site')
const COOKIE = 'wl_session'
const SESSION_DAYS = 30
const COOKIE_SECURE = process.env.COOKIE_SECURE !== 'false'
const THEMES = ['normal', 'noel']

const scrypt = promisify(crypto.scrypt)
const app = express()
app.set('trust proxy', true)
app.disable('x-powered-by')
app.use(express.json({ limit: '5mb' }))   // images déposées : JPEG en base64 (~3 Mo max)


/* ===== 1. Outils ===== */

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status }
}
const route = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next)

const SLUG = /^[a-z0-9_-]{1,30}$/
const URL_OK = /^https?:\/\/\S{1,2000}$/
const IMAGE_LOCALE = /^\/(?:api\/)?images\/(\d{1,9})(?:\.jpg)?$/
const CTRL = /[\u0000-\u001f\u007f]/
const CADRAGE = /^\d{1,3} \d{1,3} [0-3](\.\d{1,2})?$/
const JETON = /^[A-Za-z0-9-]{20,80}$/
const B64_JPEG = /^\/9j\/[A-Za-z0-9+/]+=*$/
const MAX_IMAGE = 3_000_000

function texte(v, max, { requis = false, nomChamp = 'Texte' } = {}) {
  if (v === undefined || v === null || v === '') {
    if (requis) throw new HttpError(400, `${nomChamp} obligatoire`)
    return ''
  }
  if (typeof v !== 'string' || CTRL.test(v)) throw new HttpError(400, `${nomChamp} invalide`)
  const t = v.trim()
  if (requis && !t) throw new HttpError(400, `${nomChamp} obligatoire`)
  if (t.length > max) throw new HttpError(400, `${nomChamp} trop long (${max} caractères max)`)
  return t
}
const optionnel = (v, re, message) => {
  if (v === undefined || v === null || v === '') return ''
  if (typeof v !== 'string' || !re.test(v)) throw new HttpError(400, message)
  return v
}
const id = (v) => {
  const n = Number(v)
  if (!Number.isInteger(n) || n < 1) throw new HttpError(400, 'Identifiant invalide')
  return n
}
const empreinte = (txt) => crypto.createHash('sha256').update(txt).digest('hex')

async function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex')
  const hash = await scrypt(password, salt, 64)
  return `${salt}:${hash.toString('hex')}`
}
async function checkPassword(password, stored) {
  const [salt, hex] = stored.split(':')
  const hash = await scrypt(password, salt, 64)
  return crypto.timingSafeEqual(hash, Buffer.from(hex, 'hex'))
}

function readCookie(req, name) {
  const found = (req.headers.cookie || '').split(';').map((c) => c.trim().split('='))
    .find(([key]) => key === name)
  return found ? decodeURIComponent(found.slice(1).join('=')) : null
}
function setSessionCookie(res, token, maxAgeSec) {
  const parts = [`${COOKIE}=${token}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${maxAgeSec}`]
  if (COOKIE_SECURE) parts.push('Secure')
  res.setHeader('Set-Cookie', parts.join('; '))
}

// Anti force brute sur la connexion (par IP)
const tentatives = new Map()
function limiteConnexion(req, _res, next) {
  const now = Date.now()
  const e = tentatives.get(req.ip) || { n: 0, reset: now + 15 * 60_000 }
  if (now > e.reset) { e.n = 0; e.reset = now + 15 * 60_000 }
  e.n += 1
  tentatives.set(req.ip, e)
  if (e.n > 10) return next(new HttpError(429, 'Trop de tentatives, réessaie dans quelques minutes'))
  next()
}

// Utilisateur connecté (ou null), lu depuis le cookie de session
async function utilisateur(req) {
  const token = readCookie(req, COOKIE)
  if (!token) return null
  const { rows } = await query(
    `SELECT u.id, u.username, u.is_admin FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token = $1 AND s.expires_at > now()`, [token])
  return rows[0] || null
}
const admin = route(async (req, _res, next) => {
  const u = await utilisateur(req)
  if (!u) throw new HttpError(401, 'Session expirée, reconnecte-toi')
  if (!u.is_admin) throw new HttpError(403, 'Réservé aux administrateurs')
  req.user = u
  next()
})

// Thème courant (gardé en mémoire, injecté dans la page)
let theme = 'normal'

// Cadeau tel qu'envoyé au site (jamais l'empreinte de réservation)
const cadeauPublic = (g) => ({
  id: g.id,
  nom: g.nom,
  titre2: g.titre2,
  titre3: g.titre3,
  lien: g.lien,
  // URL en .jpg : Cloudflare met les images en cache (les téléphones ne les téléchargent plus depuis le serveur)
  image: g.image_id ? `/images/${g.image_id}.jpg` : g.image_url,
  cadrage: g.cadrage,
  reserve: g.reserved,
})

async function listeParSlug(slug) {
  if (!SLUG.test(slug || '')) throw new HttpError(400, 'Liste invalide')
  const { rows } = await query('SELECT id, slug FROM lists WHERE slug = $1', [slug])
  if (!rows[0]) throw new HttpError(404, 'Liste introuvable')
  return rows[0]
}

/** Champs d'un cadeau envoyés par le formulaire admin (+ image déposée éventuelle). */
function lireCadeau(b) {
  const c = {
    nom: texte(b.nom, 100, { requis: true, nomChamp: 'Le nom du cadeau' }),
    titre2: texte(b.titre2, 150, { nomChamp: 'Le titre 2' }),
    titre3: texte(b.titre3, 150, { nomChamp: 'Le titre 3' }),
    lien: optionnel(b.lien, URL_OK, 'Lien invalide (il doit commencer par http:// ou https://)'),
    cadrage: optionnel(b.cadrage, CADRAGE, 'Cadrage invalide'),
    imageUrl: '',
    imageId: null,
    imageData: null,
  }
  const image = b.image || ''
  const locale = typeof image === 'string' && image.match(IMAGE_LOCALE)
  if (locale) c.imageId = Number(locale[1])
  else c.imageUrl = optionnel(image, URL_OK, "URL d'image invalide")
  if (b.imageData) {
    if (typeof b.imageData !== 'string' || b.imageData.length > MAX_IMAGE || !B64_JPEG.test(b.imageData)) {
      throw new HttpError(400, 'Image invalide ou trop lourde')
    }
    c.imageData = Buffer.from(b.imageData, 'base64')
    c.imageUrl = ''
    c.imageId = null
  }
  return c
}

async function enregistrerImage(client, data) {
  const { rows } = await client.query('INSERT INTO images (data) VALUES ($1) RETURNING id', [data])
  return rows[0].id
}


/* ===== 2. Compte ===== */

app.get('/api/me', route(async (req, res) => {
  const u = await utilisateur(req)
  res.json({ user: u && { username: u.username, admin: u.is_admin }, theme })
}))

app.post('/api/login', limiteConnexion, route(async (req, res) => {
  const username = texte(req.body?.username, 50, { requis: true, nomChamp: "L'identifiant" }).toLowerCase()
  const password = typeof req.body?.password === 'string' ? req.body.password : ''
  const { rows } = await query('SELECT id, username, password_hash, is_admin FROM users WHERE username = $1', [username])
  if (!rows[0] || !password || !(await checkPassword(password, rows[0].password_hash))) {
    throw new HttpError(401, 'Identifiant ou mot de passe incorrect')
  }
  const token = crypto.randomBytes(32).toString('hex')
  await query(`INSERT INTO sessions (token, user_id, expires_at) VALUES ($1, $2, now() + interval '${SESSION_DAYS} days')`,
    [token, rows[0].id])
  setSessionCookie(res, token, SESSION_DAYS * 86400)
  tentatives.delete(req.ip)
  res.json({ user: { username: rows[0].username, admin: rows[0].is_admin } })
}))

app.post('/api/logout', route(async (req, res) => {
  const token = readCookie(req, COOKIE)
  if (token) await query('DELETE FROM sessions WHERE token = $1', [token])
  setSessionCookie(res, '', 0)
  res.json({ ok: true })
}))


/* ===== 3. Listes et cadeaux (public) ===== */

app.get('/api/lists', route(async (_req, res) => {
  const { rows } = await query('SELECT slug FROM lists ORDER BY position, id')
  res.json(rows.map((r) => r.slug))
}))

app.get('/api/lists/:slug', route(async (req, res) => {
  const liste = await listeParSlug(req.params.slug)
  const { rows } = await query('SELECT * FROM gifts WHERE list_id = $1 ORDER BY position, id', [liste.id])
  res.set('Cache-Control', 'no-store').json(rows.map(cadeauPublic))
}))

app.get(['/api/images/:id', '/images/:id.jpg'], route(async (req, res) => {
  const { rows } = await query('SELECT mime, data FROM images WHERE id = $1', [id(req.params.id)])
  if (!rows[0]) throw new HttpError(404, 'Image introuvable')
  res.set({ 'Content-Type': rows[0].mime, 'Cache-Control': 'public, max-age=31536000, immutable' })
  res.send(rows[0].data)
}))

// Réservation anonyme : on garde seulement l'empreinte du code secret (pour pouvoir annuler)
app.post('/api/gifts/:id/reserve', route(async (req, res) => {
  const jeton = optionnel(req.body?.jeton, JETON, 'Code de réservation invalide')
  const { rowCount } = await query(
    `UPDATE gifts SET reserved = true, reservation_hash = $2, reserved_at = now()
     WHERE id = $1 AND NOT reserved`, [id(req.params.id), jeton ? empreinte(jeton) : null])
  if (!rowCount) throw new HttpError(409, 'Ce cadeau vient déjà d\'être réservé par quelqu\'un d\'autre')
  res.json({ ok: true })
}))

// Annulation : la personne qui a réservé (code secret) ou un admin
app.post('/api/gifts/:id/unreserve', route(async (req, res) => {
  const giftId = id(req.params.id)
  const jeton = optionnel(req.body?.jeton, JETON, 'Code de réservation invalide')
  const u = await utilisateur(req)
  const { rows } = await query('SELECT reserved, reservation_hash FROM gifts WHERE id = $1', [giftId])
  if (!rows[0]) throw new HttpError(404, 'Cadeau introuvable')
  if (!rows[0].reserved) return res.json({ ok: true })
  const sienne = jeton && rows[0].reservation_hash === empreinte(jeton)
  if (!sienne && !u?.is_admin) throw new HttpError(403, "Seule la personne qui a réservé (ou l'admin) peut annuler")
  await query('UPDATE gifts SET reserved = false, reservation_hash = NULL, reserved_at = NULL WHERE id = $1', [giftId])
  res.json({ ok: true })
}))


/* ===== 4. Administration ===== */

app.post('/api/lists', admin, route(async (req, res) => {
  const slug = texte(req.body?.slug, 30, { requis: true, nomChamp: 'Le prénom' }).toLowerCase()
  if (!SLUG.test(slug)) throw new HttpError(400, 'Prénom invalide (lettres sans accent, chiffres, - ou _)')
  const { rowCount } = await query(
    `INSERT INTO lists (slug, position) VALUES ($1, (SELECT coalesce(max(position), 0) + 1 FROM lists))
     ON CONFLICT (slug) DO NOTHING`, [slug])
  if (!rowCount) throw new HttpError(409, 'Cette liste existe déjà')
  res.status(201).json({ slug })
}))

app.delete('/api/lists/:slug', admin, route(async (req, res) => {
  const liste = await listeParSlug(req.params.slug)
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const { rows } = await client.query('DELETE FROM gifts WHERE list_id = $1 RETURNING image_id', [liste.id])
    const images = rows.map((r) => r.image_id).filter(Boolean)
    if (images.length) await client.query('DELETE FROM images WHERE id = ANY($1)', [images])
    await client.query('DELETE FROM lists WHERE id = $1', [liste.id])
    await client.query('COMMIT')
  } catch (e) { await client.query('ROLLBACK'); throw e } finally { client.release() }
  res.json({ ok: true })
}))

app.post('/api/lists/:slug/gifts', admin, route(async (req, res) => {
  const liste = await listeParSlug(req.params.slug)
  const c = lireCadeau(req.body || {})
  if (c.imageId) throw new HttpError(400, "URL d'image invalide")
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const imageId = c.imageData ? await enregistrerImage(client, c.imageData) : null
    const { rows } = await client.query(
      `INSERT INTO gifts (list_id, nom, titre2, titre3, lien, image_id, image_url, cadrage, position)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, (SELECT coalesce(max(position), 0) + 1 FROM gifts WHERE list_id = $1))
       RETURNING *`,
      [liste.id, c.nom, c.titre2, c.titre3, c.lien, imageId, c.imageUrl, (imageId || c.imageUrl) ? c.cadrage : ''])
    await client.query('COMMIT')
    res.status(201).json(cadeauPublic(rows[0]))
  } catch (e) { await client.query('ROLLBACK'); throw e } finally { client.release() }
}))

app.put('/api/gifts/:id', admin, route(async (req, res) => {
  const giftId = id(req.params.id)
  const c = lireCadeau(req.body || {})
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const { rows: avant } = await client.query('SELECT image_id FROM gifts WHERE id = $1 FOR UPDATE', [giftId])
    if (!avant[0]) throw new HttpError(404, 'Cadeau introuvable')
    const ancienne = avant[0].image_id
    if (c.imageId && c.imageId !== ancienne) throw new HttpError(400, "URL d'image invalide")
    const imageId = c.imageData ? await enregistrerImage(client, c.imageData) : c.imageId
    const { rows } = await client.query(
      `UPDATE gifts SET nom = $2, titre2 = $3, titre3 = $4, lien = $5, image_id = $6, image_url = $7, cadrage = $8
       WHERE id = $1 RETURNING *`,
      [giftId, c.nom, c.titre2, c.titre3, c.lien, imageId, c.imageUrl, (imageId || c.imageUrl) ? c.cadrage : ''])
    if (ancienne && ancienne !== imageId) await client.query('DELETE FROM images WHERE id = $1', [ancienne])
    await client.query('COMMIT')
    res.json(cadeauPublic(rows[0]))
  } catch (e) { await client.query('ROLLBACK'); throw e } finally { client.release() }
}))

app.delete('/api/gifts/:id', admin, route(async (req, res) => {
  const { rows } = await query('DELETE FROM gifts WHERE id = $1 RETURNING image_id', [id(req.params.id)])
  if (!rows[0]) throw new HttpError(404, 'Cadeau introuvable')
  if (rows[0].image_id) await query('DELETE FROM images WHERE id = $1', [rows[0].image_id])
  res.json({ ok: true })
}))

app.put('/api/settings', admin, route(async (req, res) => {
  const t = req.body?.theme
  if (!THEMES.includes(t)) throw new HttpError(400, 'Thème inconnu')
  await query(`INSERT INTO settings (key, value) VALUES ('theme', $1)
               ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`, [t])
  theme = t
  res.json({ theme })
}))


/* ===== 5. Site ===== */

app.get('/healthz', (_req, res) => res.send('ok'))
app.use('/api', (_req, _res, next) => next(new HttpError(404, 'Route inconnue')))

// Cloudflare garde CSS/JS en cache plusieurs heures : le site est servi sous /v/<empreinte>/,
// l'empreinte change dès qu'un fichier change (les imports relatifs des modules suivent).
async function empreinteSite(dossier) {
  const h = crypto.createHash('sha1')
  const fichiers = (await readdir(dossier, { recursive: true, withFileTypes: true }))
    .filter((f) => f.isFile()).map((f) => path.join(f.parentPath, f.name)).sort()
  for (const f of fichiers) h.update(f).update(await readFile(f))
  return h.digest('hex').slice(0, 10)
}
const VERSION = await empreinteSite(SITE_DIR)
// Paquet unique site/app.js (construit par esbuild dans l'image Docker) s'il existe, sinon les modules
const PAQUET = await access(path.join(SITE_DIR, 'app.js')).then(() => true, () => false)
const pageBrute = (await readFile(path.join(SITE_DIR, 'index.html'), 'utf8'))
  .replace('href="style.css"', `href="/v/${VERSION}/style.css"`)
  .replace('<script type="module" src="js/main.js"></script>', PAQUET
    ? `<script defer src="/v/${VERSION}/app.js"></script>`
    : `<script type="module" src="/v/${VERSION}/js/main.js"></script>`)

app.get(['/', '/index.html'], (_req, res) => {
  res.set({ 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' })
  res.send(pageBrute.replace('<html lang="fr">', `<html lang="fr" data-theme="${theme}">`))
})
app.use('/v/:version', express.static(SITE_DIR, { index: false, maxAge: '1y', immutable: true }))
app.use(express.static(SITE_DIR, { index: false, maxAge: '1h' }))

app.use((err, _req, res, _next) => {
  const status = err.status || (err.type === 'entity.too.large' ? 413 : 500)
  if (status === 500) console.error(err)
  res.status(status).json({ error: status === 500 ? 'Erreur serveur' : status === 413 ? 'Image trop lourde' : err.message })
})


/* ===== 6. Démarrage ===== */

await migrate()
{
  const { rows } = await query("SELECT value FROM settings WHERE key = 'theme'")
  theme = THEMES.includes(rows[0]?.value) ? rows[0].value : 'normal'
}
// Compte admin créé au premier démarrage (ADMIN_USERNAME / ADMIN_PASSWORD), jamais modifié ensuite
if (process.env.ADMIN_PASSWORD) {
  const username = (process.env.ADMIN_USERNAME || 'admin').toLowerCase()
  const { rowCount } = await query(
    `INSERT INTO users (username, password_hash, is_admin) VALUES ($1, $2, true) ON CONFLICT (username) DO NOTHING`,
    [username, await hashPassword(process.env.ADMIN_PASSWORD)])
  if (rowCount) console.log(`Compte admin « ${username} » créé`)
}

app.listen(PORT, () => console.log(`WishList sur http://localhost:${PORT} (site ${VERSION}, thème ${theme})`))
