# Nano Banana Pro catalog pilot

**Goal** — Route and price the four Nano Banana Pro lines from one versioned catalog in both Gallery and Agent.

**Scope** — Keep the existing client selection IDs. Publish the bundled catalog at `/image-line-catalog.json` and let the web and desktop clients load a validated copy before initializing the model registry. Keep the last valid copy and the bundled catalog as fallbacks. New API continues to own channel credentials and settlement. Stable uses the documented Visionary JSON Images protocol and passes the aspect ratio as `size` and the tier as `resolution`.

- [x] Update `src/lib/api.test.ts`, `src/lib/imageModelSelection.test.ts` and `src/components/ImageModelPicker.test.tsx` for the four line labels, size mappings, prices and Images payloads. Run the changed suites and confirm the old configuration fails.
- [x] Add the catalog and its validation in `src/lib/imageLineCatalog.json` and `src/lib/imageLineCatalog.ts`. In `src/lib/bananaModels.ts`, build the four entries from this data, preserve old aliases and resolve model IDs and credits by size. Use the shared resolver and both JSON Images payloads in `src/lib/openaiCompatibleImageApi.ts`.
- [x] Test invalid catalogs and offline fallback in `src/lib/imageLineCatalog.test.ts`. Wire initialization in `src/main.tsx`, emit the catalog in `vite.config.ts`, and serve it separately in `deploy/nginx.conf` so it can be updated between app builds.
- [x] Run the focused tests, full suite, production build and `git diff --check`. Check that a production preview serves the catalog and application entry over HTTP.
