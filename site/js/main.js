// Point d'entrée : navigation entre les listes, affichage, réservation, connexion, réglages admin
import { $, el, joli, avatar, toast, enCours } from './outils.js'
import { api, messageErreur } from './api.js'
import { etat, estAdmin, definirVoirReservees, mesResas } from './etat.js'
import { creerCarte } from './carte.js'
import { initFormulaire, ouvrirFormulaire } from './formulaire.js'
import { majDecor } from './decor.js'

// ===== Thème =====

const TEXTES_THEME = {
  normal: { titre: 'Listes de cadeaux', icone: '🎁', onglet: '🎁 Listes de cadeaux', couleur: '#121212' },
  noel: { titre: 'Listes de Noël', icone: '🎄', onglet: '🎄 Listes de Noël', couleur: '#2f7d4f' },
}

function appliquerTheme(theme) {
  etat.theme = theme in TEXTES_THEME ? theme : 'normal'
  const t = TEXTES_THEME[etat.theme]
  document.documentElement.dataset.theme = etat.theme
  document.title = t.onglet
  $('#nom-site').textContent = t.titre
  $('#avatar-site').textContent = t.icone
  $('meta[name="theme-color"]').content = t.couleur
  majDecor(etat.theme)
}

// Fond animé du thème normal : la grille de points s'éclaire autour de la souris
const bgFx = $('#bg-fx')
addEventListener('pointermove', (e) => {
  bgFx.style.setProperty('--mx', `${e.clientX}px`)
  bgFx.style.setProperty('--my', `${e.clientY}px`)
})

// ===== Listes =====

async function init() {
  appliquerTheme(etat.theme)
  $('#voir-reservees').checked = etat.voirReservees

  const [moi, listes] = await Promise.all([api('GET', '/api/me'), api('GET', '/api/lists')])
  if (moi.ok) {
    etat.user = moi.data.user
    if (moi.data.theme !== etat.theme) appliquerTheme(moi.data.theme)
  }
  majBoutonsCompte()
  if (!listes.ok) {
    $('#info').textContent = 'Impossible de charger les listes 😢'
    return
  }
  etat.listes = listes.data
  majNav()
  addEventListener('hashchange', afficherDepuisHash)
  afficherDepuisHash()
}

// Une personne par liste dans la barre de gauche (avatar s'il existe, sinon l'initiale)
function majNav() {
  $('#nav').replaceChildren(...etat.listes.map((nom) => {
    const icone = el('span', { className: 'icon-box' }, nom.charAt(0).toUpperCase())
    avatar(nom, '', (img) => { icone.replaceChildren(img); icone.classList.add('avec-avatar') })
    return el('a', { className: 'personne' + (nom === etat.liste ? ' actif' : ''), href: '#' + encodeURIComponent(nom), 'data-nom': nom },
      icone,
      el('span', { className: 'personne-info' },
        el('span', { className: 'personne-titre' }, 'Liste de'),
        el('span', { className: 'personne-nom' }, joli(nom))))
  }))
}

function afficherDepuisHash() {
  const nom = decodeURIComponent(location.hash.slice(1))
  afficherListe(etat.listes.includes(nom) ? nom : etat.listes[0])
}

const rafraichir = () => afficherListe(etat.liste, { silencieux: true })

async function afficherListe(nom, { silencieux = false } = {}) {
  const info = $('#info')
  etat.liste = nom || null
  $('#barre-admin').hidden = !estAdmin()
  $('#titre').textContent = nom ? `La liste de ${joli(nom)}` : ''
  if (!nom) {
    info.textContent = 'Aucune liste pour le moment.'
    $('#cadeaux').replaceChildren()
    return
  }

  for (const a of $('#nav').children) a.classList.toggle('actif', a.dataset.nom === nom)
  avatar(nom, 'avatar-titre', (img) => { if (etat.liste === nom) $('#titre').prepend(img) })
  if (!silencieux) {
    info.textContent = 'Chargement…'
    $('#cadeaux').replaceChildren()
  }

  const reponse = await api('GET', `/api/lists/${encodeURIComponent(nom)}`)
  if (etat.liste !== nom) return   // une autre liste a été demandée entre-temps
  if (!reponse.ok) {
    info.textContent = 'Impossible de charger cette liste 😢'
    return
  }

  const cadeaux = reponse.data
  const visibles = etat.voirReservees ? cadeaux : cadeaux.filter((c) => !c.reserve)
  const masques = cadeaux.length - visibles.length

  if (!cadeaux.length) info.textContent = 'Cette liste est vide pour le moment.'
  else if (!visibles.length) info.textContent = 'Tous les cadeaux de cette liste sont déjà réservés 🎉'
  else info.textContent = 'Clique sur « Je réserve » pour éviter les doublons 🎁'
  const compte = $('#compte-reservees')
  compte.textContent = masques ? `(${masques} masqué${masques > 1 ? 's' : ''})` : ''

  $('#cadeaux').replaceChildren(...visibles.map((c) => creerCarte(c, optionsCarte(c), actionsCarte(c))))
}

