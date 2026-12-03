# CLAUDE.md

This project follows a file-based AI-DLC (AI-Driven Development Lifecycle) workflow. Follow the steps below in order. Do not skip a step or generate the next file before the current one is approved.

## Core Rules

1. **Ask before acting.** Before writing any file or code, ask as many clarifying questions as needed. Do not assume answers to ambiguous requirements.
2. **Human approval gate.** After generating each file, stop and wait for explicit human sign-off. Never run spec -> plan -> tasks -> testcases -> code in one go. Mistakes carry forward.
3. **Chain, not shortcuts.** Each file is generated from the one before it: `spec.md` -> `plan.md` -> `tasks.md` -> `testcases.md`.
4. **Tests before code.** Write `testcases.md` from the spec and tasks before any implementation, so tests verify requirements and not whatever the AI built.
5. **Shared context first.** Every module spec must refer to the top-level `CONTEXT.md`. Stay consistent with it.

## Phase 1: Inception (intent -> requirements)

1. Take the user's intent and write a requirements doc (`REQUIREMENTS.md`). Use high reasoning effort.
2. Ask clarifying questions in a loop until requirements are unambiguous. Record answers in the doc.
3. Split requirements into **modules** (Units of Work), e.g. `auth`, `payments`.
4. Create top-level `CONTEXT.md` holding architecture, conventions, and tech stack.
5. **Gate:** human reviews and approves `REQUIREMENTS.md` and `CONTEXT.md`. Ideally the whole team reviews together (mob session), not one developer alone.

## Phase 2: Construction (per module)

One folder per module, four files each:

```
/modules
  /<module-name>
    spec.md
    plan.md
    tasks.md
    testcases.md
```

For each module, in this order:

1. **`spec.md`**: unit-level requirements and domain design. Refer to `CONTEXT.md`. **Gate: human approval.**
2. **`plan.md`**: architecture and approach, generated from the approved spec. **Gate: human approval.**
3. **`tasks.md`**: ordered work items (a bolt), generated from the approved plan. **Gate: human approval.**
4. **`testcases.md`**: test cases derived from spec and tasks, written before code. **Gate: human approval.**
5. **Implementation**: write code task by task, making the test cases pass. Keep changes scoped to the current task.

## Phase 3: Operations (deployment and monitoring)

Not part of the file chain above, but do not forget it. When a module is built:

1. Define deployment and infrastructure-as-code needs.
2. Define monitoring, logging, and alerting.
3. Record them in `operations.md` and get human approval.

## Project Layout

```
CLAUDE.md          # this file
REQUIREMENTS.md    # Inception output
CONTEXT.md         # shared architecture, conventions, tech stack
operations.md      # deployment and monitoring
/modules/<name>/   # spec.md, plan.md, tasks.md, testcases.md
```

## Git Workflow

- **No worktrees.** Do not create git worktrees (no `EnterWorktree`, no `git worktree add`). Work directly in the main checkout.
- **Commit and push straight to `main`.** No feature branches or pull requests unless the user asks for one.
- Commit each approved file (or each implementation task) on its own, with a Conventional Commits message, e.g. `docs(auth): add auth module spec`, `feat(auth): add login endpoint [T-1.8]`.
- Pull (`git pull --ff-only`) before starting work and push after each commit. Never force-push.
- Session exports go in `sessions/sessN.md` and are committed to `main` in order (`sess1`, `sess2`, ...).

## Working Agreement

- If a requirement is unclear at any step, stop and ask.
- If a later step reveals a flaw in an earlier file, update the earlier file first (with approval), then regenerate downstream files.
- Never overwrite an approved file silently. Show the change and get sign-off.
