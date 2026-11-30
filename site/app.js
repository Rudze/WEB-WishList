// ===== Config =====
const WORKER_URL = 'https://wishlist.rudy-david.workers.dev'  // URL de ton Worker Cloudflare
// ==================

const ATTENTE_KEY = 'wishlist-en-attente'   // actions envoyées mais pas encore visibles (le temps que la CI tourne)
const MDP_KEY = 'wishlist-admin'

const $ = (s) => document.querySelector(s)
const joli = (n) => n.charAt(0).toUpperCase() + n.slice(1)

let listes = []
let listeCourante = null
let cadeauEnCours = null
let motDePasse = sessionStorage.getItem(MDP_KEY)

// ----- Stockage local des actions en attente -----
// { resas: { "liste/i": true }, ajouts: { liste: [{nom,lien,image}] }, suppressions: { "liste/i": nom } }
function lireAttente() {
  let a
  try { a = JSON.parse(localStorage.getItem(ATTENTE_KEY)) } catch {}
  return { resas: {}, ajouts: {}, suppressions: {}, ...a }
}
function ecrireAttente(a) {
  try { localStorage.setItem(ATTENTE_KEY, JSON.stringify(a)) } catch {}
}

async function charger(url) {
  const r = await fetch(url, { cache: 'no-store' })
  if (!r.ok) throw new Error(`${url} : ${r.status}`)
  return r.json()
}

async function envoyer(corps) {
  const r = await fetch(WORKER_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(corps),
  })
  return r.status
}

let toastTimer
function toast(msg, erreur = false) {
  const t = $('#toast')
  t.textContent = msg
  t.classList.toggle('erreur-toast', erreur)
  t.hidden = false
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => { t.hidden = true }, 5000)
}

// ----- Affichage -----
async function init() {
  neige()
  try {
    listes = await charger('listes/index.json')
  } catch {
    $('#info').textContent = 'Impossible de charger les listes 😢'
    return
  }

  $('#nav').innerHTML = listes
    .map((n) => `<a href="#${encodeURIComponent(n)}" data-nom="${n}">${joli(n)}</a>`)
    .join('')

  window.addEventListener('hashchange', afficherDepuisHash)
  afficherDepuisHash()
}

function afficherDepuisHash() {
  const nom = decodeURIComponent(location.hash.slice(1))
  afficherListe(listes.includes(nom) ? nom : listes[0])
}

async function afficherListe(nom) {
  if (!nom) {
    $('#info').textContent = 'Aucune liste pour le moment.'
    return
  }
  listeCourante = nom
  document.querySelectorAll('#nav a').forEach((a) =>
    a.classList.toggle('actif', a.dataset.nom === nom))

  $('#titre').textContent = `La liste de ${joli(nom)}`
  $('#info').textContent = 'Chargement…'
  $('#cadeaux').innerHTML = ''
  $('#barre-admin').hidden = !motDePasse

  let cadeaux
  try {
    cadeaux = await charger(`listes/${encodeURIComponent(nom)}.json`)
  } catch {
    $('#info').textContent = 'Impossible de charger cette liste 😢'
    return
  }

  // Nettoie les actions en attente déjà prises en compte par la CI
  const a = lireAttente()
  for (const cle of Object.keys(a.resas)) {
    const [l, i] = cle.split('/')
    if (l === nom && cadeaux[i]?.reserve) delete a.resas[cle]
  }
  for (const [cle, n] of Object.entries(a.suppressions)) {
    const [l, i] = cle.split('/')
    if (l === nom && cadeaux[i]?.nom !== n) delete a.suppressions[cle]
  }
  if (a.ajouts[nom]) {
    a.ajouts[nom] = a.ajouts[nom].filter((x) => !cadeaux.some((c) => c.nom === x.nom))
    if (!a.ajouts[nom].length) delete a.ajouts[nom]
  }
  ecrireAttente(a)

  const ajouts = a.ajouts[nom] || []
  const visibles = cadeaux.length + ajouts.length

  $('#info').textContent = visibles
    ? 'Clique sur « Je réserve » pour éviter les doublons 🎅'
    : 'Cette liste est vide pour le moment.'

  const grille = $('#cadeaux')
  cadeaux.forEach((c, i) => {
    if (a.suppressions[`${nom}/${i}`] === c.nom) return
    grille.appendChild(carte(c, i, a.resas[`${nom}/${i}`]))
  })
  ajouts.forEach((c) => grille.appendChild(carte(c, null, false, true)))
}

function carte(c, index, resaEnAttente, ajoutEnAttente = false) {
  const div = document.createElement('div')
  div.className = 'carte' + (c.reserve || resaEnAttente ? ' reservee' : '')

  const img = document.createElement('img')
  img.src = c.image || ''
  img.alt = c.nom
  img.loading = 'lazy'
  img.onerror = () => { img.src = 'data:image/svg+xml,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 3"><text x="2" y="2" font-size="1.3" text-anchor="middle">🎁</text></svg>') }

  const corps = document.createElement('div')
  corps.className = 'corps'

  const h3 = document.createElement('h3')
  h3.textContent = c.nom
  corps.appendChild(h3)

  if (c.lien) {
    const a = document.createElement('a')
    a.className = 'lien'
    a.href = c.lien
    a.target = '_blank'
    a.rel = 'noopener'
    a.textContent = 'Voir le cadeau →'
    corps.appendChild(a)
  }

  const bas = document.createElement('div')
  bas.className = 'bas'

  const badge = (txt, attente) => {
    const b = document.createElement('span')
    b.className = 'badge' + (attente ? ' attente' : '')
    b.textContent = txt
    bas.appendChild(b)
  }

  if (ajoutEnAttente) {
    badge('⏳ Ajout en cours…', true)
  } else if (c.reserve) {
    badge('✔ Déjà réservé')
  } else if (resaEnAttente) {
    badge('⏳ Réservation en cours…', true)
  } else {
    const btn = document.createElement('button')
    btn.className = 'principal'
    btn.textContent = 'Je réserve 🎁'
    btn.onclick = () => ouvrirResa(c, index)
    bas.appendChild(btn)
  }

  if (motDePasse && !ajoutEnAttente) {
    const del = document.createElement('button')
    del.className = 'supprimer'
    del.title = 'Supprimer ce cadeau'
    del.textContent = '🗑'
    del.onclick = () => supprimer(c, index)
    div.appendChild(del)
  }

  corps.appendChild(bas)
  div.append(img, corps)
  return div
}

