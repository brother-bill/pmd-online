import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';

/**
 * Turn-pacing probe + regression guard.
 *
 * Reproduces the reported solo-play clunkiness: partner lagging a turn
 * behind, and runs of inputs that seem to be swallowed while something
 * takes >1s. Walks the leader with real key presses and samples the store's
 * phase every frame, reporting per-round wall-clock and per-phase dwell.
 *
 * Run it alone:
 *   cd e2e && npx playwright test tests/turn-pacing-probe.spec.ts
 */

async function waitForTestApi(page: Page): Promise<void> {
    await page.goto('/');
    await page.waitForSelector('app-root');
    await page.waitForFunction(() => !!(window as any).__pmdTestApi, { timeout: 15000 });
}

async function assetsReachable(page: Page): Promise<boolean> {
    return page.evaluate(async () => {
        try {
            const url = (window as any).__pmdTestApi.assetUrl('feature/hub-world/5327.png');
            const res = await fetch(url, { method: 'HEAD' });
            return res.ok;
        } catch {
            return false;
        }
    });
}

test.describe('turn pacing probe', () => {
    test('the ally phase stays responsive while walking with a partner', async ({ page }) => {
        test.setTimeout(180_000);
        page.on('console', m => {
            const t = m.text();
            if (t.startsWith('PROBE') || t.startsWith('[Perf]')) console.log(t);
        });

        await waitForTestApi(page);
        test.skip(!(await assetsReachable(page)), 'game asset CDN unreachable here');

        // A partner in the party is the point — the report is about the ally
        // lagging, and ally decisions are part of the round we're timing.
        await page.evaluate(async () => {
            const api = (window as any).__pmdTestApi;
            await api.completeQuiz('Docile', 'Charmander');
            if (api.recruitPartner) await api.recruitPartner('Piplup');
        });

        await page.getByRole('option', { name: /^play/i }).click();
        const tinyWoods = page.getByRole('button', { name: /tiny woods/i });
        await expect(async () => {
            await page.keyboard.press('Enter');
            await expect(tinyWoods).toBeVisible({ timeout: 1000 });
        }).toPass({ timeout: 30_000 });
        await tinyWoods.click();
        // Pin the run seed BEFORE entering: floor layout, enemy species and
        // spawn positions all derive from it, and without it every run
        // measures a different fight — which made before/after numbers
        // uncomparable.
        await page.evaluate(() => (window as any).__pmdTestApi.startRun('tiny-woods', 20260802));
        await page.getByRole('button', { name: /enter!/i }).click();

        await page.waitForFunction(
            () => (window as any).__pmdTestApi.dungeonState().dungeonActive === true,
            { timeout: 60_000 },
        );
        // Let the first floor settle before sampling.
        await page.waitForTimeout(1500);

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
        // direction repeatedly — this is the input pattern that "drops".
        for (let i = 0; i < 40; i++) {
            const key = i % 8 < 4 ? 'ArrowRight' : 'ArrowLeft';
            await page.keyboard.down(key);
            await page.waitForTimeout(90);
            await page.keyboard.up(key);
            await page.waitForTimeout(40);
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

        console.log('PROBE REPORT', JSON.stringify(report, null, 2));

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
        // Frame time is the CONTROL, checked first. Running alongside the
        // rest of the suite puts several browsers on one dev server, and a
        // contended machine inflates every number here — asserting on turn
        // timings in that state measures the CI box, not the game. A healthy
        // frame is ~19ms; past 30ms the timings below are noise, so report
        // and stop rather than fail for the wrong reason.
        const frameMedian = report.frameMs!.median;
        if (frameMedian > 30) {
            console.log(
                `PROBE contended (frame median ${frameMedian}ms) — skipping timing assertions`,
            );
            return;
        }

        const allyDwell = report.dwellByPhase['ally']?.median;
        if (allyDwell != null) {
            expect(allyDwell).toBeLessThan(1500);
        }
        // No round may sit on the 2s animation bound.
        expect(report.rounds?.max ?? 0).toBeLessThan(2000);
    });
});
