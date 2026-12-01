// ===== Config =====
const WORKER_URL = 'https://wishlist.rudy-david.workers.dev'  // URL de ton Worker Cloudflare
// ==================

const ATTENTE_KEY = 'wishlist-en-attente-v2'   // v2 : chaque action en attente est datée
const ATTENTE_MAX = 5 * 60 * 1000              // au-delà de 5 min, on fait confiance au site publié   // actions envoyées mais pas encore visibles (le temps que la CI tourne)
const MDP_KEY = 'wishlist-admin'
// Mes réservations : { "liste/nom du cadeau": code secret } (reste dans ce navigateur uniquement)
const MES_RESAS_KEY = 'wishlist-mes-reservations'
const mesResas = {
  lire() { try { return JSON.parse(localStorage.getItem(MES_RESAS_KEY)) || {} } catch { return {} } },
  get(liste, nom) { return this.lire()[`${liste}/${nom}`] },
  set(liste, nom, jeton) {
    const m = this.lire()
    if (jeton) m[`${liste}/${nom}`] = jeton
    else delete m[`${liste}/${nom}`]
    try { localStorage.setItem(MES_RESAS_KEY, JSON.stringify(m)) } catch {}
  },
}

const $ = (s) => document.querySelector(s)
const joli = (n) => n.charAt(0).toUpperCase() + n.slice(1)

let listes = []
let listeCourante = null
let cadeauEnCours = null
let motDePasse = sessionStorage.getItem(MDP_KEY)

// ----- Stockage local des actions en attente -----
// { resas: { "liste/i": t }, ajouts: { liste: [{nom,…, t}] }, suppressions: { "liste/i": { nom, t } },
//   modifs: { "liste/i": { ancienNom, ancienImage, nom, titre2, titre3, lien, image, cadrage, t } } }
// t = date de l'envoi : une action en attente depuis plus de 5 min est oubliée
function lireAttente() {
  let a
  try { a = JSON.parse(localStorage.getItem(ATTENTE_KEY)) } catch {}
  return { resas: {}, ajouts: {}, suppressions: {}, modifs: {}, annulations: {}, ...a }
}
function ecrireAttente(a) {
  try { localStorage.setItem(ATTENTE_KEY, JSON.stringify(a)); return true } catch { return false }
}

async function charger(url) {
  const sep = url.includes('?') ? '&' : '?'
  const r = await fetch(`${url}${sep}v=${Date.now()}`, { cache: 'no-store' })
  if (!r.ok) throw new Error(`${url} : ${r.status}`)
  return r.json()
}

let derniereErreur = ''   // message renvoyé par le Worker, affiché dans les erreurs

async function envoyer(corps) {
  derniereErreur = ''
  let r
  try {
    r = await fetch(WORKER_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(corps),
    })
  } catch {
    derniereErreur = 'pas de connexion au serveur'
    return 0
  }
  if (!r.ok) derniereErreur = (await r.text().catch(() => '')).slice(0, 250)
  return r.status
}

// Molette sur un bouton pendant l'envoi (évite le doute « est-ce que ça a marché ? »)
function enCours(bouton, actif, texte = 'Enregistrement…') {
  if (!bouton) return
  if (actif) {
    bouton.dataset.texte = bouton.textContent
    bouton.disabled = true
    bouton.setAttribute('aria-busy', 'true')
    bouton.innerHTML = '<span class="molette" aria-hidden="true"></span>'
    if (texte) bouton.append(' ' + texte)
  } else {
    bouton.disabled = false
    bouton.removeAttribute('aria-busy')
    bouton.textContent = bouton.dataset.texte ?? bouton.textContent
  }
}

