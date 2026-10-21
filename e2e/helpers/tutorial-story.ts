import { expect, type Locator, type Page } from '@playwright/test';
import { nextFrame } from './walk';
import { takeTurn } from './dungeon-turn';
import { testBudgetSpent, testTimeLeft, waitBudget } from './test-clock';
import { lineState, type LineOwner, type LineRead } from './story-line-state';
import EN from '../../public/i18n/en.json';

/**
 * The coach's Journal tip as the box renders it. Its replies (Keep going /
 * Read Journal) render only once the line has finished typing, and Enter on
 * the box while they are showing PICKS the focused one, the first, which is
 * Keep going. So a reader never presses through this line: it waits for the
 * replies and chooses.
 */
export const JOURNAL_TIP_TEXT = EN.story.act1.tutorial.tips.journal;

/**
 * How long one in-page wait for a story box runs before `advanceReadyLine`
 * asks the caller's `settled` and the test's clock again. `settled` is a save
 * read (`getStoryRecord`), so asking it every frame put an RxDB query on
 * every frame of a cutscene walk.
 */
const BOX_WAIT_SLICE_MS = 1_000;

/**
 * How long a captured line may take to answer a press: the config's expect
 * timeout, which bounded the `expect.poll` this replaced.
 */
const LINE_ANSWER_MS = 10_000;

/** `ms`, or what the test has left before its report when that is less. */
function boundedByBudget(ms: number): number {
    const budget = waitBudget();
    return budget === 0 ? ms : Math.min(ms, budget);
}

/**
 * Use the current Continue to finish its typewriter, then acknowledge that
 * same rendered line. Observe its replacement or the next typing generation.
 *
 * A prompt line's typing replaces Continue with its replies. A locator would
 * then wait for some later dialog's Continue, and Enter on a visible choice
 * picks its default reply. So the box, line and button are captured once, and
 * a choice, a retired box or a changed line returns without any input.
 *
 * Every wait here runs IN the page (`waitForFunction`, checked each frame)
 * and returns on the first frame that answers. Until 2026-10-21 they were
 * `expect.poll`s and a read-then-`nextFrame` loop: a CDP round trip a probe,
 * and after a press the poll's 100/250/500/1000ms backoff, twice a line. A
 * frame on a software-rendered runner is 166ms or more, so a probe that just
 * missed its frame waited out the next backoff step. build-sites run
 * 39570418331's two red tutorial tests, `tutorial-rescue`'s home test (19
 * lines) and `tutorial-skip`'s floor-one skip, both ran out their 90s here.
 */
