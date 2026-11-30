// ===== Config =====
const PROJECT_ID = '<ID_DU_PROJET>'        // Settings > General
const TRIGGER_TOKEN = '<TRIGGER_TOKEN>'    // Settings > CI/CD > Pipeline trigger tokens
const AFFICHER_QUI_A_RESERVE = true        // false = on affiche juste "Réservé"
// ==================

const TRIGGER_URL = `https://gitlab.com/api/v4/projects/${PROJECT_ID}/trigger/pipeline`
const ATTENTE_KEY = 'resas-en-attente'

const $ = (s) => document.querySelector(s)
const joli = (n) => n.charAt(0).toUpperCase() + n.slice(1)

let listes = []
let listeCourante = null
let cadeauEnCours = null

// Réservations envoyées mais pas encore visibles (le temps que la CI tourne)
function lireAttente() {
  try { return JSON.parse(localStorage.getItem(ATTENTE_KEY)) || {} } catch { return {} }
}
function ecrireAttente(obj) {
  try { localStorage.setItem(ATTENTE_KEY, JSON.stringify(obj)) } catch {}
}

async function charger(url) {
  const r = await fetch(url, { cache: 'no-store' })
  if (!r.ok) throw new Error(`${url} : ${r.status}`)
  return r.json()
}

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

  let cadeaux
  try {
    cadeaux = await charger(`listes/${encodeURIComponent(nom)}.json`)
  } catch {
    $('#info').textContent = 'Impossible de charger cette liste 😢'
    return
  }

  // Nettoie les réservations en attente déjà prises en compte par la CI
  const attente = lireAttente()
  for (const cle of Object.keys(attente)) {
    const [l, i] = cle.split('/')
    if (l === nom && cadeaux[i]?.reserve) delete attente[cle]
  }
  ecrireAttente(attente)

  $('#info').textContent = cadeaux.length
    ? 'Clique sur « Je réserve » pour éviter les doublons 🎅'
    : 'Cette liste est vide pour le moment.'

  const grille = $('#cadeaux')
  cadeaux.forEach((c, i) => grille.appendChild(carte(c, i, attente[`${nom}/${i}`])))
}

function carte(c, index, enAttente) {
  const div = document.createElement('div')
  div.className = 'carte' + (c.reserve || enAttente ? ' reservee' : '')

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

  if (c.reserve) {
    const b = document.createElement('span')
    b.className = 'badge'
    b.textContent = AFFICHER_QUI_A_RESERVE && c.reserve_par
      ? `✔ Réservé par ${c.reserve_par}` : '✔ Réservé'
    bas.appendChild(b)
  } else if (enAttente) {
    const b = document.createElement('span')
    b.className = 'badge attente'
    b.textContent = '⏳ Réservation en cours…'
    bas.appendChild(b)
  } else {
    const btn = document.createElement('button')
    btn.className = 'principal'
    btn.textContent = 'Je réserve 🎁'
    btn.onclick = () => ouvrirModal(c, index)
    bas.appendChild(btn)
  }

  corps.appendChild(bas)
  div.append(img, corps)
  return div
}

function ouvrirModal(c, index) {
  cadeauEnCours = { ...c, index }
  $('#modal-cadeau').textContent = c.nom
  $('#prenom').value = ''
  $('#modal').showModal()
}

$('#annuler').onclick = () => $('#modal').close()

$('#form-resa').onsubmit = async (e) => {
  e.preventDefault()
  const prenom = $('#prenom').value.trim().slice(0, 30)
  if (!prenom || !cadeauEnCours) return

  const fd = new FormData()
  fd.append('token', TRIGGER_TOKEN)
  fd.append('ref', 'main')
  fd.append('variables[GIFT_LISTE]', listeCourante)
  fd.append('variables[GIFT_INDEX]', String(cadeauEnCours.index))
  fd.append('variables[GIFT_NOM]', prenom)

  try {
    // no-cors : la requête part quand même, on ne peut juste pas lire la réponse
    await fetch(TRIGGER_URL, { method: 'POST', mode: 'no-cors', body: fd })
  } catch {
    alert("La réservation n'a pas pu être envoyée, réessaie dans un instant.")
    return
  }

  const attente = lireAttente()
  attente[`${listeCourante}/${cadeauEnCours.index}`] = prenom
  ecrireAttente(attente)

  $('#modal').close()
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

init()
