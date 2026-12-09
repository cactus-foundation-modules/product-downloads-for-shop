import { describe, it, expect, vi } from 'vitest'

// Which variations a download is for: whether it travels with an order, and
// how the product page says so. The database and storage are not touched.

vi.mock('@/lib/media/upload', () => ({ downloadMedia: async () => null }))
vi.mock('@/modules/product-downloads-for-shop/lib/db/files', () => ({
  getStoredFilesForProducts: async () => [],
  getFilesForProduct: async () => [],
  getVariationChoices: async () => [],
}))
vi.mock('@/modules/product-downloads-for-shop/lib/db/heal', () => ({ withFreshStorage: async (f: unknown) => f }))
vi.mock('@/modules/product-downloads-for-shop/components/public/DownloadsPanel', () => ({ DownloadsPanel: () => null }))

const { appliesToOrder } = await import('@/modules/product-downloads-for-shop/lib/order-email-attachments')
const { variationsLine } = await import('@/modules/product-downloads-for-shop/lib/detail-tab-provider')

describe('appliesToOrder', () => {
  const bought = new Set(['listing', 'oak-1600'])

  it('sends a whole-listing file with any order of the listing', () => {
    expect(appliesToOrder([], bought)).toBe(true)
    expect(appliesToOrder(null, bought)).toBe(true)
  })

  it('sends a variation file when one of its variations was bought', () => {
    expect(appliesToOrder(['walnut-1600', 'oak-1600'], bought)).toBe(true)
  })

  it('leaves a variation file off an order for a different variation', () => {
    expect(appliesToOrder(['walnut-1800'], bought)).toBe(false)
  })
})

describe('variationsLine', () => {
  const labels = new Map([
    ['a', 'Oak, 1600mm'], ['b', 'Walnut, 1600mm'], ['c', 'Oak, 1800mm'], ['d', 'Walnut, 1800mm'], ['e', 'White, 1800mm'],
  ])

  it('is empty for a whole-listing file', () => {
    expect(variationsLine([], labels)).toBe('')
  })

  it('names up to three, then counts the rest', () => {
    expect(variationsLine(['a', 'b'], labels)).toBe('Oak, 1600mm; Walnut, 1600mm')
    expect(variationsLine(['a', 'b', 'c', 'd', 'e'], labels)).toBe('Oak, 1600mm; Walnut, 1600mm; Oak, 1800mm and 2 more')
  })

  it('drops a variation that no longer exists rather than showing its id', () => {
    expect(variationsLine(['a', 'gone'], labels)).toBe('Oak, 1600mm')
  })
})