export async function advanceReadyLine(page: Page, settled?: () => Promise<boolean>): Promise<void> {
    const scene = await page.evaluate(() => (window as any).__pmdTestApi.currentScene());
    // The beach cutscene can close its story box while actors are staged. Wait
    // on the rendered owner or scene transition; the test's existing 90s case
    // budget remains the outer bound. `settled` is the caller's "the scene is
    // over": with no box left to come back, nothing else here would ever end
    // the wait.
    while (true) {
        const next = await page.waitForFunction(previous => {
            if ((window as any).__pmdTestApi.currentScene() !== previous) return 'scene';
            const box = document.querySelector('app-story-text-dialog');
            if (!box) return false;
            if (box.querySelector('.choice-option')) return 'choice';
            return box.querySelector('button.advance-hint') ? 'input' : false;
        }, scene, { timeout: boundedByBudget(BOX_WAIT_SLICE_MS) })
            .then(found => found.jsonValue(), () => 'waiting' as const);
        if (next === 'scene' || next === 'choice') return;
        if (next === 'input') break;
        if (settled && await settled()) return;
        await throwIfOutOfTime(page, 'waiting for the next story line');
    }
    const owner = await page.evaluateHandle((): LineOwner => {
        const box = document.querySelector('app-story-text-dialog');
        const line = box?.querySelector('.story-line-sizer') ?? null;
        return { box, line, before: line?.getAttribute('data-text') ?? null,
            button: box?.querySelector('button.advance-hint') ?? null };
    });
    const buttonHandle = await owner.getProperty('button');
    const button = buttonHandle.asElement();
    const state = () => page.evaluate(lineState, { owner, want: 'read' as const }) as Promise<LineRead>;
    const answer = async (want: 'typed' | 'answered', what: string) => {
        const met = await page.waitForFunction(lineState, { owner, want }, { timeout: boundedByBudget(LINE_ANSWER_MS) })
            .then(() => true, () => false);
        if (met) return;
        await throwIfOutOfTime(page, what);
        throw new Error(`${what}: ` + JSON.stringify(await floorReport(page), null, 1));
    };
    try {
        const first = await state();
        expect(first.before).not.toBeNull();
        const pressOwned = async () => {
            try {
                // An ElementHandle never retargets a later Continue.
                await button!.press('Enter');
            } catch (error) {
                // A replacement can detach it during focus; that is progression.
                if (error instanceof Error && /not attached to the DOM/i.test(error.message) &&
                    (await state()).progressed) return;
                throw error;
            }
        };
        if (first.progressed) return;
        let current = first;
        if (!first.ready) {
            // The product's first interaction completes the crawl. If typing
            // completed just before the key arrived, progression owns the result.
            await pressOwned();
            await answer('typed', 'the story line never finished typing after a press');
            current = await state();
        }
        if (current.progressed) return;
        expect(current.ready).toBe(true);
        await pressOwned();
        await answer('answered', 'the story line was never acknowledged after a press');
    } finally {
        await buttonHandle.dispose();
        await owner.dispose();
    }
}

/**
 * Read a story scene line by line until it records `beat`.
 *
 * The beat is written AFTER the scene's last box closes (`markBeat` is a
 * queued profile write), so the box is gone while the beat still reads
 * unset. Checking the beat once and then asking `advanceReadyLine` for
 * another line waited for a box that never came back: on a loaded box
 * (load ~10, 2026-10-17) that hung `tutorial-skip` to its 90s timeout about
 * half the time. So the wait for the next line also ends on the beat.
 */
export async function readUntilBeat(page: Page, beat: string, maxLines = 8): Promise<void> {
    const recorded = () => page.evaluate(async id =>
        (await (window as any).__pmdTestApi.getStoryRecord())?.beats?.[`spine.${id}`] === true, beat);
    for (let line = 0; line < maxLines && !(await recorded()); line++) await advanceReadyLine(page, recorded);
    await expect.poll(recorded).toBe(true);
}

