import { test, expect } from '../helpers/fixtures';
import { TURN_PACING_RUN_SEED } from '../../src/testing/e2e-floor-seeds';
import { enterDungeon } from '../helpers/boot';
import { answerStairsPrompt, STAIRS_PROMPT_TITLE } from '../helpers/stairs-prompt';

/**
 * Turn-pacing probe + regression guard.
 *
 * Reproduces the reported solo-play clunkiness: partner lagging a turn
 * behind, and runs of inputs that seem to be swallowed while something
 * takes >1s. Walks the leader with real key presses and samples the store's
 * phase every frame, reporting per-round wall-clock and per-phase dwell.
 *
 * WHAT IT ASSERTS (changed 2026-09-11 — read before adding a timing bound).
 * The defect is a turn that sat out `awaitAnimation`'s 2s bound because a
 * tween never fired onComplete. This used to be inferred from wall-clock:
 * `rounds.max < 2000`. That inference does not hold on a shared machine.
 * Two reasons, and the second is the fatal one:
 *
 *  - Contention. Measured on a loaded host, a clean `main` failed the bound
 *    by 3% (2070ms) three runs running, and passed on the same commit when
 *    the box was quiet. It measured the CPU, not the game.
 *  - No margin even when quiet. A round that legitimately plays three
 *    sequential enemy strikes measures ~1.7s here — attacker animations are
 *    deliberately sequential (see below) — against a 2000ms bound. The
 *    stopwatch cannot separate "wedged on the bound" from "a busy round",
 *    so the bound could only ever have been a coin flip.
 *
 * So the engine counts the stalls itself: `awaitAnimation` records every
 * await the bound had to cut short, and `__pmdTestApi.turnPacing()` reports
 * the tally. The promise and its timeout race inside the same event loop,
 * so a busy host delays both equally — the count moves only when a
 * completion callback genuinely never arrives. The wall-clock numbers below
 * are still gathered and still printed, because they are what a human reads
 * when the probe does fail; they are diagnostics, not assertions.
 *
 * `turn-pacing.spec.ts` (unit) pins the counter itself: a never-settling
 * animation registers exactly one stall and releases the loop at the bound.
 *
 * The walk is bounded the same way — by turns taken, not by presses made or
 * seconds spent — so a contended host makes this probe slower rather than
 * redder, and it gathers the same evidence either way. What it refuses to do
 * is pass silently having measured nothing: it asserts the rounds happened.
 *
 * Run it alone:
 *   cd e2e && npx playwright test tests/turn-pacing-probe.spec.ts
 */

/** Mirror of the engine's TurnPacingReport (src/.../turn-engine.ts). */
interface PacingReport {
    awaits: number;
    stalls: number;
    stallsByLabel: Record<string, number>;
    boundMs: number;
}