const avecDetail = (msg) => derniereErreur ? `${msg} ${derniereErreur}` : msg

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

  const nav = $('#nav')
  for (const n of listes) {
    const a = document.createElement('a')
    a.className = 'personne'
    a.href = '#' + encodeURIComponent(n)
    a.dataset.nom = n
    a.innerHTML = '<span class="icon-box"></span><span class="personne-info"><span class="personne-titre">Liste de</span><span class="personne-nom"></span></span>'
    const box = a.querySelector('.icon-box')
    box.textContent = n.charAt(0).toUpperCase()
    // Avatar de la personne (site/assets/avatars/<nom>.png), sinon on garde l'initiale
    const av = new Image()
    av.alt = ''
    av.onload = () => { box.textContent = ''; box.classList.add('avec-avatar'); box.appendChild(av) }
    av.src = `assets/avatars/${encodeURIComponent(n)}.png`
    a.querySelector('.personne-nom').textContent = joli(n)
    nav.appendChild(a)
  }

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

  const titre = $('#titre')
  titre.textContent = `La liste de ${joli(nom)}`
  const img = new Image()
  img.className = 'avatar-titre'
  img.alt = ''
  img.onload = () => { if (listeCourante === nom) titre.prepend(img) }
  img.src = `assets/avatars/${encodeURIComponent(nom)}.png`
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

  // Nettoie les actions en attente : déjà publiées, devenues sans objet, ou trop vieilles
  const a = lireAttente()
  const perime = (t) => !(Date.now() - t < ATTENTE_MAX)
  for (const [cle, t] of Object.entries(a.resas)) {
    const [l, i] = cle.split('/')
    if (perime(t) || (l === nom && cadeaux[i]?.reserve)) delete a.resas[cle]
  }
  for (const [cle, t] of Object.entries(a.annulations)) {
    const [l, i] = cle.split('/')
    if (perime(t) || (l === nom && !cadeaux[i]?.reserve)) delete a.annulations[cle]
  }
  for (const [cle, sup] of Object.entries(a.suppressions)) {
    const [l, i] = cle.split('/')
    if (perime(sup.t) || (l === nom && cadeaux[i]?.nom !== sup.nom)) delete a.suppressions[cle]
  }
  for (const [cle, m] of Object.entries(a.modifs)) {
    const [l, i] = cle.split('/')
    if (perime(m.t)) { delete a.modifs[cle]; continue }
    if (l !== nom) continue
    const c = cadeaux[i]
    const pareil = (k) => (c?.[k] || '') === (m[k] || '')
    const imageFaite = (m.image || '').startsWith('data:') ? (c?.image || '') !== m.ancienImage : pareil('image')
    // publiée dès que le texte correspond (le cadrage peut ne pas être enregistré par un ancien Worker)
    const appliquee = c && ['nom', 'titre2', 'titre3', 'lien'].every(pareil) && imageFaite
    if (appliquee || c?.nom !== m.ancienNom) delete a.modifs[cle]
  }
  for (const l of Object.keys(a.ajouts)) {
    a.ajouts[l] = a.ajouts[l].filter((x) => !perime(x.t) && !(l === nom && cadeaux.some((c) => c.nom === x.nom)))
    if (!a.ajouts[l].length) delete a.ajouts[l]
  }
  ecrireAttente(a)

  const ajouts = a.ajouts[nom] || []
  const visibles = cadeaux.length + ajouts.length

  $('#info').textContent = visibles
    ? 'Clique sur « Je réserve » pour éviter les doublons 🎅'
    : 'Cette liste est vide pour le moment.'

  const grille = $('#cadeaux')
  cadeaux.forEach((c, i) => {
    if (a.suppressions[`${nom}/${i}`]?.nom === c.nom) return
    const m = a.modifs[`${nom}/${i}`]
    grille.appendChild(m
      ? carte({ ...c, ...m, image: m.image || c.image }, i, a.resas[`${nom}/${i}`], false, true)
      : carte(c, i, a.resas[`${nom}/${i}`]))
  })
  ajouts.forEach((c) => grille.appendChild(carte(c, null, false, true)))

  // Tant qu'une action est en attente ici, on revérifie toutes les 20 s (sans gêner une popup ouverte)
  const enAttenteIci = ajouts.length || [a.resas, a.suppressions, a.modifs, a.annulations].some((o) => Object.keys(o).some((k) => k.startsWith(nom + '/')))
  clearTimeout(afficherListe.relance)
  if (enAttenteIci) {
    const relancer = () => {
      if (listeCourante !== nom) return
      if (document.querySelector('dialog[open]')) { afficherListe.relance = setTimeout(relancer, 5000); return }
      afficherListe(nom)
    }
    afficherListe.relance = setTimeout(relancer, 20000)
  }
}

