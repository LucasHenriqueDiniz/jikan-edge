-- One row less written per refresh (issue #66). D1 bills an index entry as a row, `expires_at` changes on
-- every refresh, and the only reader of this index was the retention cron: in the 24 hours to 2026-12-25
-- 14:00 UTC it was some 376,000 of the 1,871,114 rows production wrote.
--
-- Apply it after the deploy of the code that walks the table instead (`RetentionRepository.prunePage`). The
-- code before it runs without the index too, but reads the whole table every ten minutes to sort it.
--
-- To go back to that code, create the index again first. It writes one row per cache entry:
--   CREATE INDEX idx_cache_entries_expiry ON cache_entries(expires_at);
DROP INDEX IF EXISTS idx_cache_entries_expiry;