function optionsCarte(c) {
  // Annuler une réservation : la personne qui l'a faite (code dans ce navigateur) ou l'admin
  const texteAnnuler = !c.reserve ? ''
    : mesResas.get(c.id) ? '↩ Annuler ma réservation'
    : estAdmin() ? '↩ Retirer la réservation' : ''
  return { admin: estAdmin(), texteAnnuler }
}

function actionsCarte(c) {
  return {
    reserver: () => ouvrirResa(c),
    annuler: (bouton) => annulerResa(c, bouton),
    modifier: () => ouvrirFormulaire(c),
    supprimer: (bouton) => supprimer(c, bouton),
  }
}

/** Gère une réponse d'action admin : renvoie true si c'est bon, sinon affiche l'erreur. */
function reponseOk(reponse, debutErreur) {
  if (reponse.status === 401 && etat.user) {
    toast('Session expirée, reconnecte-toi.', true)
    oublierSession()
    return false
  }
  if (!reponse.ok) toast(messageErreur(debutErreur, reponse), true)
  return reponse.ok
}

$('#voir-reservees').onchange = (e) => {
  definirVoirReservees(e.target.checked)
  rafraichir()
}

// ===== Réservation (anonyme) =====

let resaEnCours = null

function ouvrirResa(c) {
  resaEnCours = c
  $('#modal-cadeau').textContent = c.nom
  $('#modal').showModal()
}

$('#form-resa').onsubmit = async (e) => {
  e.preventDefault()
  const c = resaEnCours
  if (!c) return

  const bouton = e.submitter || $('#form-resa [type=submit]')
  enCours(bouton, true, 'Réservation…')
  const code = crypto.randomUUID()   // code secret : permet d'annuler plus tard depuis ce navigateur
  const reponse = await api('POST', `/api/gifts/${c.id}/reserve`, { jeton: code })
  enCours(bouton, false)
  $('#modal').close()
  if (!reponse.ok) {
    toast(messageErreur("La réservation n'a pas pu être enregistrée :", reponse), true)
    rafraichir()
    return
  }

  mesResas.set(c.id, code)
  toast('✅ Merci ! Ta réservation est bien enregistrée 🎁')
  rafraichir()
}

async function annulerResa(c, bouton) {
  const code = mesResas.get(c.id)
  const question = `${code ? 'Annuler ta réservation' : 'Retirer la réservation'} de « ${c.nom} » ? Le cadeau redeviendra disponible.`
  if (!confirm(question)) return false

  enCours(bouton, true, 'Annulation…')
  const reponse = await api('POST', `/api/gifts/${c.id}/unreserve`, code ? { jeton: code } : {})
  enCours(bouton, false)
  if (!reponseOk(reponse, 'Annulation impossible :')) return false

  mesResas.set(c.id, null)
  toast('↩ Réservation annulée, le cadeau est de nouveau disponible')
  rafraichir()
  return true
}

// ===== Admin : suppression =====

async function supprimer(c, bouton) {
  if (!confirm(`Supprimer « ${c.nom} » de la liste ?`)) return
  enCours(bouton, true, '')
  const reponse = await api('DELETE', `/api/gifts/${c.id}`)
  enCours(bouton, false)
  if (!reponseOk(reponse, 'Suppression impossible :')) return
  toast('🗑 Cadeau supprimé')
  rafraichir()
}

// ===== Connexion =====