function carte(c, index, resaEnAttente, ajoutEnAttente = false, modifEnAttente = false) {
  const div = document.createElement('div')
  div.className = 'carte' + (c.reserve || resaEnAttente ? ' reservee' : '')

  const img = document.createElement('img')
  img.src = c.image || ''
  img.alt = c.nom
  img.loading = 'lazy'
  img.onerror = () => { img.src = 'data:image/svg+xml,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 3"><text x="2" y="2" font-size="1.3" text-anchor="middle">🎁</text></svg>') }

  const cadre = document.createElement('div')
  cadre.className = 'cadre'
  cadre.appendChild(img)
  if (c.cadrage) appliquerCadrage(img, c.cadrage)

  const corps = document.createElement('div')
  corps.className = 'corps'

  const h3 = document.createElement('h3')
  h3.textContent = c.nom
  corps.appendChild(h3)

  for (const [champ, classe] of [['titre2', 'titre2'], ['titre3', 'titre3']]) {
    if (!c[champ]) continue
    const p = document.createElement('p')
    p.className = classe
    p.textContent = c[champ]
    corps.appendChild(p)
  }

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
  } else if (modifEnAttente) {
    badge('⏳ Modification en cours…', true)
  } else if (c.reserve && index !== null && lireAttente().annulations[`${listeCourante}/${index}`]) {
    badge('⏳ Annulation en cours…', true)
  } else if (c.reserve) {
    badge('✔ Déjà réservé')
    // La personne qui a réservé (code secret dans ce navigateur) ou l'admin peut annuler
    if (mesResas.get(listeCourante, c.nom) || motDePasse) {
      const annuler = document.createElement('button')
      annuler.type = 'button'
      annuler.className = 'annuler-resa'
      annuler.textContent = mesResas.get(listeCourante, c.nom) ? '↩ Annuler ma réservation' : '↩ Retirer la réservation'
      annuler.onclick = () => annulerResa(c, index, annuler)
      bas.appendChild(annuler)
    }
  } else if (resaEnAttente) {
    badge('⏳ Réservation en cours…', true)
  } else {
    const btn = document.createElement('button')
    btn.className = 'principal'
    btn.textContent = 'Je réserve 🎁'
    btn.onclick = () => ouvrirResa(c, index)
    bas.appendChild(btn)
  }

  if (motDePasse && !ajoutEnAttente && !modifEnAttente) {
    const outils = document.createElement('div')
    outils.className = 'outils'

    const edit = document.createElement('button')
    edit.title = 'Modifier ce cadeau'
    edit.textContent = '✏️'
    edit.onclick = () => ouvrirFormulaire(c, index)

    const del = document.createElement('button')
    del.title = 'Supprimer ce cadeau'
    del.textContent = '🗑'
    del.onclick = () => supprimer(c, index, del)

    outils.append(edit, del)
    div.appendChild(outils)
  }

  corps.appendChild(bas)
  div.append(cadre, corps)

  // Clic sur la carte (hors boutons et liens) : on l'ouvre en grand
  const reserver = bas.querySelector('button.principal') ? () => ouvrirResa(c, index) : null
  const btnAnnuler = bas.querySelector('.annuler-resa')
  const annuler = btnAnnuler ? { texte: btnAnnuler.textContent, faire: (b) => annulerResa(c, index, b) } : null
  const ouvrir = () => ouvrirDetail(c, img.src, bas.querySelector('.badge'), reserver, annuler)
  div.tabIndex = 0
  div.setAttribute('role', 'button')
  div.setAttribute('aria-label', `Voir « ${c.nom} » en grand`)
  div.onclick = (e) => { if (!e.target.closest('button, a')) ouvrir() }
  div.onkeydown = (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target === div) { e.preventDefault(); ouvrir() } }
  return div
}

