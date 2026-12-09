// What kind of document a download is. A fixed list rather than free text, and
// deliberately: one of these means something to the rest of the site. A file
// marked "instructions" or "care" travels with the customer's completed and delivered
// emails (see lib/order-email-attachments.ts), and a category that drives behaviour cannot be
// a word an owner might spell three different ways across three products.
//
// Stored as the key, shown as the label. Adding a category is a line here; the
// column is plain text, so no migration is needed. Removing or renaming a key is
// not that simple - rows already carry it - so don't.

export const PDL_CATEGORIES = [
  { key: 'general', label: 'General' },
  { key: 'instructions', label: 'Instructions' },
  { key: 'specification', label: 'Specification' },
  { key: 'care', label: 'Care & maintenance' },
  { key: 'warranty', label: 'Warranty' },
  { key: 'drawing', label: 'Drawing' },
] as const

export type PdlCategory = (typeof PDL_CATEGORIES)[number]['key']

export const PDL_DEFAULT_CATEGORY: PdlCategory = 'general'

/**
 * The categories that ride along with the completed and delivered emails, in
 * the order they are attached: how to put it together first, then how to look
 * after it. Both are wanted at the same moment - the day the goods arrive.
 */
export const PDL_EMAILED_CATEGORIES: readonly PdlCategory[] = ['instructions', 'care']

const KEYS = new Set<string>(PDL_CATEGORIES.map((c) => c.key))

export function isPdlCategory(value: unknown): value is PdlCategory {
  return typeof value === 'string' && KEYS.has(value)
}

/** The label for a stored key. A key this build does not know reads as General. */
export function categoryLabel(key: string): string {
  return PDL_CATEGORIES.find((c) => c.key === key)?.label ?? 'General'
}

/**
 * A first guess at a fresh upload's category, from its name. Only a guess - the
 * admin can change it on the row - but the usual case for this module is a
 * supplier's "assembly-instructions.pdf", and making the owner pick
 * "Instructions" from a menu for every one of those is busywork.
 */
export function guessCategory(filename: string): PdlCategory {
  const name = filename.toLowerCase()
  if (/instruction|assembly|install|fitting|user[-_ ]?guide|manual/.test(name)) return 'instructions'
  if (/warrant|guarantee/.test(name)) return 'warranty'
  if (/\bcare\b|clean|maintenance/.test(name)) return 'care'
  if (/spec|data[-_ ]?sheet|datasheet/.test(name)) return 'specification'
  if (/drawing|\.dwg$|\.dxf$|\bcad\b/.test(name)) return 'drawing'
  return PDL_DEFAULT_CATEGORY
}
