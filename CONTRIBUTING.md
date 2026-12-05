# Contributing

M.I.R.A.N.D.A. is a personally maintained, pre-release project. The repository is public, but outside contributions are not currently promised or guaranteed to be accepted or supported.

Before starting a substantial change, open an issue to check that it fits the current direction. Keep proposals focused and describe the user-visible behavior, affected areas, and how you verified them. Do not include API keys, private transcripts, microphone recordings, or other personal data in issues or pull requests.

## Local checks

Use Windows for changes involving Electron, audio devices, native composition, or PowerShell setup scripts.

```powershell
npm.cmd ci
npm.cmd run check
npm.cmd run build
python -m compileall -q backend scripts
```

Speech and wake integration tests require the local dependencies and model assets described in `README.md` and the relevant `docs/` pages. Report any check you could not run; do not present an unrun check as passing.

## Change expectations

- Keep the current implemented behavior distinct from future requirements in `PRD.md`.
- Preserve the local-first default and be explicit when a change sends content to a remote service.
- Do not commit downloaded model weights, generated audio, local environment files, secrets, or runtime data.
- When adding or changing a model, provider, or externally sourced asset, document its source and applicable terms.
- Update `CHANGELOG.md` under **Unreleased** for user-visible changes.
- Use a clear commit subject; Conventional Commit prefixes such as `feat:`, `fix:`, `docs:`, and `chore:` are welcome.

## Pull requests

Include the motivation, a concise summary, the checks actually run, and screenshots for visible UI changes where practical. Keep unrelated formatting or generated output out of the diff.