// ----- Cadrage d'une image : "x y zoom" (x, y en % ; zoom de 0.3 à 3) -----
// zoom >= 1 : l'image remplit le cadre (on choisit la partie visible)
// zoom <  1 : l'image entière est réduite sur fond blanc (on la déplace dans le cadre)
const ZOOM_MIN = 0.3
function lireCadrage(txt) {
  const [x, y, z] = String(txt || '').split(' ').map(Number)
  const ok = (v, min, max, def) => (Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : def)
  return { x: ok(x, 0, 100, 50), y: ok(y, 0, 100, 50), z: ok(z, ZOOM_MIN, 3, 1) }
}
function ecrireCadrage({ x, y, z }) {
  if (Math.round(x) === 50 && Math.round(y) === 50 && Math.abs(z - 1) < 0.01) return ''   // cadrage par défaut : on n'enregistre rien
  return `${Math.round(x)} ${Math.round(y)} ${z.toFixed(2)}`
}
function appliquerCadrage(img, cadrage) {
  const { x, y, z } = typeof cadrage === 'string' ? lireCadrage(cadrage) : cadrage
  if (z >= 1) {
    img.style.objectFit = 'cover'
    img.style.objectPosition = `${x}% ${y}%`
    img.style.transformOrigin = `${x}% ${y}%`
    img.style.transform = z > 1 ? `scale(${z})` : ''
  } else {
    img.style.objectFit = 'contain'
    img.style.objectPosition = '50% 50%'
    img.style.transformOrigin = '50% 50%'
    img.style.transform = `translate(${x - 50}%, ${y - 50}%) scale(${z})`
  }
}

// ----- Vue détaillée d'un cadeau -----
function ouvrirDetail(c, imageSrc, badge, reserver, annuler) {
  $('#detail-img').src = imageSrc
  $('#detail-img').alt = c.nom
  $('#detail-titre').textContent = c.nom
  for (const k of ['titre2', 'titre3']) {
    const el = $(`#detail-${k}`)
    el.textContent = c[k] || ''
    el.hidden = !c[k]
  }
  const lien = $('#detail-lien')
  lien.hidden = !c.lien
  if (c.lien) lien.href = c.lien

  const bas = $('#detail-bas')
  bas.innerHTML = ''
  if (reserver) {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'principal'
    btn.textContent = 'Je réserve 🎁'
    btn.onclick = () => { $('#modal-detail').close(); reserver() }
    bas.appendChild(btn)
  } else if (badge) {
    bas.appendChild(badge.cloneNode(true))
  }
  if (annuler) {
    const b = document.createElement('button')
    b.type = 'button'
    b.className = 'annuler-resa'
    b.textContent = annuler.texte
    b.onclick = async () => { if (await annuler.faire(b)) $('#modal-detail').close() }
    bas.appendChild(b)
  }
  $('#modal-detail').showModal()
}

$('#fermer-detail').onclick = () => $('#modal-detail').close()
// clic sur le fond assombri : ferme la vue détaillée
$('#modal-detail').addEventListener('click', (e) => {
  if (e.target === e.currentTarget) e.currentTarget.close()
})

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

  const bouton = e.submitter || $('#form-resa [type=submit]')
  enCours(bouton, true, 'Réservation…')
  const jeton = crypto.randomUUID()   // code secret : permet d'annuler plus tard depuis ce navigateur
  let status
  try {
    status = await envoyer({ action: 'reserver', liste: listeCourante, index: cadeauEnCours.index, jeton })
  } catch {}
  enCours(bouton, false)
  if (status !== 200) {
    toast("La réservation n'a pas pu être envoyée, réessaie dans un instant.", true)
    return
  }

  const a = lireAttente()
  a.resas[`${listeCourante}/${cadeauEnCours.index}`] = Date.now()
  ecrireAttente(a)
  mesResas.set(listeCourante, cadeauEnCours.nom, jeton)

  $('#modal').close()
  toast('✅ Merci ! Ta réservation est bien enregistrée 🎁')
  afficherListe(listeCourante)
}

