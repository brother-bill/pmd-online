# Six e2e failures that blocked the site deploy (build-sites run 41575993168)

pmd-online 98077de7 failed six of 111 tests in its deploy e2e (job
125721207175). This job's GitHub token cannot read Actions logs (HTTP 403 on
the run, the job and the nightly 41509567353), so each cause below comes
from the failure lines in the brief, read against today's merges, and was
reproduced without a browser where I could.

## What was wrong, and the fix

> **Correction (2026-11-03, build-sites 41583704764):** rows 5 and 6 were
> wrong. Both still failed with the server fixed. Their cause is #1228:
> Play now starts a welcomed save in the square's plaza, not on its plot.
> Both specs still waited for `PlotScene` after a reload. Row 1's and
> row 2's fixes were right but incomplete. See
> `e2e-deploy-failures-41583704764.md`.

| # | Test | Cause | Fix |
|---|---|---|---|
| 1 | `story-dev-panel.spec.ts:186` | `.wrongness-note` is also the class of every town-feature notice on the board, so the locator matched 6 notes and strict mode refused it. | Find the note by role and by the posting's own text (`EN.story.act1.wrongness1.post`). |
| 2 | `home-3d.spec.ts:472` | The test's own `placeInYard` (new in #1253) could never succeed at tier 1. That yard is 5x5 with the door in the middle (`yardRadiusByTier[1] = 2`), and the Crafting Table is 2x1. Every candidate it started from, two cells right of the door, put the table's second cell off the grid, so the last refusal was `out-of-bounds`. No merge moved the bounds, and the game was right. | Nearest cells first (`[1, 1]` before `[2, 2]`), and skip any cell whose footprint would hang off the grid. Checked offline against the real forest map with `validatePlacement` and `plotPropColliders`: (3,3) is accepted, stays solid (one cell off the door's column, so the guard does not leave it walk-through), and the walk-up point three rows below is open. |
| 3 | `home-arrival.spec.ts:51` @smoke | `net::ERR_ADDRESS_INVALID` on `page.goto`, which is Chromium's name for `EADDRNOTAVAIL`: the host had run out of ephemeral ports. The cause is below. | `scripts/e2e-serve.mjs`. |
| 4 | `expedition-board.spec.ts:39` | #1261 put the dungeon ground menu on `lib-game-menu`, which is an `@angular/aria` listbox, so its rows are `role="option"`. `getByRole('button', { name: /rest \(save & leave\)/ })` waited out the 90s, and the timeout closed the page. | `getByRole('option', …)`. No other e2e looks up a ground-menu or Pokémon-selector row. |
| 5 | `native-home-visitor.spec.ts:60` | No lookup or flow in it changed today. Its waits are on scene changes and local map loads, and the one server that every worker shares was busy with the loop below. | `scripts/e2e-serve.mjs`. |
| 6 | `tutorial-skip.spec.ts:22` | Its PlotScene wait ran out the test's budget after two `freshSave` reloads. Each reload is a boot that fires the POSTs below. No change today touches the skip, the confirm dialog's pointer path or the travel home. | `scripts/e2e-serve.mjs`. |

### The server loop (3, 5, 6)

`e2e:serve` was `http-server <dist> -p 4201 --silent --proxy 'http://localhost:4201?'`.
http-server's core answers any method but GET and HEAD with
`status[405](res, next)`. With a proxy configured, `next` is the proxy, and
the proxy target is the same server. So a POST went round and round: each
hop opened a fresh loopback connection (http-proxy uses `agent: false`) and
kept it open until the hop below answered. The URL grew by `/?` on every hop,
so the chain only ended when it passed Node's 16 KiB header limit (a 431).

I measured it on the fleet box with the same http-server 14.1.1 and the same
flags: one `POST /api/pmd/presence/heartbeat` held **8,113 client-side
loopback connections at once**, took 6.7s, and came back 431.

The e2e build's `apiBaseUrl` is `/api`, so the game's POSTs land on that
server. Since #1249 (2026-11-02 12:39 -05:00), every page past the title
POSTs a presence heartbeat at once and then every minute, and every boot
POSTs its install id. That is ~16,000 connections per boot. Linux's default
ephemeral range is 28,232 ports (32768-60999; the fleet box has it, mc1's
is not readable from here), and `brobot-mc1-e2e` runs pmd-online
at 4 workers. Its sibling runners share that range, which is the
superproject's #1330 note. So:

- a connect failed with `EADDRNOTAVAIL`. That was this run's
  `ERR_ADDRESS_INVALID`, and in Deploy Backend run 41563864618 it was
  api-time's lost port-0 binds on `brobot-mc1-deploy`, which ran beside a
  pmd-online e2e job.
- the single Node process that serves all four workers was busy walking the
  chains, while chunks, `public/maps/*.json` and the i18n packs waited.

The fix is `scripts/e2e-serve.mjs`, the same http-server with the same root,
port, host and self-proxy fallback. It adds one `before` handler, which
answers anything but GET and HEAD with an immediate 405 (`Allow: GET,
HEAD`). Afterwards, each POST was answered on its own connection in 1-6ms
(measured through `pnpm run e2e:serve`), and GETs serve exactly what they
served before. `scripts/e2e-serve.test.mjs` is in `test:e2e-config`, and so
in `pnpm run test`. With the handler removed, its two refusal tests fail on
"did not answer in 5s".

## Behaviour (decided)

- **405, not 404 or 503, for an unrouted API write.** The server does not
  serve that method, and the game only ever sees a refused call: the
  heartbeat and install id ignore a non-OK answer and try again on their
  usual schedule (no tight retry), and `ConnectionHealthService` counts a
  4xx as `ok`, so no banner is raised. Before the fix the same POST got a
  431 after seconds, or a network error.
- **GETs are left exactly as they were**, an unresolved `GET /api/...`
  included (it still gets index.html with a 200). Changing that would change
  what every spec that does not route the API sees, which is outside this
  fix.
- **Wrapped http-server rather than writing a server.** Ranges, MIME types,
  caching and the fallback stay byte-for-byte what 100+ tests ran against.
- **Fixed the tests in 1, 2 and 4, not the app.** In each one the app is
  right: the board renders the notes it should, the yard refuses a piece
  that would hang off it, and the menu rows are listbox options by design.

## Not done here

- **Running the six specs 3x at `--workers=4`.** A fleet job cannot run
  Playwright: `config/fleet-e2e-guard.mjs` refuses at config load, because
  `FLEET_AGENT_JOB=1` is set here. The guard exists because Playwright in a
  job exhausted the container's pids (jobs #2098-#2112), so I did not get
  around it. The server fix is proven by its unit test and by the
  measurement above. The three test fixes are proven offline (the yard cell)
  or by reading the DOM contract (the option role and the note text). The
  next nightly or `ci`-labelled run is the browser check, in particular for
  5 and 6.
- **Checking against nightly 41509567353.** Its log is not readable from
  here either. If 5 or 6 still fail once the server fix is live, read their
  traces before calling them load.
