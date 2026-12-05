# M.I.R.A.N.D.A. repository guide

- This is a Windows-first Electron and Python desktop application. The current source baseline is 0.18.0 and is not a released build.
- `ui/` owns renderer interactions; `desktop/` owns Electron windows and the preload boundary; `backend/` owns Python workers; `scripts/` owns Windows setup and test entry points.
- Read `README.md`, the relevant files under `docs/`, and nearby code before changing a feature. Keep downloaded model weights, credentials, user recordings, and runtime data out of commits.
- Run `npm.cmd run check` and `npm.cmd run build` for source/UI changes. Python-only changes should also pass `python -m compileall -q backend scripts`; model-dependent tests require their documented local setup.
- After every coding task, restart Miranda before reporting completion, including documentation-only changes.
- Rebuild first when code or UI assets changed. Preserve the current launch mode: use `npm.cmd start` for the standard console or `npm.cmd run glass` for glass mode.
- Launch Electron detached from the command runner so a shell timeout cannot terminate it, then verify the Miranda process is running.