export async function readStory(page: Page, journalRead: { value: boolean }): Promise<void> {
    const box = page.locator('app-story-text-dialog');
    for (let line = 0; line < 100; line++) {
        // A turn can queue a coach line before its asynchronous script opens
        // the dialog. Observe a real rendered frame and its actual input owner.
        // Quiet means the leader's prompt is OPEN with input free: a coach
        // tip claims input as its player phase begins, before that prompt
        // opens, so an open, uncaptured prompt has no tip still to come this
        // turn. `playerPromptReady()` is not that: it stays true between
        // prompts and through the leader's own action, and a read that
        // passed there let the next turn's tip open under the caller's
        // following press (2026-10-17: the stairs step went into the Journal
        // tip and the spec waited on a floor that never came).
        await throwIfOutOfTime(page, 'reading the floor\'s story');
        await nextFrame(page);
        // The same condition, waited for in the page first so it returns on the
        // frame that meets it, not on `expect.poll`'s next backoff step (100,
        // 250, 500, 1000ms), once a turn for every walk that reads through
        // here. A box counts once it exists; the poll below still asks for it
        // VISIBLE, and passes on its first probe when it already is.
        await page.waitForFunction(() => {
            if (document.querySelector('app-story-text-dialog')) return true;
            const api = (window as any).__pmdTestApi;
            const player = api.shopCheckoutDiagnostics()?.scene?.player;
            return !!player && !player.uiCaptured && api.playerPromptOpen() &&
                api.dungeonState().phase === 'player';
        }, undefined, { timeout: boundedByBudget(LINE_ANSWER_MS) }).catch(() => undefined);
        await expect.poll(async () => {
            if (await box.isVisible()) return true;
            return page.evaluate(() => {
                const api = (window as any).__pmdTestApi;
                const player = api.shopCheckoutDiagnostics()?.scene?.player;
                return !!player && !player.uiCaptured && api.playerPromptOpen() &&
                    api.dungeonState().phase === 'player';
            });
        }).toBe(true);
        if (!(await box.isVisible())) {
            await expect(box).toBeHidden();
            return;
        }
        const read = box.getByRole('button', { name: 'Read Journal', exact: true });
        const advance = box.getByRole('button', { name: 'Continue', exact: true });
        // Continue is already usable during the crawl: its first real Enter
        // finishes typing. advanceReadyLine retains the captured owner and
        // returns if that reveals choices instead of advancing another line.
        // Not on the Journal tip: a press that lands as its replies appear
        // picks Keep going (see JOURNAL_TIP_TEXT), so that line is left to
        // type out and its replies are waited for.
        const journalLine = await box.locator('.story-line-sizer').getAttribute('data-text').catch(() => null) === JOURNAL_TIP_TEXT;
        if (journalLine) await expect(read).toBeVisible();
        await expect.poll(async () => await read.isVisible() || await advance.isVisible()).toBe(true);
        if (await read.isVisible()) {
            await expect(box.getByRole('button', { name: 'Keep going', exact: true })).toBeVisible();
            if (journalRead.value) {
                await box.getByRole('button', { name: 'Keep going', exact: true }).click();
            } else {
                const originalUrl = page.url();
                await read.click();
                await expect(box).toBeHidden();
                const journal = page.locator('app-journal-dialog');
                await expect(journal).toBeVisible();
                await expect(journal.locator('#recruitment')).toBeInViewport();
                await expect(journal.getByRole('heading', { name: 'Recruitment & IQ', exact: true })).toBeVisible();
                expect(page.url()).toBe(originalUrl);
                expect(await page.evaluate(() => (window as any).__pmdTestApi.currentScene())).toBe('DungeonScene');
                await journal.getByRole('button', { name: 'Close Journal', exact: true }).click();
                await expect(journal).toBeHidden();
                journalRead.value = true;
            }
        } else await advanceReadyLine(page);
    }
    await expect(box).toBeHidden();
}

/**
 * Everything the page can say about where a tutorial walk is, in ONE
 * evaluate, each read guarded so one bad field cannot lose the rest: the
 * scene, the store, the open story box and overlays, and the game's own
 * account of its turn loop (`__pmdTestApi.turnDiagnostics()`).
 */
export async function floorReport(page: Page): Promise<unknown> {
    return page.evaluate(() => {
        const api = (window as any).__pmdTestApi;
        const read = (field: () => unknown) => {
            try {
                return field();
            } catch (error) {
                return { unreadable: String(error) };
            }
        };
        const box = document.querySelector('app-story-text-dialog');
        return {
            scene: read(() => api.currentScene()),
            store: read(() => {
                const state = api.dungeonState();
                return { active: state.dungeonActive, floor: state.floorNumber, turn: state.turnNumber,
                    phase: state.phase, position: state.player?.position ?? null };
            }),
            tutorialFloor: read(() => api.tutorialState()?.floor ?? null),
            promptOpen: read(() => api.playerPromptOpen?.() ?? null),
            storyBox: box ? {
                line: box.querySelector('.story-line-sizer')?.getAttribute('data-text') ?? null,
                choices: Array.from(box.querySelectorAll('.choice-option'), option => option.textContent?.trim()),
                advance: !!box.querySelector('button.advance-hint'),
            } : null,
            overlays: Array.from(document.querySelectorAll('.cdk-overlay-pane'), pane =>
                pane.querySelector('[aria-label]')?.getAttribute('aria-label') ?? 'pane'),
            game: read(() => api.turnDiagnostics?.() ?? null),
        };
    });
}

