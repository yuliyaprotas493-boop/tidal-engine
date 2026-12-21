---
name: Construction task
about: One outcome, one branch, one writer — sliced small with evidence
title: "task: "
labels: []
assignees: []
---

## Goal (what "done" looks like)

## Reference (image/doc paths to look at before building)

## Files you may touch (single-writer set)

## Files you must NOT touch

Shared integration files unless named integrator:
`experience/engine/src/app.rs`, `experience/engine/src/render/mod.rs`,
`experience/engine/src/lib.rs`, `experience/web/index.html`.
No research/data/report content, raw trajectories, keys, local paths.

## Branch

`task/<short-slug>` from current `main`

## Acceptance

- [ ] `bash experience/engine/build.sh` OK / Actions `build` green, wasm size pasted
- [ ] Visual change: before/after screenshots vs reference, item by item
- [ ] Changed files == allowed set
- [ ] Independent review verdict (reviewer != builder)

Full template: `docs/TASK_TEMPLATE.md`; workflow rules:
`docs/CLOUD_WORKFLOW.md`.
