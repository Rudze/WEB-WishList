// Cloudflare Worker : reçoit la réservation du site et lance le workflow GitHub.
// Variables à définir dans le Worker :
//   GITHUB_TOKEN   (secret)   fine-grained PAT, repo WEB-WishList, Actions: read & write
//   REPO           (texte)    Rudze/WEB-WishList
//   ALLOWED_ORIGIN (texte)    https://rudze.github.io

export default {
  async fetch(req, env) {
    const cors = {
      'Access-Control-Allow-Origin': env.ALLOWED_ORIGIN,
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    }

    if (req.method === 'OPTIONS') return new Response(null, { headers: cors })
    if (req.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: cors })

    const origin = req.headers.get('Origin')
    if (origin && origin !== env.ALLOWED_ORIGIN) {
      return new Response('Origine refusée', { status: 403, headers: cors })
    }

    const { liste, index, nom } = await req.json().catch(() => ({}))
    if (!/^[A-Za-z0-9_-]{1,30}$/.test(liste ?? '') ||
        !/^\d{1,3}$/.test(String(index ?? '')) ||
        typeof nom !== 'string' || !nom.trim() || nom.length > 30) {
      return new Response('Requête invalide', { status: 400, headers: cors })
    }

    const r = await fetch(
      `https://api.github.com/repos/${env.REPO}/actions/workflows/reserve.yml/dispatches`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${env.GITHUB_TOKEN}`,
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          'User-Agent': 'wishlist-worker',
        },
        body: JSON.stringify({
          ref: 'main',
          inputs: { liste, index: String(index), nom: nom.trim() },
        }),
      },
    )

    if (!r.ok) {
      console.log('GitHub error', r.status, await r.text())
      return new Response('Erreur GitHub', { status: 502, headers: cors })
    }
    return new Response('OK', { headers: cors })
  },
}
