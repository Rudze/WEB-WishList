// compat.js : compléments pour les anciens navigateurs (vieux iPhone / Android), chargés avant le site.
// Uniquement dans le paquet construit par esbuild (Dockerfile), pas dans les modules de site/js.
import dialogPolyfill from 'dialog-polyfill'

// <dialog> (iOS < 15.4)
if (!window.HTMLDialogElement || !HTMLDialogElement.prototype.showModal) {
  for (const d of document.querySelectorAll('dialog')) dialogPolyfill.registerDialog(d)
}

// element.replaceChildren (iOS < 14)
for (const proto of [Element.prototype, Document.prototype, DocumentFragment.prototype]) {
  if (!proto.replaceChildren) {
    proto.replaceChildren = function (...enfants) {
      while (this.lastChild) this.removeChild(this.lastChild)
      this.append(...enfants)
    }
  }
}

// crypto.randomUUID (iOS < 15.4)
if (window.crypto && !crypto.randomUUID) {
  crypto.randomUUID = () => {
    const o = crypto.getRandomValues(new Uint8Array(16))
    o[6] = (o[6] & 0x0f) | 0x40
    o[8] = (o[8] & 0x3f) | 0x80
    const h = [...o].map((x) => x.toString(16).padStart(2, '0')).join('')
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
  }
}
