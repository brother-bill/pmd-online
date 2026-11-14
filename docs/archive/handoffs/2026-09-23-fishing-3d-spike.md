# Fishing in 3D: design doc 44 and the `?fishing3d=1` spike (fleet job #1148, 2026-09-23)

> Owner idea: a 3D fishing mode as an optional tab beside the 2D pond. The
> leader stays a 2D sprite at the water. The lake has day and night, rippling
> water and an orbit camera. A wrangle phase is followed by a timing bar,
> and the catch leaps out of the water. *How do 2D sprites look right in 3D?*

- **Design:** [doc 44](../../design/44-fishing-3d.md). It is a proposal. Nine
  decisions (D1–D9) are left to the owner, collected in §11, each with a
  recommendation.
- **Spike:** `/?fishing3d=1`. The code is
  `src/app/features/fishing-3d-spike/`, and it is throwaway.

## The numbers

| | |
|---|---|
| 3D chunk, three r185.1 + spike (lazy, only behind the flag) | **561,572 B raw · 145,785 B gzip · 120,826 B brotli** |
| of which three.js | 533,437 B raw (95%) |
| of which the spike | 27,885 B raw |
| initial bundle | entry +202 B (the flag check); budget untouched |
| new packages in the lockfile | **none**: three 0.185.1 / @types/three 0.185.4 were already resolved for client-time, tt-marketing and ngx-sky. Only pmd-online's importer entry was added |
| license | three is MIT (listed in `3rdpartylicenses.txt`). enable3d, rejected, is **LGPL-3.0** |
| FPS at 1080p / phone size (software GL) | **not measured** (see below) |
| input latency | **not measured** (see below) |

**Why FPS, latency and screenshots are missing.** The fleet runner stops
any browser harness in this job's container, and the box has no browser
outside Playwright's cache. So nothing was rendered here: no frame rate, no
latency, and **no screenshots**. The spike carries its own instruments
instead:

- **The HUD** shows FPS, frame p50/p95, and input→frame latency per input
  kind.
- **`await __fishing3dSpike.bench(10000)`** returns a clean ten-second
  sample.
- **The screenshot URLs:** `?fishing3d=1` (day), `&night=1` (night) and
  `&az=120` (orbit, the leader side-on).

The procedure, including the headless-Chrome SwiftShader flags for the
software-GL number, is doc 44 §9.2.

**The spike has never been looked at.** The GLSL was reviewed by hand, and
the math it depends on is unit-tested (`spike-logic.spec.ts`: row picking,
the frame clock, integer texel scale, timing). But no pixel of it has been
seen. The first person to open the URL may find a shader that does not
compile or a palette that is wrong. Both are quick fixes, and the design
does not hinge on either.

## Ticket breakdown

This is doc 44 §10 in brief. Each ticket leaves the 2D pond untouched.

| # | Ticket | Size |
|---|---|---|
| F3D-0 | Owner answers D1–D9; the spike and the `main.ts` flag are deleted with F3D-1 | — |
| F3D-1 | Renderer shell: `@defer` tab in the pond dialog, capability gate, canvas lifecycle (pause Phaser, dispose, context loss), sky + water + jetty | M |
| F3D-2 | Sprites in 3D: snapped billboard in `shared/lib/three/`, feet from `Shadow`, hand anchor from `Offsets`, a `fishing` role set | M |
| F3D-3 | Camera + input: orbit per D4, touch reel pad, recenter, reduced-motion snap, the two input worlds | M |
| F3D-4 | `FishingMachine3d`: pure, fixed draw count, wrangle + timing, D5 miss rule, knobs in `balance.config.ts`, window-scale setting | M |
| F3D-5 | Wire it to `FishingService`, the leap, SFX and haptics; **reel-parity spec** against the 2D reel | L |
| F3D-6 | Art pass per D2, dawn and dusk, i18n lines in en/es/ja | M |
| F3D-7 | A11y walk, phone FPS on two devices, one e2e probe | S |

## Things a reviewer should know

- **Two repositories.** The lockfile half of this job is committed in the
  superproject (`pnpm-lock.yaml`, pmd-online importer only). Merge the
  pmd-online PR **first**: the pointer bump's compat gate holds it until the
  lockfile lands, and the lockfile landing re-triggers the bump. In the
  other order, `pnpm install --frozen-lockfile` sees an importer entry that
  pmd-online's recorded `package.json` does not have.
- **Budgets disagree.** The ticket quotes 3 MB warn / 6 MB error, but
  `angular.json` enforces 4 MB / 7 MB. The file was left as it is.
- **No game code runs behind the flag.** `main.ts` imports the spike
  *instead of* bootstrapping Angular, so there is no RxDB, save, sync or
  Phaser behind it.
- **The 2D fishing is untouched.** No file under
  `overlays/fishing/`, `core/services/fishing/` or `shared/lib/fishing/`
  changed.
- **E2E was not run.** The runner forbids it; it runs in CI.