// ----- Fermeture des modales -----
document.querySelectorAll('[data-fermer]').forEach((b) => {
  b.onclick = () => b.closest('dialog').close()
})

// ----- Réservation (anonyme) -----
function ouvrirResa(c, index) {
  cadeauEnCours = { ...c, index }
  $('#modal-cadeau').textContent = c.nom
  $('#modal').showModal()
}

$('#form-resa').onsubmit = async (e) => {
  e.preventDefault()
  if (!cadeauEnCours) return

  let status
  try {
    status = await envoyer({ action: 'reserver', liste: listeCourante, index: cadeauEnCours.index })
  } catch {}
  if (status !== 200) {
    toast("La réservation n'a pas pu être envoyée, réessaie dans un instant.", true)
    return
  }

  const a = lireAttente()
  a.resas[`${listeCourante}/${cadeauEnCours.index}`] = true
  ecrireAttente(a)

  $('#modal').close()
  toast('✅ Merci ! Ta réservation est bien enregistrée 🎁')
  afficherListe(listeCourante)
}

// ----- Connexion admin -----
$('#lien-admin').onclick = (e) => {
  e.preventDefault()
  if (motDePasse) {
    deconnecter()
    toast('Mode gestion désactivé')
    return
  }
  $('#mdp').value = ''
  $('#erreur-connexion').hidden = true
  $('#modal-connexion').showModal()
}

$('#form-connexion').onsubmit = async (e) => {
  e.preventDefault()
  const mdp = $('#mdp').value
  let status
  try { status = await envoyer({ action: 'connexion', motDePasse: mdp }) } catch {}
  if (status === 401) { $('#erreur-connexion').hidden = false; return }
  if (status !== 200) { toast('Connexion impossible, réessaie plus tard.', true); return }

  motDePasse = mdp
  sessionStorage.setItem(MDP_KEY, mdp)
  $('#modal-connexion').close()
  majLienAdmin()
  toast('🔓 Mode gestion activé')
  afficherListe(listeCourante)
}

function majLienAdmin() {
  $('#lien-admin').textContent = motDePasse ? '🔒 Quitter la gestion' : '🔑 Gérer'
}

function deconnecter() {
  motDePasse = null
  sessionStorage.removeItem(MDP_KEY)
  majLienAdmin()
  afficherListe(listeCourante)
}

// ----- Ajout -----
$('#btn-ajouter').onclick = () => {
  $('#ajout-liste').textContent = joli(listeCourante)
  $('#form-ajout').reset()
  $('#modal-ajout').showModal()
}

$('#form-ajout').onsubmit = async (e) => {
  e.preventDefault()
  const cadeau = {
    nom: $('#ajout-nom').value.trim(),
    lien: $('#ajout-lien').value.trim(),
    image: $('#ajout-image').value.trim(),
  }
  if (!cadeau.nom) return

  let status
  try { status = await envoyer({ action: 'ajouter', motDePasse, liste: listeCourante, ...cadeau }) } catch {}
  if (status === 401) { toast('Session expirée, reconnecte-toi.', true); $('#modal-ajout').close(); deconnecter(); return }
  if (status !== 200) { toast("L'ajout n'a pas pu être envoyé.", true); return }

  const a = lireAttente()
  ;(a.ajouts[listeCourante] ||= []).push(cadeau)
  ecrireAttente(a)

  $('#modal-ajout').close()
  toast('✅ Cadeau ajouté, il sera visible pour tous dans 1 à 2 minutes')
  afficherListe(listeCourante)
}

// ----- Suppression -----
async function supprimer(c, index) {
  if (!confirm(`Supprimer « ${c.nom} » de la liste ?`)) return

  let status
  try { status = await envoyer({ action: 'supprimer', motDePasse, liste: listeCourante, index, nom: c.nom }) } catch {}
  if (status === 401) { toast('Session expirée, reconnecte-toi.', true); deconnecter(); return }
  if (status !== 200) { toast("La suppression n'a pas pu être envoyée.", true); return }

  const a = lireAttente()
  a.suppressions[`${listeCourante}/${index}`] = c.nom
  ecrireAttente(a)

  toast('🗑 Cadeau supprimé, ce sera visible pour tous dans 1 à 2 minutes')
  afficherListe(listeCourante)
}

function neige() {
  const zone = $('#neige')
  for (let i = 0; i < 40; i++) {
    const f = document.createElement('span')
    f.className = 'flocon'
    f.textContent = Math.random() > .5 ? '❄' : '•'
    f.style.left = Math.random() * 100 + 'vw'
    f.style.fontSize = (Math.random() * 14 + 8) + 'px'
    f.style.opacity = Math.random() * .6 + .3
    f.style.animationDuration = (Math.random() * 10 + 8) + 's'
    f.style.animationDelay = (-Math.random() * 18) + 's'
    f.style.setProperty('--derive', (Math.random() * 80 - 40) + 'px')
    zone.appendChild(f)
  }
}

majLienAdmin()
init()
