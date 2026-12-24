-- Additive extension of the v1 runtime journal. Media bytes stay in IndexedDB.
CREATE TABLE IF NOT EXISTS project_assets (
  project_id TEXT NOT NULL, asset_id TEXT NOT NULL, profile_id TEXT NOT NULL,
  thread_id TEXT NOT NULL, output_index INTEGER NOT NULL CHECK(output_index >= 0),
  storage TEXT NOT NULL CHECK(storage IN ('images','media')), storage_id TEXT NOT NULL,
  mime TEXT NOT NULL, width INTEGER NOT NULL, height INTEGER NOT NULL,
  duration_ms INTEGER, cover_id TEXT, removed_at INTEGER,
  PRIMARY KEY(project_id, asset_id)
) STRICT;
CREATE INDEX IF NOT EXISTS project_assets_source ON project_assets(storage, storage_id);
