-- Downloads get a category: what kind of document each one is (lib/categories.ts).
--
-- Plain text with a default rather than an enum, so adding a category later is a
-- code change and never a migration. Every file uploaded before this existed is
-- "general" - the owner marks the instructions among them by hand, because
-- guessing at a live shop's existing files and getting it wrong would email the
-- wrong document to a customer.
--
-- Idempotent, and 001 carries the same column for fresh installs, so a fresh
-- install running both is harmless.
ALTER TABLE "pdl_files" ADD COLUMN IF NOT EXISTS "category" TEXT NOT NULL DEFAULT 'general';

-- The order-completed email asks "which of these products have instructions",
-- product by product, so the lookup it makes is (product, category).
CREATE INDEX IF NOT EXISTS "pdl_files_product_category_idx" ON "pdl_files" ("product_id", "category");
