// Formulaire d'ajout / modification d'un cadeau (admin) : textes, image (dépôt, collage ou URL), cadrage
import { IMAGE_MAX_PX } from './config.js'
import { $, joli, toast, enCours } from './outils.js'
import { api, messageErreur } from './api.js'
import { etat } from './etat.js'
import { creerEditeurCadrage, ecrireCadrage } from './cadrage.js'

const modal = $('#modal-ajout')
const form = $('#form-ajout')
const champ = {
  nom: $('#ajout-nom'),
  titre2: $('#ajout-titre2'),
  titre3: $('#ajout-titre3'),
  lien: $('#ajout-lien'),
  urlImage: $('#ajout-image'),
  fichier: $('#ajout-fichier'),
}
const depot = $('#depot')
const editeur = creerEditeurCadrage({
  cadre: $('#cadre-edition'), img: $('#cadre-img'), zoom: $('#zoom'), recentrer: $('#cadrage-reset'),
})

let image = null     // { base64, apercu } image déposée (JPEG) | { existante, apercu } image déjà enregistrée
let edition = null   // null = ajout, sinon le cadeau modifié
let rappels = {}     // { rafraichir(), deconnecter() } fournis par main.js

export function initFormulaire(fonctions) { rappels = fonctions }

// ----- Image -----

/** Lit le fichier ; si createImageBitmap ne connaît pas le format, on passe par une balise <img>. */
async function lireImage(fichier) {
  try {
    return await createImageBitmap(fichier)
  } catch {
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

/** Redimensionne et compresse en JPEG (fond blanc pour les PNG transparents). */
async function compresser(fichier) {
  const source = await lireImage(fichier)
  const echelle = Math.min(1, IMAGE_MAX_PX / Math.max(source.width, source.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(source.width * echelle)
  canvas.height = Math.round(source.height * echelle)
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height)
  let dataUrl
  for (const qualite of [0.85, 0.75, 0.6, 0.45]) {
    dataUrl = canvas.toDataURL('image/jpeg', qualite)
    if (dataUrl.length < 1_500_000) break
  }
  return { base64: dataUrl.split(',')[1], apercu: dataUrl }
}

/** Met à jour la zone de dépôt et le cadre de cadrage. */
function majImage() {
  $('#retirer-image').hidden = !image
  $('#depot-texte').textContent = image
    ? "📁 Changer d'image (dépose ou clique)"
    : '📁 Dépose une image ici ou clique pour choisir'
  champ.urlImage.disabled = !!image
  const url = champ.urlImage.value.trim()
  const src = image?.apercu || (/^https?:\/\/\S+$/.test(url) ? url : '')
  $('#cadrage-zone').hidden = !src
  editeur.source(src)
}

async function choisirFichier(fichier) {
  if (!fichier || (fichier.type && !fichier.type.startsWith('image/'))) {
    toast("Ce fichier n'est pas une image.", true)
    return
  }
  $('#depot-texte').textContent = "⏳ Préparation de l'image…"
  try {
    image = await compresser(fichier)
    editeur.definir('')
  } catch {
    toast('Impossible de lire cette image (format non pris en charge par ce navigateur). Essaie en JPG ou PNG.', true)
  }
  majImage()
}

champ.urlImage.addEventListener('input', majImage)
champ.fichier.onchange = () => choisirFichier(champ.fichier.files[0])
depot.onclick = (e) => { if (e.target.id !== 'retirer-image') champ.fichier.click() }
depot.onkeydown = (e) => {
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); champ.fichier.click() }
}
$('#retirer-image').onclick = () => {
  image = null
  champ.fichier.value = ''
  editeur.definir('')
  majImage()
}

// Glisser-déposer : le navigateur n'ouvre jamais le fichier à la place du site,
// et l'image est acceptée n'importe où quand le formulaire est ouvert. Coller (Cmd+V) marche aussi.
const premiereImage = (fichiers) =>
  [...(fichiers || [])].find((f) => f.type.startsWith('image/'))
addEventListener('dragover', (e) => {
  e.preventDefault()
  e.dataTransfer.dropEffect = modal.open ? 'copy' : 'none'
  depot.classList.toggle('survol', modal.open)
})
addEventListener('dragleave', (e) => { if (!e.relatedTarget) depot.classList.remove('survol') })
addEventListener('drop', (e) => {
  e.preventDefault()
  depot.classList.remove('survol')
  const fichier = premiereImage(e.dataTransfer?.files) || e.dataTransfer?.files?.[0]
  if (modal.open && fichier) choisirFichier(fichier)
})
addEventListener('paste', (e) => {
  const fichier = modal.open && premiereImage(e.clipboardData?.files)
  if (fichier) { e.preventDefault(); choisirFichier(fichier) }
})

// ----- Ouverture et envoi -----

/** Ouvre le formulaire vide (ajout) ou rempli avec le cadeau c (modification). */
export function ouvrirFormulaire(c = null) {
  edition = c
  form.reset()
  $('#titre-form').textContent = c ? '✏️ Modifier le cadeau' : `➕ Ajouter à la liste de ${joli(etat.liste)}`
  $('#bouton-form').textContent = c ? 'Enregistrer 💾' : 'Ajouter 🎁'

  image = null
  if (c) {
    champ.nom.value = c.nom || ''
    champ.titre2.value = c.titre2 || ''
    champ.titre3.value = c.titre3 || ''
    champ.lien.value = c.lien || ''
    if (/^https?:\/\//.test(c.image || '')) champ.urlImage.value = c.image
    else if (c.image) image = { existante: c.image, apercu: c.image }
  }
  editeur.definir(c?.cadrage)
  majImage()
  modal.showModal()
}

form.onsubmit = async (e) => {
  e.preventDefault()
  const cadeau = {
    nom: champ.nom.value.trim(),
    titre2: champ.titre2.value.trim(),
    titre3: champ.titre3.value.trim(),
    lien: champ.lien.value.trim(),
    image: image?.existante || (image ? '' : champ.urlImage.value.trim()),
  }
  cadeau.cadrage = cadeau.image || image ? ecrireCadrage(editeur.valeur) : ''
  if (!cadeau.nom) return

  const bouton = e.submitter || $('#bouton-form')
  enCours(bouton, true, image?.base64 ? "Envoi de l'image…" : 'Enregistrement…')
  const corps = { ...cadeau, ...(image?.base64 && { imageData: image.base64 }) }
  const reponse = edition
    ? await api('PUT', `/api/gifts/${edition.id}`, corps)
    : await api('POST', `/api/lists/${encodeURIComponent(etat.liste)}/gifts`, corps)
  enCours(bouton, false)

  if (reponse.status === 401) {
    toast('Session expirée, reconnecte-toi.', true)
    modal.close()
    rappels.deconnecter()
    return
  }
  if (!reponse.ok) {
    toast(messageErreur(edition ? 'Modification impossible :' : 'Ajout impossible :', reponse), true)
    return
  }

  modal.close()
  toast(edition ? '✅ Cadeau modifié' : '✅ Cadeau ajouté')
  rappels.rafraichir()
}