function majBoutonsCompte() {
  const btn = $('#lien-admin')
  btn.textContent = etat.user ? '🔒 Se déconnecter' : '🔑 Se connecter'
  btn.classList.toggle('connecte', !!etat.user)
  $('#btn-reglages').hidden = !estAdmin()
}

function oublierSession() {
  etat.user = null
  majBoutonsCompte()
  rafraichir()
}

$('#lien-admin').onclick = async () => {
  if (etat.user) {
    await api('POST', '/api/logout')
    oublierSession()
    toast('👋 Déconnecté')
    return
  }
  $('#form-connexion').reset()
  $('#erreur-connexion').hidden = true
  $('#modal-connexion').showModal()
}

$('#form-connexion').onsubmit = async (e) => {
  e.preventDefault()
  const bouton = e.submitter || $('#form-connexion [type=submit]')
  enCours(bouton, true, 'Connexion…')
  const reponse = await api('POST', '/api/login', { username: $('#identifiant').value.trim(), password: $('#mdp').value })
  enCours(bouton, false)
  if (reponse.status === 401) { $('#erreur-connexion').hidden = false; return }
  if (!reponse.ok) { toast(messageErreur('Connexion impossible :', reponse), true); return }

  etat.user = reponse.data.user
  $('#modal-connexion').close()
  majBoutonsCompte()
  toast(estAdmin() ? '🔓 Connecté : tu peux ajouter, modifier et supprimer' : '🔓 Connecté')
  rafraichir()
}

// ===== Réglages (admin) =====

const reglages = $('#modal-reglages')

function majReglages() {
  for (const r of document.querySelectorAll('input[name="theme"]')) r.checked = r.value === etat.theme
  $('#reglages-listes').replaceChildren(...etat.listes.map((nom) =>
    el('li', {},
      el('span', {}, joli(nom)),
      el('button', { type: 'button', className: 'supprimer-liste', title: `Supprimer la liste de ${joli(nom)}`,
        onclick: (e) => supprimerListe(nom, e.currentTarget) }, '🗑'))))
}

$('#btn-reglages').onclick = () => {
  majReglages()
  reglages.showModal()
}

for (const radio of document.querySelectorAll('input[name="theme"]')) {
  radio.onchange = async () => {
    const avant = etat.theme
    appliquerTheme(radio.value)
    const reponse = await api('PUT', '/api/settings', { theme: radio.value })
    if (!reponseOk(reponse, 'Thème non enregistré :')) { appliquerTheme(avant); majReglages(); return }
    toast(radio.value === 'noel' ? '🎄 Thème de Noël activé pour tout le monde' : '✨ Thème normal activé pour tout le monde')
  }
}

async function rechargerListes() {
  const reponse = await api('GET', '/api/lists')
  if (reponse.ok) etat.listes = reponse.data
  majNav()
  majReglages()
}

$('#form-liste').onsubmit = async (e) => {
  e.preventDefault()
  const champ = $('#nouvelle-liste')
  const bouton = e.submitter || $('#form-liste [type=submit]')
  enCours(bouton, true, '')
  const reponse = await api('POST', '/api/lists', { slug: champ.value.trim() })
  enCours(bouton, false)
  if (!reponseOk(reponse, 'Création impossible :')) return
  champ.value = ''
  await rechargerListes()
  toast(`✅ Liste de ${joli(reponse.data.slug)} créée`)
  if (!etat.liste) afficherDepuisHash()
}

async function supprimerListe(nom, bouton) {
  if (!confirm(`Supprimer la liste de ${joli(nom)} et tous ses cadeaux ? C'est définitif.`)) return
  enCours(bouton, true, '')
  const reponse = await api('DELETE', `/api/lists/${encodeURIComponent(nom)}`)
  enCours(bouton, false)
  if (!reponseOk(reponse, 'Suppression impossible :')) return
  await rechargerListes()
  toast(`🗑 Liste de ${joli(nom)} supprimée`)
  if (etat.liste === nom) afficherDepuisHash()
}

// ===== Divers =====

$('#btn-ajouter').onclick = () => ouvrirFormulaire()
for (const b of document.querySelectorAll('[data-fermer]')) b.onclick = () => b.closest('dialog').close()

initFormulaire({ rafraichir, deconnecter: oublierSession })
init()
