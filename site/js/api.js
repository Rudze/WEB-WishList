// Échanges avec le serveur (API /api/…, cookie de session envoyé automatiquement)

/**
 * Appelle l'API. Renvoie { ok, status, data, erreur } : erreur contient le message du serveur
 * (ou « pas de connexion au serveur »).
 */
export async function api(methode, url, corps) {
  try {
    const r = await fetch(url, {
      method: methode,
      headers: corps ? { 'Content-Type': 'application/json' } : {},
      body: corps ? JSON.stringify(corps) : undefined,
      cache: 'no-store',
    })
    const data = await r.json().catch(() => null)
    return { ok: r.ok, status: r.status, data, erreur: r.ok ? '' : (data?.error || `erreur ${r.status}`) }
  } catch {
    return { ok: false, status: 0, data: null, erreur: 'pas de connexion au serveur' }
  }
}

/** Texte d'erreur à afficher : « Ajout impossible : <message du serveur> ». */
export const messageErreur = (debut, reponse) => (reponse.erreur ? `${debut} ${reponse.erreur}` : debut)
