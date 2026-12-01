// Cloudflare Worker : reçoit les actions du site et lance les workflows GitHub.
// Variables à définir dans le Worker :
//   GITHUB_TOKEN   (secret)   fine-grained PAT, repo WEB-WishList, Actions: read & write + Contents: read & write (images)
//   ADMIN_PASSWORD (secret)   mot de passe pour ajouter / supprimer des cadeaux
//   REPO           (texte)    Rudze/WEB-WishList
//   ALLOWED_ORIGIN (texte)    https://rudze.github.io
//
// Les textes avec accents sont écrits en \uXXXX (ex. \u00e9 = é) : ils restent corrects
// même si le copier-coller dans Cloudflare change l'encodage du fichier.
//
// Corps JSON attendu :
//   { action: 'reserver',  liste, index }                               (public, anonyme)
//   { action: 'annuler',   liste, index, jeton? , motDePasse? }                (annule une réservation :
//                                                                         code secret de la personne, ou admin)
//   { action: 'connexion', motDePasse }                                 (vérifie le mot de passe)
//   { action: 'ajouter',   motDePasse, liste, nom, titre2?, titre3?, lien?, image? (URL), imageData? (JPEG base64) }
//   { action: 'modifier',  motDePasse, liste, index, ancienNom, nom, titre2?, titre3?, lien?, image? (URL ou images/<liste>/…), imageData? }
//   { action: 'supprimer', motDePasse, liste, index, nom }

const LISTE = /^[A-Za-z0-9_-]{1,30}$/
const INDEX = /^\d{1,3}$/
const URL_OK = /^https?:\/\/\S{1,2000}$/
const CTRL = /[\u0000-\u001f\u007f]/
const B64_JPEG = /^\/9j\/[A-Za-z0-9+/]+=*$/
const MAX_IMAGE = 3_000_000   // ~2,2 Mo une fois décodée

const texte = (v, max) => typeof v === 'string' && v.trim() && v.length <= max && !CTRL.test(v)
const optionnel = (v, re) => v === undefined || v === '' || (typeof v === 'string' && re.test(v))
const CADRAGE = /^\d{1,3} \d{1,3} [0-3](\.\d{1,2})?$/   // "x y zoom"
const IMAGE_LOCALE = (liste) => new RegExp(`^images/${liste}/[A-Za-z0-9_-]{1,80}\\.(jpg|jpeg|png|webp|gif)$`)
const texteOpt = (v, max) => v === undefined || v === '' || texte(v, max)

