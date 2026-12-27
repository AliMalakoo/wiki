/**
 * The reader's interface language and reading direction, for blocks.
 *
 * A block's own strings are not part of the wiki's locale files — they ship inside the block — so
 * a block that wants to be read in the reader's language has to ask the page, the way `App.vue`
 * already told it: `<html lang>` and `<dir>` carry the interface locale and its direction, and
 * both are kept current as the reader switches language. This controller follows them the way
 * `DarkMode` follows the theme class, marking the host with `fa` / `rtl` attributes for styles
 * that need them (a chevron that must point the other way round) and asking for a re-render when
 * either changes, so a language switch redraws the block in the new language.
 *
 * `t(english, persian)` is the whole translation surface: the English is the block's own wording,
 * the Persian its counterpart, and a reader in any other language gets the English — the same
 * fallback the wiki's own strings use.
 */

function isFaDocument() {
  return (document.documentElement.lang || '').toLowerCase().startsWith('fa')
}

function isRtlDocument() {
  return document.documentElement.dir === 'rtl' || isFaDocument()
}

export class BlockLocale {
  /**
   * @param {import('lit').ReactiveElement} host
   */
  constructor(host) {
    this.host = host
    this.fa = isFaDocument()
    this.rtl = isRtlDocument()
    this._observer = null
    this._sync = () => {
      const fa = isFaDocument()
      const rtl = isRtlDocument()
      const changed = fa !== this.fa || rtl !== this.rtl
      this.fa = fa
      this.rtl = rtl
      host.toggleAttribute('fa', fa)
      host.toggleAttribute('rtl', rtl)
      if (changed) {
        host.requestUpdate()
      }
    }
    host.addController(this)
  }

  hostConnected() {
    this._sync()
    this._observer = new MutationObserver(this._sync)
    this._observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['lang', 'dir']
    })
  }

  hostDisconnected() {
    this._observer?.disconnect()
    this._observer = null
  }

  /** The English wording, or its Persian counterpart where the reader's interface is Persian. */
  t(english, persian) {
    return this.fa ? persian : english
  }

  /** The dozen `Intl` calls in a block want: the interface's own locale rather than the browser's. */
  get intlLocale() {
    return document.documentElement.lang || undefined
  }
}