// ----- Connexion admin -----
$('#lien-admin').onclick = (e) => {
  e.preventDefault()
  if (motDePasse) {
    deconnecter()
    toast('👋 Déconnecté')
    return
  }
  $('#mdp').value = ''
  $('#erreur-connexion').hidden = true
  $('#modal-connexion').showModal()
}

$('#form-connexion').onsubmit = async (e) => {
  e.preventDefault()
  const mdp = $('#mdp').value
  const bouton = e.submitter || $('#form-connexion [type=submit]')
  enCours(bouton, true, 'Connexion…')
  let status
  try { status = await envoyer({ action: 'connexion', motDePasse: mdp }) } catch {}
  enCours(bouton, false)
  if (status === 401) { $('#erreur-connexion').hidden = false; return }
  if (status !== 200) { toast(avecDetail('Connexion impossible :'), true); return }

  motDePasse = mdp
  sessionStorage.setItem(MDP_KEY, mdp)
  $('#modal-connexion').close()
  majLienAdmin()
  toast('🔓 Connecté : tu peux ajouter, modifier et supprimer')
  afficherListe(listeCourante)
}

function majLienAdmin() {
  const btn = $('#lien-admin')
  btn.textContent = motDePasse ? '🔒 Se déconnecter' : '🔑 Se connecter'
  btn.classList.toggle('connecte', !!motDePasse)
}

function deconnecter() {
  motDePasse = null
  sessionStorage.removeItem(MDP_KEY)
  majLienAdmin()
  afficherListe(listeCourante)
}

// ----- Ajout / modification -----
// { base64, apercu } : image compressée en JPEG dans le navigateur
// { existante, apercu } : image déjà dans le repo (modification)
let imageDeposee = null
let edition = null        // null = ajout, sinon { index, ancienNom, ancienImage }

// Redimensionne (1200 px max) et compresse en JPEG pour garder le repo léger
async function lireImage(fichier) {
  try {
    return await createImageBitmap(fichier)
  } catch {
    // repli : on passe par une balise <img>, qui lit tout ce que le navigateur sait afficher
    const url = URL.createObjectURL(fichier)
    try {
      const img = new Image()
      img.src = url
      await img.decode()
      return img
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    }
  }
}

async function compresser(fichier) {
  const bitmap = await lireImage(fichier)
  const echelle = Math.min(1, 1200 / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * echelle)
  canvas.height = Math.round(bitmap.height * echelle)
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#fff'   // fond blanc pour les PNG transparents
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  let dataUrl
  for (const q of [0.85, 0.75, 0.6, 0.45]) {
    dataUrl = canvas.toDataURL('image/jpeg', q)
    if (dataUrl.length < 1_500_000) break
  }
  return { base64: dataUrl.split(',')[1], apercu: dataUrl }
}

let cadrage = { x: 50, y: 50, z: 1 }

function majDepot() {
  $('#apercu').hidden = true   // l'aperçu se fait dans le cadre de cadrage
  $('#retirer-image').hidden = !imageDeposee
  $('#depot-texte').textContent = imageDeposee
    ? "📁 Changer d'image (dépose ou clique)"
    : '📁 Dépose une image ici ou clique pour choisir'
  $('#ajout-image').disabled = !!imageDeposee
  majCadrage()
}

// Affiche le cadre de cadrage dès qu'il y a une image (déposée, existante ou URL)
function majCadrage() {
  const src = imageDeposee?.apercu || ($('#ajout-image').value.trim().match(/^https?:\/\/\S+$/) || [])[0] || ''
  $('#cadrage-zone').hidden = !src
  const img = $('#cadre-img')
  if (src && img.getAttribute('src') !== src) img.src = src
  $('#zoom').value = cadrage.z
  appliquerCadrage(img, cadrage)
}