const gh = (env, chemin, corps, method = 'POST') => fetch(`https://api.github.com/repos/${env.REPO}/${chemin}`, {
  method,
  headers: {
    Authorization: `Bearer ${env.GITHUB_TOKEN}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'wishlist-worker',
  },
  body: JSON.stringify(corps),
})

// Empreinte SHA-256 (hex) du code secret : seule l'empreinte est stockée dans le repo
async function empreinte(txt) {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(txt))
  return [...new Uint8Array(h)].map((o) => o.toString(16).padStart(2, '0')).join('')
}
const JETON = /^[A-Za-z0-9-]{20,80}$/

async function egal(a, b) {
  // comparaison à temps constant via hash
  const enc = new TextEncoder()
  const [ha, hb] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(String(a))),
    crypto.subtle.digest('SHA-256', enc.encode(String(b))),
  ])
  const x = new Uint8Array(ha), y = new Uint8Array(hb)
  let d = 0
  for (let i = 0; i < x.length; i++) d |= x[i] ^ y[i]
  return d === 0
}

export default {
  async fetch(req, env) {
    const cors = {
      'Access-Control-Allow-Origin': env.ALLOWED_ORIGIN,
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    }
    const rep = (msg, status = 200) => new Response(msg, { status, headers: cors })

    if (req.method === 'OPTIONS') return new Response(null, { headers: cors })
    if (req.method !== 'POST') return rep('Method not allowed', 405)

    const origin = req.headers.get('Origin')
    if (origin && origin !== env.ALLOWED_ORIGIN) return rep('Origine refus\u00e9e', 403)

    const b = await req.json().catch(() => ({}))
    const action = b.action ?? 'reserver'

    let workflow, inputs

    if (action === 'reserver' || action === 'annuler') {
      if (!LISTE.test(b.liste ?? '') || !INDEX.test(String(b.index ?? ''))) return rep('Requ\u00eate invalide', 400)
      if (b.jeton !== undefined && !JETON.test(String(b.jeton))) return rep('Code de r\u00e9servation invalide', 400)
      workflow = 'reserve.yml'
      inputs = { liste: b.liste, index: String(b.index), action }
      if (b.jeton) inputs.jeton = await empreinte(b.jeton)
      if (action === 'annuler') {
        const admin = !!env.ADMIN_PASSWORD && !!b.motDePasse && (await egal(b.motDePasse, env.ADMIN_PASSWORD))
        if (!admin && !b.jeton) return rep('Mot de passe incorrect', 401)
        if (admin) inputs.force = 'oui'
      }
    } else {
      if (!env.ADMIN_PASSWORD || !(await egal(b.motDePasse ?? '', env.ADMIN_PASSWORD))) {
        return rep('Mot de passe incorrect', 401)
      }
      if (action === 'connexion') return rep('OK')

      if (!LISTE.test(b.liste ?? '') || !texte(b.nom, 100)) return rep('Requ\u00eate invalide', 400)

      if (action === 'ajouter' || action === 'modifier') {
        const imageOk = (v) => optionnel(v, URL_OK) || (action === 'modifier' && IMAGE_LOCALE(b.liste).test(v))
        if (!optionnel(b.lien, URL_OK)) return rep('Lien invalide (il doit commencer par http:// ou https://)', 400)
        if (!imageOk(b.image)) return rep("URL d'image invalide", 400)
        if (!optionnel(b.cadrage, CADRAGE)) return rep('Cadrage invalide', 400)
        if (!texteOpt(b.titre2, 150) || !texteOpt(b.titre3, 150)) return rep('Titre 2 ou 3 trop long (150 caract\u00e8res max)', 400)
        if (action === 'modifier' && (!INDEX.test(String(b.index ?? '')) || !texte(b.ancienNom, 100))) {
          return rep('Requ\u00eate invalide', 400)
        }

        let image = b.image || ''
        if (b.imageData) {
          // Image déposée depuis la page : on la commit dans images/<liste>/
          if (typeof b.imageData !== 'string' || b.imageData.length > MAX_IMAGE || !B64_JPEG.test(b.imageData)) {
            return rep('Image invalide ou trop lourde', 400)
          }
          image = `images/${b.liste}/${Date.now()}-${crypto.randomUUID().slice(0, 8)}.jpg`
          const up = await gh(env, `contents/${image}`, {
            message: `chore: image cadeau ${b.liste}`,
            content: b.imageData,
            branch: 'main',
          }, 'PUT')
          if (!up.ok) {
            const detail = await up.text()
            console.log('GitHub upload error', up.status, detail)
            return rep(up.status === 403 || up.status === 404
              ? "GitHub refuse l'envoi de l'image : le token du Worker doit avoir le droit Contents en lecture/\u00e9criture"
              : `Erreur GitHub pendant l'envoi de l'image (${up.status})`, 502)
          }
        }

        workflow = 'cadeau.yml'
        inputs = {
          action, liste: b.liste, nom: b.nom.trim(),
          titre2: (b.titre2 || '').trim(), titre3: (b.titre3 || '').trim(),
          lien: b.lien || '', image, cadrage: b.cadrage || '',
        }
        if (action === 'modifier') Object.assign(inputs, { index: String(b.index), ancien_nom: b.ancienNom })
      } else if (action === 'supprimer') {
        if (!INDEX.test(String(b.index ?? ''))) return rep('Requ\u00eate invalide', 400)
        workflow = 'cadeau.yml'
        inputs = { action: 'supprimer', liste: b.liste, index: String(b.index), nom: b.nom }
      } else {
        return rep('Action inconnue', 400)
      }
    }

    const r = await gh(env, `actions/workflows/${workflow}/dispatches`, { ref: 'main', inputs })

    if (!r.ok) {
      const detail = await r.text()
      console.log('GitHub error', r.status, detail)
      return rep(`Erreur GitHub (${r.status}) : ${detail.slice(0, 200)}`, 502)
    }
    return rep('OK')
  },
}
