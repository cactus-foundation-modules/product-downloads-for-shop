import { downloadMedia } from '@/lib/media/upload'
import { escapeHtml } from '@/lib/email/blocks'
import type { EmailAttachment } from '@/lib/email/index'
import type { MediaProviderType } from '@prisma/client'
import { getStoredFilesForProducts } from '@/modules/product-downloads-for-shop/lib/db/files'
import { withFreshStorage } from '@/modules/product-downloads-for-shop/lib/db/heal'
import { downloadFilename } from '@/modules/product-downloads-for-shop/lib/download-name'
import { PDL_INSTRUCTIONS_CATEGORY } from '@/modules/product-downloads-for-shop/lib/categories'
import type {
  OrderEmailAttachmentsContribution,
  OrderEmailAttachmentsRequest,
} from '@/modules/shop/lib/order-email-attachments'

// This module's answer to shop's `shop.order-email-attachments` point: every
// download marked Instructions on a product the customer bought rides along
// with their "Order completed" email.
//
// The completion email is the one a customer files rather than skims - shop
// already puts the invoice on it for the same reason - and it lands when the
// goods do, which is exactly when somebody is kneeling on the floor wondering
// which bolt is "C".
//
// Fills three merge values the owner can word their email around: hasInstructions
// and its opposite number hasNoInstructions (the template engine has no "else"),
// and instructionsList, the names of what is attached. Shop gives all three a
// resting value, so an email with nothing to attach reads as it always did.

/**
 * The most this will attach to one email, all files together. Mail providers
 * cap a whole message somewhere around 10-25 MB once encoded, and base64 adds a
 * third; a customer whose order email bounces for being too heavy gets neither
 * the instructions nor the news that their order is complete. Files past the
 * ceiling are left off - they are still on the product page - rather than
 * risking the message.
 */
const MAX_TOTAL_BYTES = 10 * 1024 * 1024

export async function productDownloadsOrderEmailAttachments(
  request: OrderEmailAttachmentsRequest,
): Promise<OrderEmailAttachmentsContribution | null> {
  if (request.trigger !== 'STATUS_COMPLETED') return null

  const files = await getStoredFilesForProducts(request.productIds, PDL_INSTRUCTIONS_CATEGORY)
  if (files.length === 0) return null

  const attachments: EmailAttachment[] = []
  const names: string[] = []
  // A parent and its variation, or two lines of the same product, would
  // otherwise send the same manual twice; so would two products sharing an
  // identically named sheet, which is the same document as far as the customer
  // can tell.
  const seenFilenames = new Set<string>()
  let total = 0

  for (const stored of files) {
    const filename = downloadFilename(stored.name, stored.filename)
    if (seenFilenames.has(filename.toLowerCase())) continue

    // A stale key would make this read nothing, so the address is brought up to
    // date first - the same repair the public download route does.
    const file = await withFreshStorage(stored)

    let bytes: Buffer
    try {
      bytes = await downloadMedia(file.mediaProvider as MediaProviderType, file.mediaKey ?? '', file.url)
    } catch (err) {
      // One missing file costs that file, not the others and not the email.
      console.error(`[product-downloads-for-shop] could not read ${file.mediaKey ?? file.url} for order ${request.orderNumber}:`, err)
      continue
    }

    if (total + bytes.length > MAX_TOTAL_BYTES) {
      console.warn(
        `[product-downloads-for-shop] left "${filename}" off order ${request.orderNumber}'s email - it would take the attachments past ${MAX_TOTAL_BYTES} bytes`,
      )
      continue
    }

    total += bytes.length
    seenFilenames.add(filename.toLowerCase())
    attachments.push({ filename, content: bytes, contentType: file.mimeType })
    names.push(stored.name)
  }

  if (attachments.length === 0) return null

  return {
    attachments,
    vars: {
      hasInstructions: 'true',
      hasNoInstructions: 'false',
      // Raw markup on the template (rawTags), so every name is escaped here: a
      // download's name is typed by a person.
      instructionsList: `<ul>${names.map((n) => `<li>${escapeHtml(n)}</li>`).join('')}</ul>`,
    },
  }
}
