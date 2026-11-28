# Midjourney public reference URL fix

**Goal:** Resolve the upstream `400 invalid_reference_image` that explicitly rejects inline Base64 references despite the model documentation advertising them.

**Design:** Reuse the existing credentialless Uguu upload transport. Validate every reference before uploading, decode local raster data URLs into files (maximum 50 MiB each), then upload sequentially and submit only ordered public URLs. Keep configured gateway model IDs and endpoints. Retain local originals and upload afresh for new generations; resuming an existing remote task only polls.

**Failure handling:** Upload failures must occur before the submitting callback and must remain safely retryable. A lost creation response remains indeterminate and must still block blind resubmission.

**User notice:** The Midjourney composer explains that local references are uploaded to Uguu, publicly accessible for about three hours, and retained locally.

- [x] Add and run failing adapter tests for ordered URL-only generation, validation before upload, upload failures, fresh uploads and resume.
- [x] Implement local reference preparation in `src/lib/midjourneyImageApi.ts` using `src/lib/uguuUpload.ts`.
- [x] Add a failing gallery upload-error retry regression and align the phase handling with Agent behavior in `src/store.ts`.
- [x] Add the composer notice and document the transport in `README.md`.
- [x] Run focused tests, full suite, production build and review the final diff. Use mocked network responses; do not upload user images or submit paid generations during verification.

**Validation:** Adapter regression failed before implementation (Base64 reached generation without uploads), then focused adapter/uploader/composer tests passed (93 tests). Store tests passed (100). Full suite passed: 101 test files, 1564 tests passed, 3 skipped. `npm run build` succeeded. Independent review found no actionable issues. Live user-image upload and paid image generation were not performed.