/**
 * Stop and report while the page can still answer, once the running test's
 * own budget is nearly spent (`test-clock.ts`). `progress` adds what the
 * caller knows about its own loop.
 */
export async function throwIfOutOfTime(page: Page, what: string,
    progress?: () => Record<string, unknown>): Promise<void> {
    if (!testBudgetSpent()) return;
    const left = Math.round(testTimeLeft());
    throw new Error(`${what}: the test's own budget is nearly spent (${left}ms left). ` +
        JSON.stringify({ ...progress?.(), floor: await floorReport(page) }, null, 1));
}

/**
 * `page.waitForFunction` bounded by what the test has left: at the bound it
 * throws `what` with the floor's account instead of running the test out.
 * Every wait in the tutorial journeys goes through here or through a bounded
 * helper (`waitForFloor`, `waitForPlayerControl`, `expect`), so a load
 * timeout and a stall fail differently, and both say where they were.
 */
export async function waitInPage(page: Page, what: string, predicate: () => unknown): Promise<void> {
    const met = await page.waitForFunction(predicate, undefined, { timeout: waitBudget() }).then(() => true, () => false);
    if (met) return;
    await throwIfOutOfTime(page, what);
    throw new Error(`${what}: ` + JSON.stringify(await floorReport(page), null, 1));
}

/** `locator.click()` with the same bound and report (a dialog over the control would hold it forever). */
export async function clickInPage(page: Page, what: string, control: Locator): Promise<void> {
    const clicked = await control.click({ timeout: waitBudget() }).then(() => true, () => false);
    if (clicked) return;
    await throwIfOutOfTime(page, what);
    throw new Error(`${what}: ` + JSON.stringify(await floorReport(page), null, 1));
}

/**
 * A walk's own record of the turns it spent, so that a walk which runs the
 * test's budget out says whether it was SLOW (turns kept landing, each one
 * long: a loaded box) or STALLED (the last turn never came back).
 */
export class WalkClock {
    private readonly started = Date.now();
    private last = this.started;
    private readonly turnMs: number[] = [];

    constructor(private readonly page: Page, private readonly walk: string) {}

    /** A turn landed. */
    turn(): void {
        const now = Date.now();
        this.turnMs.push(now - this.last);
        this.last = now;
    }

    progress(): Record<string, unknown> {
        const now = Date.now();
        const sorted = [...this.turnMs].sort((a, b) => a - b);
        const median = sorted.length > 0 ? sorted[Math.floor(sorted.length / 2)] : 0;
        const sinceLastTurnMs = now - this.last;
        return {
            walk: this.walk,
            verdict: sinceLastTurnMs > Math.max(10_000, 3 * median) ? 'stalled' : 'slow',
            turns: this.turnMs.length,
            elapsedMs: now - this.started,
            medianTurnMs: median,
            slowestTurnMs: sorted.at(-1) ?? 0,
            sinceLastTurnMs,
        };
    }

    /** Between turns: report and stop if the test's budget is nearly spent. */
    check(): Promise<void> {
        return throwIfOutOfTime(this.page, this.walk, () => this.progress());
    }
}

/**
 * Has the leader left floor one by its stairs? Floor two is built, or the
 * leader stands on the visible staircase, which is where the store leaves
 * them from the step until the rebuild (the stairs halt the turn loop and
 * sync entities first). The second half is what a walk must recognise: a
 * route from ON the stairs to the stairs is the empty step '', and
 * `tutorial-rescue:86` read exactly that (2026-10-17, load ~26) when the
 * step's own report had come back too early to see the advance.
 */
export function stairsTaken(page: Page): Promise<boolean> {
    return page.evaluate(() => {
        const api = (window as any).__pmdTestApi;
        if (api.tutorialState()?.floor === 2) return true;
        const at = api.dungeonState().player?.position;
        return !!at && api.stairs().some((tile: { x: number; y: number; hidden: boolean }) =>
            !tile.hidden && tile.x === at.x && tile.y === at.y);
    });
}

