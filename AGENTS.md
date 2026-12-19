# Checkout Snitch: instructions for coding agents

Read `README.md` first. Before a commit: `npm run typecheck && npm run lint && npm test`, and
`npm run e2e` when the manifest, `src/background.ts`, `src/stop-rules.ts` or a page changes.

- Strict TypeScript, Biome, `.ts` suffixes on relative imports. Names say what the thing is; a doc
  comment on every module, class, function and exported constant.
- Test first under `tests/` with vitest. Never weaken a test to make it pass.
- Readers (`src/readers/`), `src/receipt.ts`, `src/past-receipts.ts` and `src/stop-rules.ts` are
  pure: no `chrome` calls, no DOM. A new network is one reader, one entry in `src/networks.ts` and
  its tests.
- Chrome skips a regular-expression rule that compiles past 2 KB; keep `COLLECTION_PATH_REGEX`
  to the shared hosts only and prefer `requestDomains`.
- The order-page note is drawn by a function `chrome.scripting` serializes: it may use nothing
  from outside itself. Build DOM node by node, never from HTML strings.
- Nothing leaves the browser: no `fetch` of our own, no remote code, no analytics. A new permission
  needs the owner's say and a line in the store listing.
- Never claim a purchase was kept private: say what the browser sent or was stopped from sending.
- Wording follows the family's brand guide: "your browser", one-line popup instructions, no
  exclamation marks, no "AI", "powerful", "seamless" or "simply".
- Conventional Commits. Work on a branch and open a pull request; never push to `main`.
