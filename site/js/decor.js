// Décor animé du thème de Noël, généré à la demande : guirlande lumineuse, étoiles, neige
import { $, el } from './outils.js'

const hasard = (min, max) => min + Math.random() * (max - min)

function guirlande() {
  const couleurs = ['#ff4d5a', '#ffd24d', '#4dd2ff', '#7dff8a', '#ff8ad8']
  const n = Math.ceil(innerWidth / 60) + 1
  const ampoules = Array.from({ length: n }, (_, i) => {
    const a = el('span', { className: 'ampoule' })
    a.style.left = `${30 + i * 60}px`
    a.style.animationDelay = `${-(i % 5) * 0.4}s`
    a.style.setProperty('--c', couleurs[i % couleurs.length])
    return a
  })
  return el('div', { className: 'guirlande' }, ...ampoules)
}

function etoiles(n = 14) {
  return Array.from({ length: n }, () => {
    const e = el('span', { className: 'etoile' }, '✦')
    Object.assign(e.style, {
      left: `${hasard(0, 100)}vw`,
      top: `${hasard(6, 51)}vh`,
      fontSize: `${hasard(8, 16)}px`,
      animationDelay: `${-hasard(0, 3)}s`,
    })
    return e
  })
}

function neige() {
  const n = matchMedia('(max-width: 600px)').matches ? 35 : 70
  return Array.from({ length: n }, () => {
    const f = el('span', { className: 'flocon' }, Math.random() > 0.4 ? '❄' : '•')
    Object.assign(f.style, {
      left: `${hasard(0, 100)}vw`,
      fontSize: `${hasard(8, 22)}px`,
      opacity: hasard(0.5, 1),
      animationDuration: `${hasard(8, 18)}s`,
      animationDelay: `${-hasard(0, 18)}s`,
    })
    f.style.setProperty('--derive', `${hasard(-40, 40)}px`)
    return f
  })
}

/** Ajoute (thème Noël) ou retire (thème normal) les éléments animés. */
export function majDecor(theme) {
  const zone = $('#decor-anime')
  if (theme !== 'noel') { zone.replaceChildren(); return }
  if (!zone.childElementCount) zone.replaceChildren(guirlande(), ...etoiles(), ...neige())
}
