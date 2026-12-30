# Neon Drift
Synthwave endless racing game. TypeScript + Three.js + Vite.
Deployed to Vercel as a static site. Part of OleyArcade.

## Architecture
- src/game/ — pure TypeScript, ZERO three.js imports, Node-testable
- src/rendering/ — three.js layer, reads game state, never mutates it
- src/audio/ — Web Audio API, synthesized only, no audio files
Loop: input -> game.update() -> render -> repeat.

## Hard rules
- NEVER import 'three' anywhere under src/game/
- ALL tuning constants in utils/constants.ts — no magic numbers
- No external art assets — geometry is procedural
- No external audio files — sound is synthesized
- Mobile required: touch controls at parity with keyboard
- Palette: #ff00ff magenta, #00ffff cyan, #1a0033 deep purple,
  #ff6600 accent
- `npm run build` must pass before any PR
- Node pinned to 24.x (engines + .nvmrc)

## Testing
Vitest on the pure src/game/ layer. Vitest runs `src/**/*.test.ts`. A new test goes in an existing `__tests__` folder under src/game, src/net, src/rendering, src/state, src/ui, src/utils or src/zen.
No WebGL tests needed — game logic is pure.

## Playing the game
`npm run play` plays the built game in a real browser (a classic run by touch, the daily
slalom by keyboard, a zen drive) and writes what it saw to `play-report/`: `report.json`
and pictures. It goes on until the player has seen the second world, and takes two to
four minutes. Run it when a change touches how the game looks or plays, and look at the
pictures. `play.yml` runs the same on GitHub for every change to the game, and the fleet
can start it there at any time. It is not a required check, but a Dependabot update
waits for it. The scene is drawn in software there, so its frame times say nothing about
how smooth the game is.

## Deployment
Vercel auto-deploys on merge to main. Framework preset: Vite.
The production build writes `sw.js`, which keeps a playable copy of the game on the device.
An online visit loads the newest page when the server responds, and the stored copy changes once the game has been closed.
The game is a static client app with one server route, `api/signal.ts`, used only to connect a 2P RACE. It carries no game data. Its Redis URL and token come from `process.env` (`KV_REST_API_URL`/`KV_REST_API_TOKEN` or `UPSTASH_REDIS_REST_URL`/`UPSTASH_REDIS_REST_TOKEN`) and are never committed.

## PR workflow
Branch from latest main, PR, never commit to main directly. The **Remudero fleet**
builds the tasks in `plan/tasks.d/`, reviews every pull request and merges it when
the required checks pass: `Lint`, `Test`, `Build`, `Playwright smoke` and
`remudero-review`. A pull request needs an `Acceptance:` block (claim and proof)
and a `Remudero-Task:` line, or that review cannot pass.

The Claude review only comments. The fleet cannot push `.github/workflows/` files,
so a person or a session opens those PRs. Dependabot's minor and patch updates
merge themselves once every check passes. The fleet decides on a major one and on any
update of a package that ships in the game (`three`, `@upstash/redis`).
Held-back deps live in `.github/dependabot.yml` — currently `typescript`
majors (see the lessons below).

When a check fails on `main`, `main-health.yml` opens one issue for that workflow, and the
next run that passes closes it. Add a new scheduled workflow to its list.

The Claude review's prompt lives in `.github/claude-review/prompt.md`, and the
workflow always reads it from `main`, so a change applies to reviews that run
after it merges. The review does not run on a PR that changes only
`claude-review.yml`, and it fails on one that changes that file with others,
because claude-code-action refuses an edited workflow. It is not a required check.

