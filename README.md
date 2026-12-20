# Smart ResCafe builds

Public build repository. It holds one workflow and the release assets it produces.
The source lives in the private repository `Omarmohammed05/Smartrescafe` and is
checked out with a token stored here as the secret `SMARTRESCAFE_TOKEN`
(fine-grained, read-only on that repository's contents).

Run it from Actions -> release -> Run workflow, or dispatch `branch-build` with a
`ref` in the payload. A push to this repository's main also builds and publishes.

## Builds

- 2026-12-20: rebuild after the source moved to 0.1.1 (licence relay client, vendor key for the deployed relay).
- 2026-12-20: rebuild 0.1.1 after the Windows path fix in tests/run.mjs.
- 2026-12-20: rebuild 0.1.1 after the green-run exit fix in tests/run.mjs.
