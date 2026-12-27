// État de la page et données gardées dans le navigateur

const lire = (cle, defaut) => { try { return JSON.parse(localStorage.getItem(cle)) ?? defaut } catch { return defaut } }
const ecrire = (cle, valeur) => { try { localStorage.setItem(cle, JSON.stringify(valeur)) } catch {} }

// Anciennes versions du stockage (site GitHub Pages), plus utilisées
for (const cle of ['resas-en-attente', 'wishlist-en-attente', 'wishlist-en-attente-v2', 'wishlist-attente-v3', 'wishlist-mes-reservations']) {
  try { localStorage.removeItem(cle) } catch {}
}

const CLE_VOIR = 'wishlist-voir-reservees'
export const etat = {
  listes: [],          // noms des listes
  liste: null,         // liste affichée
  user: null,          // { username, admin } si connecté
  theme: document.documentElement.dataset.theme || 'normal',
  voirReservees: lire(CLE_VOIR, false),   // afficher aussi les cadeaux déjà réservés
}
export const estAdmin = () => !!etat.user?.admin
export function definirVoirReservees(v) {
  etat.voirReservees = v
  ecrire(CLE_VOIR, v)
}

// ----- Mes réservations : code secret pour pouvoir annuler depuis ce navigateur -----
// { "<id du cadeau>": code }
const CLE_RESAS = 'wishlist-resas'
export const mesResas = {
  get: (id) => lire(CLE_RESAS, {})[id],
  set(id, code) {
    const m = lire(CLE_RESAS, {})
    if (code) m[id] = code
    else delete m[id]
    ecrire(CLE_RESAS, m)
  },
}
