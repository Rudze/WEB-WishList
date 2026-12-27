// Carte d'un cadeau + vue détaillée (popup en grand)
import { $, el } from './outils.js'
import { appliquerCadrage } from './cadrage.js'

const IMAGE_DEFAUT = 'data:image/svg+xml,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 3"><text x="2" y="2" font-size="1.3" text-anchor="middle">🎁</text></svg>')

const badge = () => el('span', { className: 'badge' }, '✔ Déjà réservé')
const boutonReserver = (onclick) => el('button', { type: 'button', className: 'principal', onclick }, 'Je réserve 🎁')
const boutonAnnuler = (texte, onclick) => el('button', { type: 'button', className: 'annuler-resa', onclick }, texte)

/**
 * c        : le cadeau ({ id, nom, titre2, titre3, lien, image, cadrage, reserve })
 * options  : { admin, texteAnnuler }
 * actions  : { reserver(), annuler(bouton) → Promise<bool>, modifier(), supprimer(bouton) }
 */
export function creerCarte(c, { admin = false, texteAnnuler = '' }, actions = {}) {
  const img = el('img', { src: c.image || IMAGE_DEFAUT, alt: c.nom, loading: 'lazy' })
  img.onerror = () => { img.onerror = null; img.src = IMAGE_DEFAUT }
  if (c.cadrage) appliquerCadrage(img, c.cadrage)

  const bas = c.reserve
    ? el('div', { className: 'bas' }, badge(),
        texteAnnuler && boutonAnnuler(texteAnnuler, (e) => actions.annuler(e.currentTarget)))
    : el('div', { className: 'bas' }, boutonReserver(actions.reserver))

  const carte = el('div', {
    className: 'carte' + (c.reserve ? ' reservee' : ''),
    tabIndex: 0,
    role: 'button',
    'aria-label': `Voir « ${c.nom} » en grand`,
  },
  el('div', { className: 'cadre' }, img),
  el('div', { className: 'corps' },
    el('h3', {}, c.nom),
    c.titre2 && el('p', { className: 'titre2' }, c.titre2),
    c.titre3 && el('p', { className: 'titre3' }, c.titre3),
    c.lien && el('a', { className: 'lien', href: c.lien, target: '_blank', rel: 'noopener' }, 'Voir le cadeau →'),
    bas))

  if (admin) {
    carte.append(el('div', { className: 'outils' },
      el('button', { type: 'button', title: 'Modifier ce cadeau', onclick: actions.modifier }, '✏️'),
      el('button', { type: 'button', title: 'Supprimer ce cadeau', onclick: (e) => actions.supprimer(e.currentTarget) }, '🗑')))
  }

  // Clic (ou Entrée) sur la carte, hors boutons et liens : vue en grand
  const ouvrir = () => ouvrirDetail(c, img.src, texteAnnuler, actions)
  carte.onclick = (e) => { if (!e.target.closest('button, a')) ouvrir() }
  carte.onkeydown = (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target === carte) { e.preventDefault(); ouvrir() }
  }
  return carte
}

// ----- Vue détaillée -----
const detail = $('#modal-detail')

function ouvrirDetail(c, src, texteAnnuler, actions) {
  $('#detail-img').src = src
  $('#detail-img').alt = c.nom
  $('#detail-titre').textContent = c.nom
  for (const k of ['titre2', 'titre3']) {
    const p = $(`#detail-${k}`)
    p.textContent = c[k] || ''
    p.hidden = !c[k]
  }
  const lien = $('#detail-lien')
  lien.hidden = !c.lien
  if (c.lien) lien.href = c.lien

  $('#detail-bas').replaceChildren(...[
    c.reserve ? badge() : boutonReserver(() => { detail.close(); actions.reserver() }),
    texteAnnuler && boutonAnnuler(texteAnnuler, async (e) => {
      if (await actions.annuler(e.currentTarget)) detail.close()
    }),
  ].filter(Boolean))
  detail.showModal()
}

$('#fermer-detail').onclick = () => detail.close()
detail.addEventListener('click', (e) => { if (e.target === detail) detail.close() })   // clic sur le fond
