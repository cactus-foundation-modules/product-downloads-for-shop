import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/db/prisma'
import { deleteMedia } from '@/lib/media/upload'
import { requireShopUser } from '@/modules/shop/lib/access'
import { deleteFile, getStoredFileById, getVariationChoices, updateFile } from '@/modules/product-downloads-for-shop/lib/db/files'
import { withFreshStorage } from '@/modules/product-downloads-for-shop/lib/db/heal'
import { isPdlCategory, type PdlCategory } from '@/modules/product-downloads-for-shop/lib/categories'
import type { MediaProviderType } from '@prisma/client'

// Renaming, recategorising and removing one download.

/**
 * Rename a download, change its category, and/or say which of the listing's
 * variations it is for. The name is what the shopper reads and saves it as;
 * the category decides, among other things, whether it travels with the
 * completed and delivered emails; the variations narrow that to the customers
 * who bought one of them. Send any of the three.
 */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireShopUser('shop.products')
  if (gate.error) return gate.error

  const { id } = await params
  const body = await request.json().catch(() => null)
  const changes: { name?: string; category?: PdlCategory; variantProductIds?: string[] } = {}

  if (body?.name !== undefined) {
    const name = typeof body.name === 'string' ? body.name.trim() : ''
    if (!name) return NextResponse.json({ error: 'Give the file a name.' }, { status: 400 })
    // Long enough for any honest description, short enough not to be a paragraph
    // in a tile. Enforced here rather than only in the browser, which is where the
    // check that counts always goes.
    if (name.length > 120) return NextResponse.json({ error: 'That name is too long (120 characters at most).' }, { status: 400 })
    changes.name = name
  }

  if (body?.category !== undefined) {
    if (!isPdlCategory(body.category)) return NextResponse.json({ error: 'That is not a category this knows.' }, { status: 400 })
    changes.category = body.category
  }

  // An empty list is "the whole listing". Anything named must be one of THIS
  // file's listing's variations: an id from another product would make the
  // file go out with orders it has nothing to do with.
  if (body?.variantProductIds !== undefined) {
    const raw: unknown = body.variantProductIds
    if (!Array.isArray(raw) || !raw.every((v): v is string => typeof v === 'string')) {
      return NextResponse.json({ error: 'Expected a list of variations.' }, { status: 400 })
    }
    const wanted = [...new Set(raw)]
    if (wanted.length > 0) {
      const stored = await getStoredFileById(id)
      if (!stored) return NextResponse.json({ error: 'Not found' }, { status: 404 })
      const known = new Set((await getVariationChoices(stored.productId)).map((v) => v.id))
      if (!wanted.every((v) => known.has(v))) {
        return NextResponse.json({ error: 'One of those is not a variation of this product.' }, { status: 400 })
      }
    }
    changes.variantProductIds = wanted
  }

  if (changes.name === undefined && changes.category === undefined && changes.variantProductIds === undefined) {
    return NextResponse.json({ error: 'Nothing to change.' }, { status: 400 })
  }

  const updated = await updateFile(id, changes)
  if (!updated) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  return NextResponse.json(updated)
}

// Remove a download: our row, the core library row, and the stored blob.
//
// The blob goes too. Treating a delete as "hide it from the tab" would quietly
// bill the site owner for storing every draft manual they ever thought better of.
export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireShopUser('shop.products')
  if (gate.error) return gate.error

  const { id } = await params
  const stored = await getStoredFileById(id)
  if (!stored) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  // Deleting by a key the library stopped using leaves the real bytes behind,
  // billed forever with nothing left pointing at them, so the address is brought
  // up to date first. Same repair the download path does - see lib/db/heal.ts.
  const file = await withFreshStorage(stored)

  // Our row first: it is the one the tab reads, so dropping it is what actually
  // removes the download from the shop. Everything after is tidying, and a
  // failure there must not leave the admin staring at a file they just deleted.
  await deleteFile(id)

  if (file.mediaId) {
    await prisma.media.delete({ where: { id: file.mediaId } }).catch(() => {
      // Already gone - someone deleted it from the library directly. Nothing to do.
    })
  }
  if (file.mediaKey && file.mediaProvider) {
    await deleteMedia(file.mediaProvider as MediaProviderType, file.mediaKey).catch((error: unknown) => {
      // The bytes outliving their row is a bill, not a bug the admin can act on.
      // Logged so it is visible, swallowed so the delete still reads as done.
      console.error(`[product-downloads-for-shop] could not delete blob ${file.mediaKey}:`, error)
    })
  }

  return NextResponse.json({ ok: true })
}