$('#ajout-image').addEventListener('input', majCadrage)
function changerZoom(z) {
  z = Math.min(3, Math.max(ZOOM_MIN, z))
  if ((cadrage.z >= 1) !== (z >= 1)) { cadrage.x = 50; cadrage.y = 50 }   // changement de mode : on recentre
  cadrage.z = z
  majCadrage()
}
$('#zoom').addEventListener('input', (e) => changerZoom(Number(e.target.value)))
$('#cadrage-reset').onclick = () => { cadrage = { x: 50, y: 50, z: 1 }; majCadrage() }

// Glisser l'image dans le cadre (souris et doigt)
{
  const cadreEd = $('#cadre-edition')
  let depart = null
  cadreEd.addEventListener('pointerdown', (e) => {
    depart = { px: e.clientX, py: e.clientY, x: cadrage.x, y: cadrage.y }
    cadreEd.setPointerCapture(e.pointerId)
    cadreEd.classList.add('saisi')
  })
  cadreEd.addEventListener('pointermove', (e) => {
    if (!depart) return
    const r = cadreEd.getBoundingClientRect()
    const dx = (e.clientX - depart.px) / r.width * 100
    const dy = (e.clientY - depart.py) / r.height * 100
    if (cadrage.z >= 1) {
      // image qui remplit le cadre : glisser vers la droite montre la partie gauche (x diminue)
      const k = 1.5 / cadrage.z
      cadrage.x = Math.min(100, Math.max(0, depart.x - dx * k))
      cadrage.y = Math.min(100, Math.max(0, depart.y - dy * k))
    } else {
      // image réduite : elle suit le doigt / la souris
      cadrage.x = Math.min(100, Math.max(0, depart.x + dx))
      cadrage.y = Math.min(100, Math.max(0, depart.y + dy))
    }
    appliquerCadrage($('#cadre-img'), cadrage)
  })
  const fin = () => { depart = null; cadreEd.classList.remove('saisi') }
  cadreEd.addEventListener('pointerup', fin)
  cadreEd.addEventListener('pointercancel', fin)
  // molette = zoom
  cadreEd.addEventListener('wheel', (e) => {
    e.preventDefault()
    changerZoom(cadrage.z - e.deltaY * 0.002)
  }, { passive: false })
}

async function choisirFichier(fichier) {
  if (!fichier || (fichier.type && !fichier.type.startsWith('image/'))) {
    toast('Ce fichier n\'est pas une image.', true)
    return
  }
  $('#depot-texte').textContent = '⏳ Préparation de l\'image…'
  try {
    imageDeposee = await compresser(fichier)
    cadrage = { x: 50, y: 50, z: 1 }
  } catch {
    toast("Impossible de lire cette image (format non pris en charge par ce navigateur). Essaie en JPG ou PNG.", true)
  }
  $('#depot-texte').textContent = '📁 Dépose une image ici ou clique pour choisir'
  majDepot()
}

const depot = $('#depot')
depot.onclick = (e) => { if (e.target.id !== 'retirer-image') $('#ajout-fichier').click() }
depot.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('#ajout-fichier').click() } }
$('#ajout-fichier').onchange = (e) => choisirFichier(e.target.files[0])
// Glisser-déposer : on empêche partout le navigateur d'ouvrir le fichier à la place du site,
// et on accepte l'image lâchée n'importe où quand le formulaire est ouvert
const formulaireOuvert = () => $('#modal-ajout').open
addEventListener('dragover', (e) => {
  e.preventDefault()
  if (formulaireOuvert()) { e.dataTransfer.dropEffect = 'copy'; depot.classList.add('survol') }
  else e.dataTransfer.dropEffect = 'none'
})
addEventListener('dragleave', (e) => { if (!e.relatedTarget) depot.classList.remove('survol') })
addEventListener('drop', (e) => {
  e.preventDefault()
  depot.classList.remove('survol')
  if (!formulaireOuvert()) return
  const fichier = [...(e.dataTransfer?.files || [])].find((f) => f.type.startsWith('image/')) || e.dataTransfer?.files?.[0]
  if (fichier) choisirFichier(fichier)
})
// Coller une image (Cmd+V / Ctrl+V) dans le formulaire
addEventListener('paste', (e) => {
  if (!formulaireOuvert()) return
  const fichier = [...(e.clipboardData?.files || [])].find((f) => f.type.startsWith('image/'))
  if (fichier) { e.preventDefault(); choisirFichier(fichier) }
})
$('#retirer-image').onclick = () => {
  imageDeposee = null
  cadrage = { x: 50, y: 50, z: 1 }
  $('#ajout-fichier').value = ''
  majDepot()
}

