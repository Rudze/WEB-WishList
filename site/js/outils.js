// Petits outils DOM partagés

export const $ = (selecteur, racine = document) => racine.querySelector(selecteur)
export const joli = (nom) => nom.charAt(0).toUpperCase() + nom.slice(1)
export const borner = (v, min, max) => Math.min(max, Math.max(min, v))

/**
 * Crée un élément : el('a', { className: 'lien', href }, 'texte', autreElement)
 * Les propriétés connues de l'élément sont affectées directement (className, onclick…),
 * les autres deviennent des attributs (aria-label, role…). Les enfants falsy sont ignorés.
 */
export function el(tag, props = {}, ...enfants) {
  const e = document.createElement(tag)
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue
    if (k in e) e[k] = v
    else e.setAttribute(k, v)
  }
  e.append(...enfants.filter((x) => x || x === 0))
  return e
}

/** Charge l'avatar d'une personne (assets/avatars/<nom>.png) et appelle siPresent(img) s'il existe. */
export function avatar(nom, className, siPresent) {
  const img = el('img', { alt: '', className })
  img.onload = () => siPresent(img)
  img.src = `assets/avatars/${encodeURIComponent(nom)}.png`
}

let minuteurToast
export function toast(message, erreur = false) {
  const t = $('#toast')
  t.textContent = message
  t.classList.toggle('erreur-toast', erreur)
  t.hidden = false
  clearTimeout(minuteurToast)
  minuteurToast = setTimeout(() => { t.hidden = true }, 5000)
}

/** Molette + texte sur un bouton pendant un envoi (et bouton bloqué). */
export function enCours(bouton, actif, texte = 'Enregistrement…') {
  if (!bouton) return
  if (actif) {
    bouton.dataset.texte = bouton.textContent
    bouton.disabled = true
    bouton.setAttribute('aria-busy', 'true')
    bouton.replaceChildren(el('span', { className: 'molette', 'aria-hidden': 'true' }), texte ? ' ' + texte : '')
  } else {
    bouton.disabled = false
    bouton.removeAttribute('aria-busy')
    bouton.textContent = bouton.dataset.texte ?? bouton.textContent
  }
}