/** The stairs were taken: wait for floor two, reporting if the test's budget runs out first. */
export async function awaitFloorTwo(page: Page): Promise<void> {
    const built = await page.waitForFunction(() => (window as any).__pmdTestApi.tutorialState()?.floor === 2,
        undefined, { timeout: waitBudget() }).then(() => true, () => false);
    if (!built) await throwIfOutOfTime(page, 'waiting for floor two after the stairs');
    if (!built) throw new Error('floor two was not built: ' + JSON.stringify(await floorReport(page), null, 1));
}

/**
 * Press the step from the tile beside the stairs onto them, and say what the
 * floor did with it.
 *
 * Not `takeTurn`: the stairs halt this floor's turn loop before its round
 * ends, so no turn counter says the step landed. The floor does, through
 * `stairsTaken`, which is asked FIRST at every point here: whatever else the
 * press appears to have done, a leader on the stairs is a floor being left.
 * The press can also spend some other turn (a confused stumble) or never be
 * taken (a refused step, or a press that has not registered within the
 * retry bound on a loaded box). So this answers rather than waits:
 *  - 'floor': the stairs took the leader and floor two is built;
 *  - 'turn': this floor spent a turn or opened a story box, which the walk
 *    reads (`readStory`) before it routes again;
 *  - 'dropped': the prompt has not taken the press (yet). The walk goes
 *    round again, and its own `stairsTaken` check catches one that lands late.
 * `readStory` has the leader at an open, uncaptured prompt before this runs.
 */
export async function stepOntoStairs(page: Page, key: string): Promise<'floor' | 'turn' | 'dropped'> {
    const before: number = await page.evaluate(() => (window as any).__pmdTestApi.dungeonState().turnNumber);
    await page.keyboard.press(key);
    // The open prompt takes a press within a frame or two, so one still open
    // after this retry bound (takeTurn's landed bound) has not been taken.
    const moved = await page.waitForFunction(turn => {
        const api = (window as any).__pmdTestApi;
        return api.tutorialState()?.floor === 2 || !!document.querySelector('app-story-text-dialog') ||
            api.dungeonState().turnNumber !== turn || !api.playerPromptOpen();
    }, before, { timeout: 3_000 }).then(() => true, () => false);
    if (await stairsTaken(page)) {
        await awaitFloorTwo(page);
        return 'floor';
    }
    if (!moved) return 'dropped';
    // The action resolves into one of: the stairs taken, this floor's round
    // ended (or a box opened), the same prompt back (a refused step), or the
    // run over.
    const resolved = await page.waitForFunction(turn => {
        const api = (window as any).__pmdTestApi;
        const state = api.dungeonState();
        const at = state.player?.position;
        const onStairs = !!at && api.stairs().some((tile: { x: number; y: number; hidden: boolean }) =>
            !tile.hidden && tile.x === at.x && tile.y === at.y);
        return api.tutorialState()?.floor === 2 || onStairs || !!document.querySelector('app-story-text-dialog') ||
            state.turnNumber !== turn || !state.dungeonActive || api.playerPromptOpen();
    }, before, { timeout: waitBudget() }).then(() => true, () => false);
    if (!resolved) await throwIfOutOfTime(page, 'the stairs step never resolved');
    if (await stairsTaken(page)) {
        await awaitFloorTwo(page);
        return 'floor';
    }
    const outcome = await page.evaluate(turn => {
        const state = (window as any).__pmdTestApi.dungeonState();
        if (!state.dungeonActive) return 'ended' as const;
        return document.querySelector('app-story-text-dialog') || state.turnNumber !== turn ? 'turn' as const : 'dropped' as const;
    }, before);
    if (outcome === 'ended') {
        throw new Error('the run ended under the stairs step: ' + JSON.stringify(await floorReport(page), null, 1));
    }
    return outcome;
}

