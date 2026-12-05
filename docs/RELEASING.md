# Preparing a release

M.I.R.A.N.D.A. has no published release yet. The `0.18.0` value is an unreleased source baseline, not a tag or an installable build. This document records the checks to complete when the maintainer chooses to make a release; it does not authorize one.

## Before tagging

1. Confirm the intended version and supported Windows/runtime combinations.
2. Update `package.json`, the root package entry in `package-lock.json`, and `CHANGELOG.md` together.
3. Build and exercise both interfaces on a clean Windows setup. Run the documented speech and wake checks for any behavior being claimed; report missing hardware/model-dependent evidence.
4. Review the complete diff for credentials, local data, recordings, machine-specific paths, downloaded weights, and generated build output.
5. Check third-party package and model terms for any newly bundled or redistributed material.
6. Update README status and known limitations so they describe the build that will actually be released.

## Publish

Only after the maintainer explicitly approves a release should a version tag or GitHub Release be created. A release should include concise notes, the verified source commit, and only artifacts whose provenance and redistribution terms are clear. No release workflow currently builds, signs, uploads, or publishes binaries.
