/**
 * The text Ops can check evidence against (S13-T01): fetched pages, search result titles and the text the model
 * cited, per URL. A quote counts only when it appears in the text for its own URL (whitespace and case folded).
 */
export class SourceTexts {
  private readonly byUrl = new Map<string, string[]>()

  add(url: string, text: string | null | undefined): void {
    if (!text?.trim()) return
    const key = canonicalUrl(url)
    const list = this.byUrl.get(key) ?? []
    list.push(text)
    this.byUrl.set(key, list)
  }

  has(url: string): boolean {
    return this.byUrl.has(canonicalUrl(url))
  }

  /** True when `quote` appears verbatim (folded) in the text seen for `url`. */
  supports(url: string, quote: string): boolean {
    const q = fold(quote)
    if (q.length < 3) return false
    return (this.byUrl.get(canonicalUrl(url)) ?? []).some((t) => fold(t).includes(q))
  }

  urls(): string[] {
    return [...this.byUrl.keys()]
  }

  merge(other: SourceTexts): void {
    for (const [url, texts] of other.byUrl) for (const t of texts) this.add(url, t)
  }
}

export function fold(s: string): string {
  return s
    .normalize('NFKC')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

/** Scheme and host lower-cased, no fragment, no trailing slash; "www." kept (it can be a different site). */
export function canonicalUrl(u: string): string {
  try {
    const x = new URL(u.trim())
    x.hash = ''
    const s = `${x.protocol}//${x.host.toLowerCase()}${x.pathname}${x.search}`
    return s.endsWith('/') ? s.slice(0, -1) : s
  } catch {
    return u.trim()
  }
}