/**
 * Would pressing `key` put the leader on a visible staircase? Asked of the
 * routed step itself, against EVERY staircase the floor shows, rather than
 * as a distance from the first one: a step onto any of them leaves the floor,
 * and a walk that must do something first (read the Journal) has to know
 * before it presses, not after.
 */
export function stepEntersStairs(page: Page, key: string): Promise<boolean> {
    return page.evaluate(k => {
        const api = (window as any).__pmdTestApi;
        const delta: Record<string, [number, number]> = {
            ArrowRight: [1, 0], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowUp: [0, -1],
        };
        const step = delta[k];
        const at = api.dungeonState().player?.position;
        if (!step || !at) return false;
        const to = { x: at.x + step[0], y: at.y + step[1] };
        return api.stairs().some((tile: { x: number; y: number; hidden: boolean }) =>
            !tile.hidden && tile.x === to.x && tile.y === to.y);
    }, key);
}

/** The coach's tips this floor has spoken, in order (`tutorialState().firedTips`). */
export function firedTips(page: Page): Promise<string[]> {
    return page.evaluate(() => (window as any).__pmdTestApi.tutorialState()?.firedTips ?? []);
}

/**
 * The next keypress toward `goal` (the visible stairs when null): a route
 * around living wildlife where there is one, and THROUGH it when there is not
 * (an enemy holding the only corridor), with `attack` set when the next tile
 * is an enemy's. A press INTO an occupied tile only turns the leader to face
 * it and spends no turn (`DungeonPlayer.canMoveToWithDiagonalChecks`), so the
 * walker swings (Space) at that step instead, and fights through.
 * `avoidStairs` keeps a walk that is not meant to leave the floor off the
 * staircase. Null when there is no route at all; the key is '' only when the
 * leader already stands on `goal` — for the stairs, `stairsTaken` is true
 * then, and every stairs walk asks that before it routes.
 */
export async function routeStep(page: Page, goal: { x: number; y: number } | null, avoidStairs: boolean):
    Promise<{ key: string; attack: boolean } | null> {
    return page.evaluate(({ goal, avoidStairs }) => {
        const api = (window as any).__pmdTestApi;
        const state = api.dungeonState();
        const start = state.player.position;
        const stairs: { x: number; y: number; hidden: boolean }[] = api.stairs();
        const target = goal ?? stairs.find(tile => !tile.hidden);
        if (!target) throw new Error('the tutorial floor has no stairs');
        const enemies = new Set(state.enemies.filter((enemy: { hp: number }) => enemy.hp > 0)
            .map((enemy: { x: number; y: number }) => `${enemy.x},${enemy.y}`));
        const steps = [
            { key: 'ArrowRight', x: 1, y: 0 }, { key: 'ArrowDown', x: 0, y: 1 },
            { key: 'ArrowLeft', x: -1, y: 0 }, { key: 'ArrowUp', x: 0, y: -1 },
        ];
        const route = (avoidEnemies: boolean) => {
            const seen = new Set([`${start.x},${start.y}`]);
            const queue = [{ ...start, first: '' }];
            for (let i = 0; i < queue.length; i++) {
                const at = queue[i];
                if (at.x === target.x && at.y === target.y) return at.first;
                for (const step of steps) {
                    const pos = { x: at.x + step.x, y: at.y + step.y };
                    const id = `${pos.x},${pos.y}`;
                    if (seen.has(id) || (avoidEnemies && enemies.has(id))) continue;
                    if (avoidStairs && stairs.some(tile => tile.x === pos.x && tile.y === pos.y)) continue;
                    seen.add(id);
                    if (api.tileAt(pos.x, pos.y)?.walkableForLeader) {
                        queue.push({ ...pos, first: at.first || step.key });
                    }
                }
            }
            return null;
        };
        const key = route(true) ?? route(false);
        if (key === null) return null;
        const next = steps.find(step => step.key === key);
        return { key, attack: !!next && enemies.has(`${start.x + next.x},${start.y + next.y}`) };
    }, { goal, avoidStairs });
}

