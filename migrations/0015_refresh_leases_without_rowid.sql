-- One row written per lease taken and one per lease released, instead of three and one (issue #65).
--
-- D1 bills rows written, and an index entry counts as a row. In the 24 hours to 2026-12-24 06:00 UTC
-- the leases were 51.5% of the rows production wrote (1,092,029 of 2,119,375), more than the cached
-- data itself. Two b-trees came along with every row: the one behind a TEXT PRIMARY KEY on a rowid
-- table, and `idx_refresh_leases_expiry`, which no statement ever used.
--
-- The columns are the same, so the code before and after this migration runs on either layout: apply it
-- before or after a deploy. The statements go to D1 as one transaction, so a request sees one table or
-- the other, never neither.
--
-- Leases still running are copied, so a refresh in progress keeps its lock. The expired ones stay
-- behind: an expired lease and a missing one mean the same to `RefreshLockRepository.acquire`. They
-- are what a refresh cut short leaves (20,628 in production, the oldest from 2026-09-11).
--
-- To go back, run the same four statements with the table and the index of 0001_initial.sql.
CREATE TABLE refresh_leases_new (
  resource_key TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  acquired_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
) WITHOUT ROWID;
INSERT INTO refresh_leases_new (resource_key, owner, acquired_at, expires_at)
  SELECT resource_key, owner, acquired_at, expires_at FROM refresh_leases
  WHERE expires_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now');
DROP TABLE refresh_leases;
ALTER TABLE refresh_leases_new RENAME TO refresh_leases;
