# The last four e2e failures blocking the site deploy (build-sites run 41583704764)

pmd-online 94a22b0b (#1270) failed 4 of 113 tests in its deploy e2e. 107
passed and 2 did not run. home-arrival and expedition-board passed, and no
port errors appeared, so #1270's server fix holds. The operator pulled each
failure's Playwright page snapshot out of the run, because agents get a 403
on Actions. Every cause below comes from those snapshots, read against the
code. No Playwright run was possible here (`config/fleet-e2e-guard.mjs`).

## What was wrong, and the fix

| Test | What the snapshot showed | Cause | Fix |
|---|---|---|---|
| `story-dev-panel.spec.ts:187` | The board was open with the wrongness posting pinned ("ESCORT WANTED … — D."). The note check passed. The beat list had `act1.vignette-bell` but no `act1.wrongness-posted`. | The game had the bug, not the test. `StoryDevService.enterScene` calls `scene.restart({})` when the square is already up, then polls the scene key and `waitForControl`. A restart keeps the scene's key, its instance and its old `player`, so both polls passed at once on the OLD visit (`BaseScene.rebuildDebugScene`'s doc warns about exactly this). The board opened on that visit and captured its `debugLifecycleVisit`. Phaser then ran the queued restart, so `owns()` went false before `markBeat` committed. That commit was queued behind `initNotices`' flag writes. So the note showed and the beat was never written. #1270 got this test past the note lookup, which is why it now fails one step later. | `enterScene` awaits `rebuildDebugScene()` (restart, CREATE, then the new visit's `onCreate`) before the station opens. Unit: the fake scene's rebuild lands after the panel's close, and the board must open after it. |
| `home-3d.spec.ts:482` (camp walk) | The 3D view was up and not interrupted. The `[E] For sale: plot 3` chip and "Leader at column 22, row 20" were present, and both are written only after a drawn frame. The `frames > 1` poll timed out at 10s. | Most likely the software renderer (unproven, see below). CI launches Chromium with `--disable-gpu` (`playwright.config.ts`). The camp starts at Full: 3.43M triangles, a 41-draw shadow map and the GTAO pass (doc 67 §9). It drew one frame and no second in 10s. Auto quality could not save it: `autoThreeQuality` reads a bench window with zero frames as "no measurement" and keeps Full, so the slowest devices were exactly the ones Auto never stepped down. The room test passes with the same poll because the room is small. #1270 got this test past `placeInYard`, so it reached this step for the first time. | App: `autoVerdict` (`three-auto-quality.ts`). A window with no frame on a page that stayed visible is Light. A hidden page still keeps Full, because the browser stops animation frames there. Test: the walk pins Light first, through the new `__pmdTestApi.threeQuality.set`, which every reset puts back to Auto. It asserts the quality, and a failed frame poll now prints the probe's state (quality, interrupted, counts). |
| `native-home-visitor.spec.ts:60` | The square standing, with the red "Can't reach the game servers" banner and no plot. | #1228 (2026-11-01): a welcomed owner's Play starts in the plaza (`HomeArrivalService.coldStartAtHome`). The test's last step reloads and waited for `PlotScene` with no bound of its own, so it ran out the 90s. The banner came from the test's own `**/api/**` → 503 route, which is still in place over that reload, and is expected. The #1270 handoff blamed server load. That was wrong. | After the reload: wait for `HubWorldScene`, then `enterPlot` (one road west, as `home-arrival.spec.ts` does), then the same owned-plot checks. |
| `tutorial-skip.spec.ts:22` | `HubWorldScene`, no story box, no overlays, no chat button. | Also #1228. After the skip's welcome, `tutorial-skip-home-pending` is false and no reward was paid, so Play goes to the plaza (`home-arrival.service.spec.ts`, "a paid tutorial whose welcome already played → plaza"). The chat button is missing because a skipped save never met `act1.guild-induction` (the chat gate), not because the square was still loading. | Wait for `HubWorldScene`. The test's other assertions (no welcome, no skip offered, money and RP unchanged) are as they were. |

## Behaviour (decided)

- **Auto steps down on zero frames only while the page stays visible.** A
  device that cannot draw one frame in Auto's 2s window at Full is below
  any fps floor. A tab hidden at any point in the window is still "not
  measured", which is the rule `autoThreeQuality`'s spec pins and the reason
  it was written that way.
- **The camp walk runs at Light.** Its subject is the seam (J, collider, E,
  pickup, back to 2D), and Light is doc 58 §1.7's target on the software
  floor. CI therefore no longer runs the camp at Full, and the
  `camp3d-bench` annotation now records Light. The Full numbers belong to
  the phone probe (`e2e/probes/camp-3d-bench.spec.ts`), which pins each
  tier itself.
- **The reset puts the 3D quality back to Auto only when a test pinned it.**
  Setting Auto also drops the session's verdict, and an unpinned page keeps
  that verdict as it did before.
- **Story-dev waits on the scene's own rebuild** (`rebuildDebugScene`, the
  one `resetGame` uses). Polling the key or the walker cannot tell a restart
  from no restart. A transition to another key is unchanged.

## Needs a browser to confirm

- **home-3d:** the software-GL cause is inferred, not measured. The fixed
  test's poll message prints `camp3d.state()` if it fails again. If that
  says `quality: 'light'` and still `frames <= 1`, the cause is something
  else in the frame loop. Then check whether `requestAnimationFrame` keeps
  firing after the first frame (for example, a throw caught inside
  `framed`), and the GPU process's log.
- **story-dev-panel:** that `rebuildDebugScene` settles while the bell's
  hub-entry flow from the previous visit is done. The test reads the bell
  to its beat first, so it should.
- **native-home-visitor:** that `enterPlot` from the plaza reaches the owned
  energetic-forest plot. `home-arrival.spec.ts` does the same walk on the
  same kind of save, and it passed in this run.