/**
 * One routed turn of a walk: face and swing at an occupied next step, step
 * otherwise. Throws with the floor's account when the floor does not take
 * the turn, so a refused step can never be pressed for the rest of the test.
 */
export async function takeRoutedTurn(page: Page, step: { key: string; attack: boolean }, walk: string): Promise<void> {
    if (step.attack) {
        await page.keyboard.press(step.key);
        await nextFrame(page);
    }
    if (!(await takeTurn(page, () => page.keyboard.press(step.attack ? 'Space' : step.key)))) {
        throw new Error(`${walk}: a ${step.attack ? 'swing' : 'step'} (${step.key}) was not accepted: ` +
            JSON.stringify(await floorReport(page), null, 1));
    }
}

/**
 * Walk onto the authored pickup at `goal` until the floor no longer holds it,
 * one real keyboard turn at a time, and never onto the stairs.
 *
 * This loop used to route as if the floor were empty and ignore what
 * `takeTurn` answered. When wildlife stood on its next tile (on or beside the
 * apple: the fight comes to the leader), the arrow only turned the leader to
 * face it, no turn passed, so the enemy never moved either, and the walk
 * pressed the same refused step for the rest of the test's 90s. The page at
 * the timeout read B1F, in combat, no dialog (2026-10-17). Now it routes
 * around living wildlife, fights through when it must, fails on a turn the
 * floor does not take, and reports before the test's budget runs out.
 *
 * A leader standing ON the pickup with the item still there is a pickup that
 * did not happen (the owner's apple report, #2696, fixed separately): that
 * fails here by name rather than walking in place.
 */
export async function walkOntoPickup(page: Page, journal: { value: boolean }, goal: { x: number; y: number }): Promise<void> {
    const clock = new WalkClock(page, 'the walk to the authored tutorial pickup');
    for (let turn = 0; turn < 120; turn++) {
        await clock.check();
        await readStory(page, journal);
        const remains = await page.evaluate(at => (window as any).__pmdTestApi.floorItems().items
            .some((item: { x: number; y: number }) => item.x === at.x && item.y === at.y), goal);
        if (!remains) return;
        const step = await routeStep(page, goal, true);
        expect(step, 'the authored tutorial pickup has a walkable route').toBeTruthy();
        expect(step!.key, 'the leader stands on the authored pickup, and it is still on the floor (#2696)').not.toBe('');
        await takeRoutedTurn(page, step!, 'the walk to the authored tutorial pickup');
        clock.turn();
        await nextFrame(page);
    }
    throw new Error('the pickup walk spent 120 turns without reaching the authored pickup: ' +
        JSON.stringify(clock.progress()));
}

/**
 * A save that woke on the beach but never answered the lost child's plea,
 * with a Partner: the square, entered again over it, sends it straight on to
 * the beach (`beachOwed`), where the plea plays alone, with no cold open.
 * Reads up to the plea's reply and no further: resolves with "Let's go."
 * showing (Enter on a visible choice would pick its default).
 *
 * The entry is `__pmdTestApi.reenterScene` (2026-10-18). It used to be a
 * walk: the south road out to the Landing and ArrowUp back into the square,
 * ~25s on a CI runner for a district load and a 250px walk that no spec
 * using this was about. The square's road is `landing-round-trip`'s.
 */
export async function enterBeachPlea(page: Page): Promise<Locator> {
    expect(await page.evaluate(() => (window as any).__pmdTestApi.currentScene())).toBe('HubWorldScene');
    expect(await page.evaluate(() => (window as any).__pmdTestApi.reenterScene())).toBe(true);
    await waitInPage(page, 'waiting for BeachIntroScene', () => (window as any).__pmdTestApi.currentScene() === 'BeachIntroScene');
    const go = page.getByRole('button', { name: "Let's go.", exact: true });
    for (let line = 0; line < 6 && !(await go.isVisible()); line++) await advanceReadyLine(page);
    await expect(go).toBeVisible();
    return go;
}