test.describe('turn pacing probe', () => {
    test('the ally phase stays responsive while walking with a partner', async ({ game }) => {
        // Generous, and deliberately so: the walk below is bounded by turns
        // taken, so a contended host makes this probe SLOWER rather than
        // redder. Time is what we spend to keep the result honest — which is
        // exactly the trade the 90s default refuses, so this one opts out.
        test.slow();

        const { page } = game;
        await game.skipWithoutAssets();
        page.on('console', m => {
            const t = m.text();
            if (t.startsWith('PROBE') || t.startsWith('[Perf]')) console.log(t);
        });

        // A partner in the party is the point — the report is about the ally
        // lagging, and ally decisions are part of the round we're timing.
        await page.evaluate(() => (window as any).__pmdTestApi.recruitPartner('Piplup'));

        // Pinned, because floor layout, enemy species and spawn positions all
        // derive from the seed and without it every run measures a different
        // fight — which made before/after numbers uncomparable.
        //
        // The pin goes through `enterDungeon`'s `seed`, which is
        // `pinNextRunSeed`, NOT `startRun(id, seed)`: the run is started by
        // `launchRun` with a seed of its own, so a seed set on the service
        // first is overwritten a moment later and the numbers were never
        // actually comparable (see `DungeonRunService.pinNextRunSeed`). The
        // seed changed with it — 20260802, the one this probe asked for and
        // never got, puts the stairs ONE tile east of the spawn, so the walk
        // below ends the measurement window on its first press. What the new
        // one buys, and the unit guard that keeps it true, are in
        // `src/testing/e2e-floor-seeds.ts`.
        await enterDungeon(page, 'tiny-woods', { seed: TURN_PACING_RUN_SEED });
        // Wait for the floor to be live, rather than guessing with a sleep:
        // on a loaded host it is still opening 1.5s in, and presses before
        // that land on nothing. The signal is the ENGINE's registration, not
        // the store's phase — `startDungeon()` sets phase 'player' the moment
        // the run starts, well before the scene has built a turn engine.
        await page.waitForFunction(
            () => {
                const api = (window as any).__pmdTestApi;
                return api.turnPacing() !== null && !!api.dungeonState().player;
            },
            { timeout: 60_000 },
        );

        // One trip for everything the walk loop steers on. `pacing` is the
        // stall tally, cumulative for the ENGINE's life — and the engine is
        // per floor, which is why `floor` is sampled alongside it.
        // `stairsPrompt`: the walk landed on the stairs and they asked
        // "Proceed?" (#5511), which holds the turn loop until answered.
        const probeState = () =>
            page.evaluate(title => {
                const api = (window as any).__pmdTestApi;
                const s = api.dungeonState();
                return {
                    turn: s.turnNumber as number,
                    floor: s.floorNumber as number,
                    active: s.dungeonActive as boolean,
                    pacing: api.turnPacing() as PacingReport | null,
                    // The stairs prompt (`helpers/stairs-prompt.ts`).
                    stairsPrompt: [...document.querySelectorAll('app-confirm-dialog h2.title')]
                        .some(heading => heading.textContent?.trim() === title),
                };
            }, STAIRS_PROMPT_TITLE);

        const start = await probeState();
        const pacingBefore = start.pacing;
        expect(pacingBefore, 'no live turn engine — the run never started').not.toBeNull();

        // Install a per-frame sampler: phase transitions + frame times.
        await page.evaluate(() => {
            const w = window as any;
            w.__probe = {
                samples: [] as { t: number; phase: string; turn: number }[],
                frames: [] as number[],
                stop: false,
            };
            let lastPhase = '';
            let lastTurn = -1;
            let lastFrame = performance.now();
            const tick = () => {
                if (w.__probe.stop) return;
                const now = performance.now();
                w.__probe.frames.push(now - lastFrame);
                lastFrame = now;
                const s = w.__pmdTestApi.dungeonState();
                if (s.phase !== lastPhase || s.turnNumber !== lastTurn) {
                    w.__probe.samples.push({ t: now, phase: s.phase, turn: s.turnNumber });
                    lastPhase = s.phase;
                    lastTurn = s.turnNumber;
                }
                requestAnimationFrame(tick);
            };
            requestAnimationFrame(tick);
        });

        // Walk. Real key presses, held briefly, like a player tapping a
        // direction repeatedly — this is the input pattern that "drops", and
        // a tap that lands mid-round is SUPPOSED to drop. So the loop is
        // bounded by turns taken, not by presses made: a fixed 40 presses
        // gathers five rounds on a quiet host and (measured) as little as
        // zero on a loaded one, which is how a fixed press count smuggles
        // the machine's spare CPU back into the result. Pressing until the
        // engine has played TARGET_ROUNDS gathers the same evidence either
        // way; it just takes longer.
        const TARGET_ROUNDS = 5;
        // Backstop, in presses rather than seconds — 6x what a quiet host
        // needs. Reaching it means turns are not coming out of the loop at
        // all, which the assertions below call out.
        const PRESS_BUDGET = 240;
        // Poll every few presses, not every press: the round trip into the
        // page costs more than the press does on a loaded host (measured
        // 287ms against the press's own 130ms), and overshooting the round
        // target by three taps costs nothing.
        const POLL_EVERY = 4;
        let presses = 0;
        let roundsWalked = 0;
        let last = start;
        // Set when the walk had to stop for a reason that isn't the target:
        // the leader found the stairs, or the run ended under it.
        let endedEarly: string | null = null;
        while (presses < PRESS_BUDGET && roundsWalked < TARGET_ROUNDS) {
            for (let i = 0; i < POLL_EVERY && presses < PRESS_BUDGET; i++) {
                const key = presses % 8 < 4 ? 'ArrowRight' : 'ArrowLeft';
                // The two durations in this file are the probe's press
                // CADENCE — commands, not waits. A pacing probe has to press
                // at a rate a player could press at, and then measure what
                // the engine did with it; waiting on engine state between
                // presses would be waiting for the very stalls it exists to
                // count (see this file's header, and `__pmdTestApi.turnPacing`).
                await page.keyboard.down(key);
                await page.waitForTimeout(90);
                await page.keyboard.up(key);
                await page.waitForTimeout(40);
                presses++;
            }
            const now = await probeState();
            // The engine is built per floor, so a descent mid-walk swaps it
            // for a fresh one with the tally back at zero — and a long walk
            // on a slow host does sometimes wander onto the stairs (seen:
            // 72 presses in, awaits back to 0). The measured window ends at
            // the last sample from the engine we started with; whatever it
            // holds by then is a complete answer for that floor.
            if (!now.active || now.pacing === null) {
                endedEarly = 'the run ended';
                break;
            }
            if (now.floor !== start.floor) {
                endedEarly = `the leader took the stairs to B${now.floor}F`;
                break;
            }
            // The stairs asked before leaving (#5511). Nothing more comes out
            // of the loop until they are answered, so the window ends here:
            // Cancel, and what this engine has measured so far is the
            // answer. (Pressing on would only spend the press budget on a
            // dialog and read as a wedged loop.)
            if (now.stairsPrompt) {
                await answerStairsPrompt(page, 'cancel');
                last = now;
                roundsWalked = now.turn - start.turn;
                endedEarly = 'the leader reached the stairs';
                break;
            }
            last = now;
            roundsWalked = now.turn - start.turn;
        }

        const report = await page.evaluate(() => {
            const w = window as any;
            w.__probe.stop = true;
            const samples: { t: number; phase: string; turn: number }[] = w.__probe.samples;
            const frames: number[] = w.__probe.frames;

            // Round = time between consecutive entries into the player phase.
            const playerEntries = samples.filter(s => s.phase === 'player').map(s => s.t);
            const rounds: number[] = [];
            for (let i = 1; i < playerEntries.length; i++) {
                rounds.push(playerEntries[i] - playerEntries[i - 1]);
            }
            rounds.sort((a, b) => a - b);

            // Dwell per phase: time from entering a phase to the next sample.
            const dwell: Record<string, number[]> = {};
            for (let i = 1; i < samples.length; i++) {
                const p = samples[i - 1].phase;
                (dwell[p] ??= []).push(samples[i].t - samples[i - 1].t);
            }
            const summarize = (xs: number[]) => {
                if (!xs.length) return null;
                const s = [...xs].sort((a, b) => a - b);
                return {
                    n: s.length,
                    median: +s[Math.floor(s.length / 2)].toFixed(1),
                    p90: +s[Math.floor(s.length * 0.9)].toFixed(1),
                    max: +s[s.length - 1].toFixed(1),
                };
            };
            frames.sort((a, b) => a - b);
            // Diagnostics, all of it — printed for a human, asserted on by
            // nobody. Wall-clock here tracks the host's load as much as the
            // game's pacing (see the header); `turnPacing()` is the guard.
            return {
                rounds: summarize(rounds),
                slowRounds: rounds.filter(r => r > 700).map(r => +r.toFixed(0)),
                dwellByPhase: Object.fromEntries(
                    Object.entries(dwell).map(([k, v]) => [k, summarize(v)]),
                ),
                frameMs: summarize(frames),
                turnsAdvanced: samples.length ? samples[samples.length - 1].turn : 0,
                enemyCount: w.__pmdTestApi.dungeonState().enemyCount,
            };
        });

        // The last sample from the engine the walk started on — see the loop.
        const pacingAfter = last.pacing;

        console.log('PROBE REPORT', JSON.stringify(report, null, 2));
        console.log('PROBE PACING', JSON.stringify({ pacingBefore, pacingAfter }, null, 2));
        console.log(
            `PROBE WALK ${roundsWalked} round(s) from ${presses} press(es)` +
                (endedEarly ? ` — stopped early: ${endedEarly}` : ''),
        );
        if (roundsWalked < TARGET_ROUNDS) {
            // Not a failure — a smaller window to have found a stall in.
            console.log(`PROBE thin sample: ${roundsWalked}/${TARGET_ROUNDS} rounds`);
        }

        // What this guards is the STALL, not the pacing.
        //
        // Attackers are deliberately sequential — an ally's strike plays out
        // before the enemy's — so an ally phase of roughly one attack
        // animation plus a hit-blink (~400-750ms) is correct and must not be
        // "optimised" away; batching those visuals was tried and made every
        // attacker swing at once. What must never come back is a phase
        // wedged on `awaitAnimation`'s 2s bound, which is what a walk tween
        // that never fires onComplete used to cost (measured: a 5.4s ally
        // walk, capped at 2s, felt like swallowed input).

        // First, the probe has to have MEASURED something. Every assertion
        // below is of the "nothing bad happened" shape, and those pass
        // beautifully when the walk silently did nothing — a mis-seeded
        // floor with no enemies, an input path that stopped reaching the
        // game, a run that ended on turn one. This is the check that keeps
        // the rest honest. Two rounds, not five: the loop above already
        // walks until five, so this fires only when the whole press budget
        // failed to get turns out of the engine — an input path that is not
        // connected, or a round loop that is wedged.
        expect(
            roundsWalked,
            `${presses} presses produced only ${roundsWalked} round(s)` +
                (endedEarly
                    ? ` before ${endedEarly} — the floor gave too small a window to measure`
                    : ' — input is not reaching the game, or the round loop is stuck'),
        ).toBeGreaterThanOrEqual(2);
        expect(
            pacingAfter!.awaits,
            'no animation awaits were added — the walk exercised nothing',
        ).toBeGreaterThan(pacingBefore!.awaits);

        // The assertion. Zero awaits were cut short by the bound: every
        // animation the round waited on actually finished. A regression that
        // drops a completion callback registers here whatever the host's
        // load, and registers even when the stalled round would have
        // measured under 2s on the stopwatch.
        const stalls = pacingAfter!.stalls - pacingBefore!.stalls;
        const bySite = Object.entries(pacingAfter!.stallsByLabel)
            .map(([site, n]) => `${site}×${n - (pacingBefore!.stallsByLabel[site] ?? 0)}`)
            .join(', ');
        expect(
            stalls,
            `${stalls} animation await(s) hit the ${pacingAfter!.boundMs}ms bound (${bySite}) — ` +
                'a completion callback never arrived; the wall-clock report above says where',
        ).toBe(0);
    });
});
