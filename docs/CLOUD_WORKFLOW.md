# Cloud workflow — construction moved off the local machine

Decided 2026-12-21: this public repository is the single source of truth.
Code is written and built in the cloud (GitHub Codespaces + Actions);
the local machine only reviews screenshots and accepts results.

## Where work happens

| Place | Role |
|---|---|
| This repo (`main`) | Only truth. If it is not pushed here, it does not exist. |
| Codespaces (4 cores / 8 GB) | Writing code and building. Environment is locked by `.devcontainer/` (Rust + `wasm32-unknown-unknown` + wasm-bindgen 0.2.130 + binaryen). |
| GitHub Actions (`.github/workflows/build.yml`) | Acceptance gate. Clean-runner WASM build, secret/local-path scan, 3 MB wasm budget, web artifact upload. |
| Local machine | Screenshot review and final acceptance only. No parallel construction. |

Build in the cloud:

```bash
bash experience/engine/build.sh
```

`build.sh` is the Linux equivalent of `experience/engine/build.ps1`
(same wasm-bindgen version pin, same wasm-opt-on-bindgen-output rule).
Serve `experience/web/` with any static server to view the result;
WebGPU rendering still needs a real Chrome for visual checks.

## Branch and single-writer rules

These rules exist because parallel writers overwrote each other before
(`app.rs` / `render/mod.rs` clobbered by concurrent streams). They are
not bureaucracy; each one maps to a real incident.

1. **One writer per file set.** Every task declares the exact files it
   may touch (see `docs/TASK_TEMPLATE.md`). Two live tasks must have
   disjoint file sets. Shared integration files — `experience/engine/src/app.rs`,
   `experience/engine/src/render/mod.rs`, `experience/engine/src/lib.rs`,
   `experience/web/index.html` — have exactly **one integrator** at a
   time; everyone else delivers modules/assets and the integrator wires
   them in.
2. **One branch per task.** Branch from current `main`, named
   `task/<short-slug>`. Never commit construction work directly to
   `main` from multiple streams; land through a pull request so the
   Actions gate runs before merge.
3. **Small tasks, fresh context.** One task = one outcome = one fresh
   conversation/session. Do not carry a giant history into the next
   task; hand over goal, file paths, acceptance checks and forbidden
   items only (template below). This is also the token-cost rule.
4. **Evidence before "done".** A task is done only with: Actions run
   green (or local cloud build log), before/after screenshots for any
   visual change, and the list of files changed. "Code written" is not
   done. A red Actions run is not done, whatever was claimed locally.
5. **Independent review.** The reviewer is never the builder of the
   same change. Review verdict (pass / conditional / reject with fix
   method) is recorded on the PR before merge.
6. **No private data, ever.** Research data, raw trajectories, reports,
   keys and machine-local paths never enter this repository — not in
   code, not in wasm, not in CI. The Actions scan enforces the common
   patterns; the rule is broader than the scan. Secrets live only in
   Codespaces/Actions Secrets.
7. **Stale branch = rebase or drop.** If `main` moved under a task,
   rebase onto current `main` and re-run the gate before merging.
   Never force-push `main`. Never merge a branch whose base nobody can
   identify.

## Roles

- **Bulk / coarse work** (asset batches, scene props, repetitive
  geometry): cheap high-volume models, many parallel branches with
  disjoint file sets.
- **Integration** (shared files, interface changes): one named
  integrator per round.
- **Key review** (architecture, interface contracts, final visual
  judgement): strongest available model, short fresh sessions, low
  thinking tier unless the problem is genuinely hard.
- **Acceptance**: repository owner reviews screenshots from the real
  entry point. Engineering checks never substitute for that.

## Token and cost discipline

- Fresh session per task; paste the task template, not the history.
- Stable instructions first, changing details last (prompt-cache hits).
- Search commands that may legitimately find nothing must not be
  treated as failures (append the shell's success no-op where needed).
- If a session's context grows huge, stop, write a short handover
  (state, files, next step) into the task/PR, and start fresh.