function ouvrirFormulaire(c = null, index = null) {
  edition = c ? { index, ancienNom: c.nom, ancienImage: c.image || '' } : null
  $('#form-ajout').reset()
  $('#titre-form').textContent = c ? '✏️ Modifier le cadeau' : `➕ Ajouter à la liste de ${joli(listeCourante)}`
  $('#bouton-form').textContent = c ? 'Enregistrer 💾' : 'Ajouter 🎁'

  imageDeposee = null
  cadrage = lireCadrage(c?.cadrage)
  $('#cadre-img').removeAttribute('src')
  if (c) {
    $('#ajout-nom').value = c.nom || ''
    $('#ajout-titre2').value = c.titre2 || ''
    $('#ajout-titre3').value = c.titre3 || ''
    $('#ajout-lien').value = c.lien || ''
    if (/^https?:\/\//.test(c.image || '')) $('#ajout-image').value = c.image
    else if (c.image) imageDeposee = { existante: c.image, apercu: c.image }
  }
  majDepot()
  $('#modal-ajout').showModal()
}

$('#btn-ajouter').onclick = () => ouvrirFormulaire()

$('#form-ajout').onsubmit = async (e) => {
  e.preventDefault()
  const cadeau = {
    nom: $('#ajout-nom').value.trim(),
    titre2: $('#ajout-titre2').value.trim(),
    titre3: $('#ajout-titre3').value.trim(),
    lien: $('#ajout-lien').value.trim(),
    image: imageDeposee?.existante || (imageDeposee ? '' : $('#ajout-image').value.trim()),
  }
  cadeau.cadrage = cadeau.image || imageDeposee ? ecrireCadrage(cadrage) : ''
  if (!cadeau.nom) return

  const bouton = e.submitter || $('#form-ajout [type=submit]')
  enCours(bouton, true, imageDeposee?.base64 ? "Envoi de l'image…" : 'Enregistrement…')
  let status
  try {
    status = await envoyer({
      action: edition ? 'modifier' : 'ajouter', motDePasse, liste: listeCourante, ...cadeau,
      ...(edition && { index: edition.index, ancienNom: edition.ancienNom }),
      ...(imageDeposee?.base64 && { imageData: imageDeposee.base64 }),
    })
  } catch {}
  enCours(bouton, false)
  if (status === 401) { toast('Session expirée, reconnecte-toi.', true); $('#modal-ajout').close(); deconnecter(); return }
  if (status !== 200) { toast(avecDetail(edition ? 'Modification impossible :' : 'Ajout impossible :'), true); return }

  const a = lireAttente()
  const enAttente = { ...cadeau, image: imageDeposee?.apercu || cadeau.image, t: Date.now() }
  if (edition) {
    a.modifs[`${listeCourante}/${edition.index}`] = { ...enAttente, ancienNom: edition.ancienNom, ancienImage: edition.ancienImage }
  } else {
    ;(a.ajouts[listeCourante] ||= []).push(enAttente)
  }
  // si l'aperçu est trop lourd pour le stockage local, on le garde sans image
  if (!ecrireAttente(a)) {
    enAttente.image = ''
    ecrireAttente(a)
  }

  $('#modal-ajout').close()
  toast(edition
    ? '✅ Cadeau modifié, visible pour tous dans 1 à 2 minutes'
    : '✅ Cadeau ajouté, il sera visible pour tous dans 1 à 2 minutes')
  afficherListe(listeCourante)
}

// ----- Annulation d'une réservation -----
async function annulerResa(c, index, bouton) {
  const mienne = mesResas.get(listeCourante, c.nom)
  const question = mienne
    ? `Annuler ta réservation de « ${c.nom} » ? Le cadeau redeviendra disponible.`
    : `Retirer la réservation de « ${c.nom} » ? Le cadeau redeviendra disponible.`
  if (!confirm(question)) return false

  enCours(bouton, true, 'Annulation…')
  const status = await envoyer({
    action: 'annuler', liste: listeCourante, index,
    ...(mienne && { jeton: mienne }),
    ...(motDePasse && { motDePasse }),
  })
  enCours(bouton, false)
  if (status === 401) { toast('Session expirée, reconnecte-toi.', true); deconnecter(); return false }
  if (status !== 200) { toast(avecDetail('Annulation impossible :'), true); return false }

  mesResas.set(listeCourante, c.nom, null)
  const a = lireAttente()
  a.annulations[`${listeCourante}/${index}`] = Date.now()
  delete a.resas[`${listeCourante}/${index}`]
  ecrireAttente(a)
  toast('↩ Réservation annulée, le cadeau sera de nouveau disponible dans 1 à 2 minutes')
  afficherListe(listeCourante)
  return true
}

// ----- Suppression -----
async function supprimer(c, index, bouton) {
  if (!confirm(`Supprimer « ${c.nom} » de la liste ?`)) return

  enCours(bouton, true, '')
  let status
  try { status = await envoyer({ action: 'supprimer', motDePasse, liste: listeCourante, index, nom: c.nom }) } catch {}
  enCours(bouton, false)
  if (status === 401) { toast('Session expirée, reconnecte-toi.', true); deconnecter(); return }
  if (status !== 200) { toast(avecDetail('Suppression impossible :'), true); return }

  const a = lireAttente()
  a.suppressions[`${listeCourante}/${index}`] = { nom: c.nom, t: Date.now() }
  ecrireAttente(a)

  toast('🗑 Cadeau supprimé, ce sera visible pour tous dans 1 à 2 minutes')
  afficherListe(listeCourante)
}

// Neige qui tombe
function guirlande() {
  const g = document.createElement('div')
  g.className = 'guirlande'
  const couleurs = ['#ff4d5a', '#ffd24d', '#4dd2ff', '#7dff8a', '#ff8ad8']
  const n = Math.ceil(innerWidth / 60) + 1
  for (let i = 0; i < n; i++) {
    const a = document.createElement('span')
    a.className = 'ampoule'
    a.style.left = (30 + i * 60) + 'px'
    a.style.setProperty('--c', couleurs[i % couleurs.length])
    a.style.animationDelay = (-(i % 5) * .4) + 's'
    g.appendChild(a)
  }
  $('#decor').appendChild(g)
}

function etoiles() {
  for (let i = 0; i < 14; i++) {
    const e = document.createElement('span')
    e.className = 'etoile'
    e.textContent = '✦'
    e.style.left = Math.random() * 100 + 'vw'
    e.style.top = (6 + Math.random() * 45) + 'vh'
    e.style.fontSize = (Math.random() * 8 + 8) + 'px'
    e.style.animationDelay = (-Math.random() * 3) + 's'
    $('#decor').appendChild(e)
  }
}

function neige() {
  guirlande()
  etoiles()
  const zone = $('#decor')
  const n = matchMedia('(max-width: 600px)').matches ? 35 : 70
  for (let i = 0; i < n; i++) {
    const f = document.createElement('span')
    f.className = 'flocon'
    f.textContent = Math.random() > .4 ? '❄' : '•'
    f.style.left = Math.random() * 100 + 'vw'
    f.style.fontSize = (Math.random() * 14 + 8) + 'px'
    f.style.opacity = Math.random() * .5 + .5
    f.style.animationDuration = (Math.random() * 10 + 8) + 's'
    f.style.animationDelay = (-Math.random() * 18) + 's'
    f.style.setProperty('--derive', (Math.random() * 80 - 40) + 'px')
    zone.appendChild(f)
  }
}

majLienAdmin()
init()
