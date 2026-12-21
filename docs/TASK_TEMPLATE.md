# Task template — slice small, one writer, evidence attached

Copy this for every construction task. One task = one outcome = one
branch = one fresh session. If a task needs two outcomes, split it.

---

## Task: <one-line outcome>

**Goal (what "done" looks like, in one or two sentences):**
<e.g. "M02 white-fronted goose plays Flap/Glide/Turn skinning animation
in the replay scene; static bind pose is no longer what renders.">

**Reference (look before building):**
- Reference image / doc paths: <e.g. docs/ART_DIRECTION.md, references/01-Finland.png>
- Existing code to reuse: <module paths; reuse before rewriting>

**Files you may touch (single-writer set — nothing outside this list):**
- <path 1>
- <path 2>

**Files you must NOT touch:**
- Shared integration files unless you are the named integrator:
  `experience/engine/src/app.rs`, `experience/engine/src/render/mod.rs`,
  `experience/engine/src/lib.rs`, `experience/web/index.html`
- Anything under research/data/report territory; no raw trajectories,
  no keys, no machine-local paths — in code, assets or wasm.

**Branch:** `task/<short-slug>` from current `main`. No direct commits
to `main`, no force-push.

**Acceptance (all required before claiming done):**
1. `bash experience/engine/build.sh` succeeds (or Actions run on the PR
   is green) — paste the build tail with measured wasm size.
2. Visual change ⇒ before/after screenshots from the real page at the
   agreed camera, compared against the reference image item by item:
   what matches, what does not, honestly.
3. Changed-file list matches the allowed set above.
4. Independent review verdict recorded on the PR (reviewer ≠ builder);
   a rejection must state what is wrong and how to fix it.

**Forbidden shortcuts:**
- No claiming success without build evidence; no synthetic screenshots.
- No inventing data where measurements are missing — mark gaps as gaps.
- No silent scope growth: new scenes/assets/interfaces need a new task.

**Handover (fill when stopping, done or not):**
- State: <done / partial / blocked + exact blocker>
- Evidence: <Actions run link, screenshot paths, commit SHA>
- Next step: <the single next action, and who owns it>