## Lessons from 2026-07-02
- `npm install` rewrites `package-lock.json` on this toolchain (strips `libc`
  fields from optional deps). Run `git checkout -- package-lock.json` before
  committing unless you actually changed dependencies — keep the diff focused.
  **Correction (2026-08-05):** this is not a property of npm, it is a Node version
  mismatch. The repo pins Node 24 (`.nvmrc`, `engines`) but the dev machine's only
  Node is Homebrew `node@22`, and there is no nvm/fnm/volta installed. Under Node 22
  `npm install` does more than strip `libc` — it **drops whole optional-dep subtrees**
  (observed: `@emnapi/*`, `@napi-rs/wasm-runtime`, `@rolldown/binding-wasm32-wasi`,
  `@tybys/wasm-util`, `tslib` removed together), which the old "re-insert `libc` by
  hand" workaround does not catch. When you must regenerate the lockfile, fetch the
  pinned Node first and prepend it to `PATH`:
  ```
  curl -sL https://nodejs.org/dist/v24.19.0/node-v24.19.0-darwin-arm64.tar.gz | tar -xz
  export PATH="$PWD/node-v24.19.0-darwin-arm64/bin:$PATH"
  ```
  The diff then comes out version-only. Verify with
  `git diff package-lock.json | grep -c '^-\s*"libc"'` == 0, and cross-check the
  shape against Dependabot's own lockfile on the branch — Dependabot runs Node 24,
  so matching it confirms a removal is a real upstream change rather than churn.
  *(from #192/#195/#196; corrected in #224)*
- Visual baselines (`e2e/visual.spec.ts`) are per-OS: `-linux` is the source of truth,
  `-darwin` is gitignored, so you can't author the real baseline locally. The tolerance
  is `maxDiffPixelRatio: 0.001`, so a new row or a moved button fails. The smoke runs on
  every PR that changes the game. When it fails on a screen you changed on purpose, take
  `<name>-actual.png` from that run's `playwright-report` artifact, look at it, and commit
  it as `e2e/visual.spec.ts-snapshots/<name>-chromium-linux.png` in the same PR.
  *(from #305: #300 added a setting without this, and the nightly run on main went red)*
  **Correction (2026-07-30):** this lesson used to claim the `-linux`
  baselines were committed and regenerated on CI. They were NOT — zero `-linux` files
  were ever tracked (the only tracked snapshot was a stray `boot-chromium-darwin.png`),
  because the e2e failure artifact uploaded only `playwright-report/` and never the
  written PNGs, so the "commit those" step was impossible. Every screenshot spec had
  therefore been failing on CI with "A snapshot doesn't exist" — the 0.1-tolerance
  reasoning never applied on CI at all, since no comparison ever happened. Regenerate
  via the `Visual baselines (regenerate)` workflow.
  *(from #194/#195/#196/#200; corrected in #215)*
- The Zen layer (`src/zen/`) is rendering-coupled, not pure like `src/game/`. Warp/
  teleport orchestration (`ZenSession` over a `WebGLRenderer`) is NOT headless-
  testable. Test the pure sub-modules (`ZenTunnelPayoff`, `ZenCavernLayout`,
  `ZenHeight`, …) + structural guarantees (`readonly` fields, removed methods);
  the L3 soak covers the wiring. Don't try to unit-test `ZenSession` in jsdom.
  *(from #197 — the tunnel-warp fix was verified via pure tests + a readonly seed)*
- The L3 validation soak (`e2e/validation.spec.ts`, `npm run e2e:validation`,
  weekly/`workflow_dispatch` only, `--workers=1`) drives a real-time closed-loop
  autopilot on wall-clock budgets. A soak failure can be environment/timing-
  dependent (it fails at different phases on different machines). Reproduce and
  characterize whether it's deterministic-red or flaky BEFORE concluding a real
  regression — intermittent-red usually means autopilot/budget, not the game.
  *(from #198/#199 — the "tunnel canary" red was pre-existing + partly non-deterministic)*
- The validation Playwright config's `testMatch` only picks up `validation.spec.ts`.
  Throwaway/diagnostic e2e specs must run under the DEFAULT config
  (`npx playwright test <file>`), not `--config playwright.validation.config.ts`
  (which reports "No tests found" for anything else).
  *(from #198/#199 — a diagnostic spec silently matched nothing under the validation config)*
- To exercise the touch UI in e2e (SLOW-MO / GAS-BRAKE / touch hint copy), use a
  `{ hasTouch: true, isMobile: true }` Playwright context — the game computes
  `isTouch` ONCE at page load via `matchMedia('(pointer:coarse)') || 'ontouchstart'
  in window` — and assert the touch controls actually RENDER; don't assume the
  flag flipped from the context alone.
  *(from #193 — the touch-capture variant had to prove the controls appeared)*
- The Zen tunnel payoff warp (`inTunnelSpace`) only fires when the car descends
  ALONG the bent tunnel centreline so `along` crosses 0 on consecutive in-corridor
  frames (`ZenTunnelPayoff.passedDeepPoint`). A straight-line drive leaves the ~32u
  corridor and never warps. Any autopilot/test driving a tunnel must bend-follow the
  computed centreline (`tunnelCentreline` from `tunnelBendShape`).
  *(from #199 — two straight-line strategies descended but never warped; bend-following did)*
- Bot identities are spelled DIFFERENTLY depending on where you read them, and
  every mismatch fails silently. The webhook payload
  (`github.event.pull_request.user.login`) says `dependabot[bot]`; `gh pr view
  --json author` says `app/dependabot`. The workflows here match the first. A wrong string fails CLOSED and
  blocks every bump with no error anywhere. Verify against a real PR before
  trusting a spelling. Two related traps in the same wiring: a `workflow_run`
  whose only job was SKIPPED still reports `conclusion == 'success'` (so gate on
  the named JOB's conclusion, not the run's), and the review loop-brake must NOT
  match the bare `claude` login — local Claude Code commits are authored
  `Claude <noreply@anthropic.com>`, which resolves to the ordinary `claude` user,
  a different account from `claude[bot]`. Most hand-written work here carries that
  authorship, so matching it would disable review on nearly every human PR.
  *(from #226 — the first two were caught pre-merge by checking real PRs; the
  `workflow_run` path itself was removed on 2026-10-29, but the spelling and
  skipped-job traps apply to any new bot or workflow gate)*
- Dependabot may SUPERSEDE an open PR mid-session: merging other PRs triggers a
  rebase, and it closes the stale one and opens a replacement with a new branch
  hash (#220 → #224 in one session). Re-list open PRs after each merge rather than
  holding onto numbers, and force-pushing a fix to a branch that has already been
  superseded fails with "couldn't find remote ref".
  *(from #220/#224)*
