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

CREATE TABLE IF NOT EXISTS workbench_media (
  mediaTaskId TEXT PRIMARY KEY, projectId TEXT NOT NULL, threadId TEXT NOT NULL,
  runId TEXT NOT NULL REFERENCES runs(run_id), toolCallId TEXT NOT NULL,
  ordinal INTEGER NOT NULL CHECK(ordinal >= 0), profileId TEXT NOT NULL,
  credentialRef TEXT NOT NULL, mediaModelId TEXT NOT NULL, adapter TEXT NOT NULL,
  requestRevision TEXT NOT NULL, approvedActionId TEXT NOT NULL, remoteTaskId TEXT,
  status TEXT NOT NULL CHECK(status IN ('approval','reserved','submitting','unknown','polling',
    'saving','done','failed','canceled','needs_auth')),
  heldMilli INTEGER NOT NULL CHECK(heldMilli BETWEEN 0 AND 9007199254740991),
  chargedMilli INTEGER CHECK(chargedMilli BETWEEN 0 AND 9007199254740991), localTaskId TEXT NOT NULL,
  UNIQUE(runId, toolCallId, ordinal), UNIQUE(runId, approvedActionId, ordinal)
) STRICT;
CREATE INDEX IF NOT EXISTS media_by_task ON workbench_media(credentialRef, projectId, threadId);
