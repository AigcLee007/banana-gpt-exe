# Video model availability

Wan 3.0 (`wan3.0-video-720p`) is offline as confirmed by the user on 2026-11-29. Its registry entry sets `unavailable: true`.

- New-task choices and the model comparison exclude unavailable models through the selectable-model helper.
- Existing Wan drafts/history reuse remain identifiable and show 已下线. Creation is disabled until the user chooses another model; the store also prevents new requests if called directly.
- History, media, adapter definitions, original model IDs and existing task polling are retained. No automatic model substitution or paid submission occurs.
- Other video models, existing hidden legacy models, pricing and reference limits retain their prior behavior.

Verified locally: selector and comparison omit Wan; a simulated saved Wan draft is blocked, and switching to MiniMax H3 enables creation. Seven related test files (248 tests) pass, including Wan adapter and history rendering checks. Production build passes. No deployment or release is included.

Final checks: `npm test` passed (115 files; 1848 passed, 3 skipped), `npm run build` passed, final `npx tsc -b` passed, and `git diff --check` passed. No real API generation was submitted for this visibility change.
