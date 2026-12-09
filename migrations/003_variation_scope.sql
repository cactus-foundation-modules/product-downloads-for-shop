-- A download can belong to some of a listing's variations rather than all of
-- them: the instructions for the 1800mm desk are not the 1200mm's.
--
-- The file still lives on the listing the owner edits (product_id stays the
-- parent); this is the list of that listing's variations it is for, by their
-- own product ids. Empty means the whole listing, which is every file uploaded
-- before this existed.
--
-- Idempotent, and 001 carries the same column for fresh installs.
ALTER TABLE "pdl_files" ADD COLUMN IF NOT EXISTS "variant_product_ids" TEXT[] NOT NULL DEFAULT '{}';
