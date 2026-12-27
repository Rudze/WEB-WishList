// Cadrage d'une image dans son cadre 4:3 : texte "x y zoom" (x, y en %, zoom de 0.3 à 3)
//   zoom >= 1 : l'image remplit le cadre, x/y choisissent la partie visible
//   zoom <  1 : l'image entière est réduite sur fond blanc, x/y la déplacent dans le cadre
import { ZOOM_MIN, ZOOM_MAX } from './config.js'
import { borner } from './outils.js'

const CENTRE = { x: 50, y: 50, z: 1 }

export function lireCadrage(texte) {
  if (!texte) return { ...CENTRE }
  const [x, y, z] = String(texte).trim().split(/\s+/).map(Number)
  const ok = (v, min, max, defaut) => (Number.isFinite(v) ? borner(v, min, max) : defaut)
  return { x: ok(x, 0, 100, 50), y: ok(y, 0, 100, 50), z: ok(z, ZOOM_MIN, ZOOM_MAX, 1) }
}

/** Texte à enregistrer ('' pour le cadrage par défaut). */
export function ecrireCadrage({ x, y, z }) {
  if (Math.round(x) === 50 && Math.round(y) === 50 && Math.abs(z - 1) < 0.01) return ''
  return `${Math.round(x)} ${Math.round(y)} ${z.toFixed(2)}`
}

export function appliquerCadrage(img, cadrage) {
  const { x, y, z } = typeof cadrage === 'string' ? lireCadrage(cadrage) : cadrage
  const remplit = z >= 1
  Object.assign(img.style, {
    objectFit: remplit ? 'cover' : 'contain',
    objectPosition: remplit ? `${x}% ${y}%` : '50% 50%',
    transformOrigin: remplit ? `${x}% ${y}%` : '50% 50%',
    transform: remplit ? (z > 1 ? `scale(${z})` : '') : `translate(${x - 50}%, ${y - 50}%) scale(${z})`,
  })
}

/**
 * Éditeur de cadrage du formulaire : glisser l'image (souris / doigt), zoom au curseur ou à la molette.
 * Renvoie { valeur, definir(texte), source(src) }.
 */
export function creerEditeurCadrage({ cadre, img, zoom, recentrer }) {
  let c = { ...CENTRE }
  const rendre = () => { zoom.value = c.z; appliquerCadrage(img, c) }

  const changerZoom = (z) => {
    z = borner(z, ZOOM_MIN, ZOOM_MAX)
    if ((c.z >= 1) !== (z >= 1)) c = { ...c, x: 50, y: 50 }   // changement de mode : on recentre
    c.z = z
    rendre()
  }
  zoom.addEventListener('input', () => changerZoom(Number(zoom.value)))
  recentrer.addEventListener('click', () => { c = { ...CENTRE }; rendre() })
  cadre.addEventListener('wheel', (e) => { e.preventDefault(); changerZoom(c.z - e.deltaY * 0.002) }, { passive: false })

  let depart = null
  cadre.addEventListener('pointerdown', (e) => {
    depart = { px: e.clientX, py: e.clientY, x: c.x, y: c.y }
    cadre.setPointerCapture(e.pointerId)
    cadre.classList.add('saisi')
  })
  cadre.addEventListener('pointermove', (e) => {
    if (!depart) return
    const r = cadre.getBoundingClientRect()
    const dx = (e.clientX - depart.px) / r.width * 100
    const dy = (e.clientY - depart.py) / r.height * 100
    // image qui remplit : glisser à droite montre la partie gauche (x diminue) ; image réduite : elle suit le geste
    const k = c.z >= 1 ? -1.5 / c.z : 1
    c.x = borner(depart.x + dx * k, 0, 100)
    c.y = borner(depart.y + dy * k, 0, 100)
    appliquerCadrage(img, c)
  })
  const fin = () => { depart = null; cadre.classList.remove('saisi') }
  cadre.addEventListener('pointerup', fin)
  cadre.addEventListener('pointercancel', fin)

  return {
    get valeur() { return c },
    definir(texte) { c = lireCadrage(texte); rendre() },
    source(src) {
      if (!src) img.removeAttribute('src')
      else if (img.getAttribute('src') !== src) img.src = src
      rendre()
    },
  }
}
