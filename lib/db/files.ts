import { prisma } from '@/lib/db/prisma'
import type { PdlCategory } from '@/modules/product-downloads-for-shop/lib/categories'
import type { PdlFile, PdlVariationChoice } from '@/modules/product-downloads-for-shop/lib/types'

// Queries for pdl_files. Raw SQL throughout: module tables are created by this
// module's own migrations and have no Prisma model, which is how every module
// here talks to its own schema.

type FileRow = {
  id: string
  productId: string
  name: string
  filename: string
  mimeType: string
  size: number
  position: number
  category: string
  variantProductIds: string[]
}

// The storage columns, needed only by the download and delete paths. Kept off
// PdlFile so they cannot be handed to a component by accident.
export type PdlStoredFile = FileRow & {
  url: string
  mediaProvider: string | null
  mediaKey: string | null
  mediaId: string | null
}

/** Every download attached to a product, in the order the site owner arranged. */
export async function getFilesForProduct(productId: string): Promise<PdlFile[]> {
  return prisma.$queryRaw<PdlFile[]>`
    SELECT "id", "product_id" AS "productId", "name", "filename",
           "mime_type" AS "mimeType", "size", "position", "category", "variant_product_ids" AS "variantProductIds"
    FROM "pdl_files"
    WHERE "product_id" = ${productId}
    ORDER BY "position", "created_at"
  `
}

/** One file with everything the server needs to fetch or delete its bytes. */
export async function getStoredFileById(id: string): Promise<PdlStoredFile | null> {
  const rows = await prisma.$queryRaw<PdlStoredFile[]>`
    SELECT "id", "product_id" AS "productId", "name", "filename",
           "mime_type" AS "mimeType", "size", "position", "category", "variant_product_ids" AS "variantProductIds", "url",
           "media_provider" AS "mediaProvider", "media_key" AS "mediaKey", "media_id" AS "mediaId"
    FROM "pdl_files"
    WHERE "id" = ${id}
  `
  return rows[0] ?? null
}

export async function createFile(input: {
  productId: string
  name: string
  filename: string
  url: string
  mediaProvider: string | null
  mediaKey: string | null
  mediaId: string | null
  mimeType: string
  size: number
  category: PdlCategory
}): Promise<PdlFile> {
  // Position appends within the product, so a second manual lands after the
  // first rather than fighting it for the top of the list.
  const rows = await prisma.$queryRaw<PdlFile[]>`
    INSERT INTO "pdl_files" ("product_id", "name", "filename", "url", "media_provider", "media_key", "media_id", "mime_type", "size", "category", "position")
    VALUES (
      ${input.productId}, ${input.name}, ${input.filename}, ${input.url},
      ${input.mediaProvider}, ${input.mediaKey}, ${input.mediaId}, ${input.mimeType}, ${input.size}, ${input.category},
      COALESCE((SELECT MAX("position") + 1 FROM "pdl_files" WHERE "product_id" = ${input.productId}), 0)
    )
    RETURNING "id", "product_id" AS "productId", "name", "filename",
              "mime_type" AS "mimeType", "size", "position", "category", "variant_product_ids" AS "variantProductIds"
  `
  const row = rows[0]
  if (!row) throw new Error('Failed to create download row')
  return row
}

/**
 * Change what a download is called, what kind of document it is, and which of
 * the listing's variations it is for - the only things about a stored file that
 * can be edited. Any may be left out; whatever is given is written in one
 * statement.
 */
export async function updateFile(
  id: string,
  changes: { name?: string; category?: PdlCategory; variantProductIds?: string[] },
): Promise<PdlFile | null> {
  const rows = await prisma.$queryRaw<PdlFile[]>`
    UPDATE "pdl_files"
    SET "name" = COALESCE(${changes.name ?? null}, "name"),
        "category" = COALESCE(${changes.category ?? null}, "category"),
        "variant_product_ids" = COALESCE(${changes.variantProductIds ?? null}::text[], "variant_product_ids")
    WHERE "id" = ${id}
    RETURNING "id", "product_id" AS "productId", "name", "filename",
              "mime_type" AS "mimeType", "size", "position", "category", "variant_product_ids" AS "variantProductIds"
  `
  return rows[0] ?? null
}

/**
 * The given categories' files across a set of products, each product's in the
 * order its owner arranged them. One query for the whole order rather than one
 * per line, because the order-completed email asks this for every product in a
 * basket. Carries the storage columns: the caller reads the bytes.
 */
export async function getStoredFilesForProducts(productIds: string[], categories: readonly PdlCategory[]): Promise<PdlStoredFile[]> {
  if (productIds.length === 0 || categories.length === 0) return []
  return prisma.$queryRaw<PdlStoredFile[]>`
    SELECT "id", "product_id" AS "productId", "name", "filename",
           "mime_type" AS "mimeType", "size", "position", "category", "variant_product_ids" AS "variantProductIds", "url",
           "media_provider" AS "mediaProvider", "media_key" AS "mediaKey", "media_id" AS "mediaId"
    FROM "pdl_files"
    WHERE "product_id" = ANY(${productIds}::text[]) AND "category" = ANY(${[...categories]}::text[])
    ORDER BY "product_id", "position", "created_at"
  `
}

export async function deleteFile(id: string): Promise<void> {
  await prisma.$executeRaw`DELETE FROM "pdl_files" WHERE "id" = ${id}`
}

/**
 * Reorder a product's downloads to the given id order. A site owner puts the
 * assembly instructions above the guarantee card because that is the order they
 * want them read in, so the arrangement is theirs, not the upload date's.
 *
 * Scoped to the product in the WHERE clause rather than trusting the ids: without
 * it, posting another product's id would renumber that product's list from here.
 */
export async function reorderFiles(productId: string, ids: string[]): Promise<void> {
  if (ids.length === 0) return
  await prisma.$transaction(
    ids.map((id, index) =>
      prisma.$executeRaw`UPDATE "pdl_files" SET "position" = ${index} WHERE "id" = ${id} AND "product_id" = ${productId}`,
    ),
  )
}

/**
 * A listing's variations, each by its own product id with its option values
 * in words - what the editor offers when an owner says which variations a file
 * is for.
 *
 * Read straight off the variations module's tables, which this module does not
 * depend on: a shop without that module, or a product with no variations, gets
 * an empty list and the editor shows no variation control at all. Only "the
 * table is not there" is swallowed; anything else is a real fault and throws.
 */
export async function getVariationChoices(productId: string): Promise<PdlVariationChoice[]> {
  try {
    return await prisma.$queryRaw<PdlVariationChoice[]>`
      SELECT v."child_product_id" AS "id",
             COALESCE(
               NULLIF(string_agg(ov."label", ', ' ORDER BY o."position", ov."position"), ''),
               MAX(p."name"),
               v."child_product_id"
             ) AS "label"
      FROM "svr_variants" v
      LEFT JOIN "svr_variant_values" vv ON vv."variant_id" = v."id"
      LEFT JOIN "svr_option_values" ov ON ov."id" = vv."option_value_id"
      LEFT JOIN "svr_options" o ON o."id" = ov."option_id"
      LEFT JOIN "shp_products" p ON p."id" = v."child_product_id"
      WHERE v."product_id" = ${productId}
      GROUP BY v."child_product_id"
      ORDER BY "label"
    `
  } catch (err) {
    if (/relation "[^"]+" does not exist/.test(String((err as { meta?: { message?: string } })?.meta?.message ?? err))) return []
    throw err
  }
}
