/**
 * Lugia finale acceptance (doc 15 A1-9): the real Surrounded Sea boss floor,
 * read and fought through the player's own controls.
 *
 * Fixture preconditions, declared not earned: every Act 1 beat except
 * `act1.lugia`, the Charter onboarding, and a level-100 leader with a
 * Pikachu partner. Lugia and Act 1 completion stay absent until the fight
 * earns them. The boss is beaten by real `useMove` submissions, checked
 * against the engine's damage log, and is never removed or force-won.
 * `stageEnemy` only puts the living body in front of the leader.
 * The reward delta is read across the outro's one `awardMoney`, the
 * Surrounded Sea's share of the boss reward curve (`bossStoryRewardMoney`
 * of its dungeon level), and the line names that sum. Two
 * screenshots, the gray sea and the healed sea, are attached for review;
 * the graypatch has no alpha census, so this spec does not invent one.
 */
import { createHash } from 'node:crypto';
import type { ElementHandle, Page } from '@playwright/test';
import { test, expect } from '../helpers/fixtures';
import { enterBossFloor, HUB_ENTRY_BEATS } from '../helpers/boot';
import EN from '../../public/i18n/en.json';
import { advanceReadyLine, plainStoryText } from '../helpers/tutorial-story';
import { ACT1_CAMPAIGN } from '@pmd-app/features/story/lib/campaigns/act1.campaign';
import { bossRewardLine, bossRewardMoney } from '../helpers/boss-reward';

const COPY = EN.story.act1.lugia;
/** Lugia's reward: the curve at the Surrounded Sea's dungeon level, and the line that names it. */
const REWARD = bossRewardMoney('surrounded-sea');
const REWARD_LINE = bossRewardLine(COPY.reward['1'], 'surrounded-sea');
// This is finale presentation/combat acceptance. Prior beats are declared
// fixture preconditions, not earned Act1 progression: every Act 1 beat but
// Lugia's, and the Guild induction's separate Hub charter onboarding, so its
// Team Log does not hold finale input. The test's warm reset spends them
// (`resetOptions`); no square rebuild, since the test leaves the square for
// the gate at once and nothing the launch reads is cached at its create.
const PRIOR_BEATS = ACT1_CAMPAIGN.beats.filter(beat => beat.id !== 'act1.lugia').map(beat => beat.id);
test.use({ resetOptions: { beats: [...HUB_ENTRY_BEATS, ...PRIOR_BEATS, 'square.charter'] } });
const portraitDigests = new Map<string, string>();
let requestedLine: { text: string; speaker?: { name: string; dex: string; trait?: string } } | null = null;
interface RosterEntry { id: string; species: string; partySlot: number; level: number; iq?: number }
interface CombatPlayer { position: { x: number; y: number }; direction: string }
interface DungeonState {
    bossCount: number; turnNumber: number; endReason: string | null;
    player: CombatPlayer | null;
    enemies: { id: string; x: number; y: number; hp: number }[];
}
interface Hit { entityId: string; damage: number; remainingHp: number }
interface LugiaApi {
    assetUrl(path: string): string;
    arrange<T>(work: () => Promise<T>): Promise<T>;
    getRoster(): Promise<RosterEntry[]>;
    recruitPartner(species: string): Promise<RosterEntry>;
    updateRosterEntry(id: string, patch: { level: number; xp: number; iq: number; moves: string[] }): Promise<void>;
    getStoryRecord(): Promise<{ beats: Record<string, boolean> } | null>;
    bossEncounter(): { dungeonId: string; firstVisit: boolean } | null;
    dungeonEnemies(): { id: string; species: string; hp: number }[];
    dungeonState(): DungeonState;
    playerPromptReady(): boolean;
    currentScene(): string;
    resetLifecycleState(): unknown;
    shopCheckoutDiagnostics(): unknown;
    phaserLoop(): unknown;
    cameraEffects(): unknown;
    runState(): unknown;
    turnPacing(): unknown;
    hasOpenDialogs(): boolean;
    playerDebugFlags(): { turnLocked: boolean | null };
    stageEnemy(id: string, x: number, y: number): boolean;
    useMove(name: string): void;
    damageLog(): Hit[];
    clearDamageLog(): void;
    shopState(): { runMoney: number };
}
const DELTAS: Readonly<Record<string, readonly [number, number]>> = {
    up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0],
    'up-left': [-1, -1], 'up-right': [1, -1],
    'down-left': [-1, 1], 'down-right': [1, 1],
};
function state(page: Page): Promise<DungeonState> {
    return page.evaluate(() => (window as unknown as { __pmdTestApi: LugiaApi }).__pmdTestApi.dungeonState());
}
function money(page: Page): Promise<number> {
    return page.evaluate(() => (window as unknown as { __pmdTestApi: LugiaApi }).__pmdTestApi.shopState().runMoney);
}

/** This browser-owned reader copies actual native state; no game fields change. */
function nativeClockReader() {
    return () => {
        const api = (window as unknown as {
            __pmdTestApi?: { dungeonNativeStage?(): unknown };
        }).__pmdTestApi;
        if (!api?.dungeonNativeStage) return { available: false, reason: 'Guarded native stage API unavailable' };
        return api.dungeonNativeStage() as { available: boolean } | null;
    };
}

async function startNativeTimeline(page: Page) {
    const reader = await page.evaluateHandle(nativeClockReader);
    try {
        const owner = await page.evaluateHandle(read => {
            const samples: { at: number; label: string; state: ReturnType<typeof read> }[] = [];
            let closed = false, raf = 0, frames = 0;
            const sample = (label: string) => {
                if (samples.length >= 96) return;
                samples.push({ at: performance.now(), label, state: read() });
            };
            sample('boss-defeated-before-aftermath');
            const tick = () => {
                if (closed || samples.length >= 96) return;
                if (++frames % 12 === 0) sample('render-frame');
                raf = requestAnimationFrame(tick);
            };
            // A missing debug entrypoint is evidence, not a reason to invent one.
            if (samples[0].state?.available) raf = requestAnimationFrame(tick);
            return {
                mark(label: string) { if (!closed) sample(label); },
                stop() {
                    closed = true;
                    cancelAnimationFrame(raf);
                    return samples;
                },
            };
        }, reader);
        return { owner, reader };
    } catch (error) {
        await reader.dispose();
        throw error;
    }
}

/**
 * The page side of `readLine`'s checks, in ONE call: frame by frame for at
 * most `sliceMs`, does the box show `text` with the turn locked and no reply
 * offered, under the speaker's name and portrait (the SHA-256 of the bytes
 * the rendered <img> holds, which the real loader decodes from the CDN into a
 * blob URL), or with no portrait for narration? Answers 'ok', or the last
 * check that held out, so a failure names it. Closes over nothing: it is
 * serialised into the page.
 */
async function lineShown({ text, name, digest, sliceMs }:
    { text: string; name: string | null; digest: string | null; sliceMs: number }): Promise<string> {
    const w = window as any;
    const digests: Map<string, string> = w.__pmdPortraitDigests ??= new Map<string, string>();
    const normalise = (value: string | null | undefined) => (value ?? '').replace(/\s+/g, ' ').trim();
    const visible = (el: Element | null) => !!el && (el as HTMLElement).checkVisibility() &&
        el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().height > 0;
    const check = async (): Promise<string> => {
        const box = document.querySelector('app-story-text-dialog');
        if (!visible(box)) return 'no story box showing';
        const shown = box!.querySelector('.story-line-sizer')?.getAttribute('data-text') ?? null;
        if (shown !== text) return `the box shows ${JSON.stringify(shown)}`;
        if (w.__pmdTestApi.playerDebugFlags().turnLocked !== true) return 'the turn is not locked under the line';
        if (box!.querySelector('.choice-option')) return 'the line offers a reply';
        if (!visible(box!.querySelector('button.advance-hint'))) return 'no Continue showing';
        if (name === null) return box!.querySelector('.portrait-frame') ? 'narration shows a portrait' : 'ok';
        const speaker = normalise(box!.querySelector('.speaker-name')?.textContent);
        if (speaker !== name) return `the speaker reads ${JSON.stringify(speaker)}`;
        const image = box!.querySelector('.portrait-image') as HTMLImageElement | null;
        if (!image || !visible(image)) return 'no portrait showing';
        if (!image.complete || image.naturalWidth <= 0 || image.naturalHeight <= 0) return 'the portrait has not decoded';
        let rendered = digests.get(image.currentSrc);
        if (!rendered) {
            const response = await fetch(image.currentSrc);
            if (!response.ok) throw new Error('Rendered portrait cannot be read');
            const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', await response.arrayBuffer()));
            rendered = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
            digests.set(image.currentSrc, rendered);
        }
        return rendered === digest ? 'ok' : `the portrait's bytes are ${rendered}, not ${digest}`;
    };
    const deadline = Date.now() + sliceMs;
    while (true) {
        const result = await check();
        if (result === 'ok' || Date.now() >= deadline) return result;
        await new Promise(resolve => requestAnimationFrame(resolve));
    }
}

/** The SHA-256 of a speaker's authentic CDN portrait, fetched once per face. */
async function portraitDigest(page: Page, speaker: { name: string; dex: string; trait?: string }): Promise<string> {
    const face = `${speaker.dex}/${speaker.trait ?? 'Normal'}`;
    let expected = portraitDigests.get(face);
    if (!expected) {
        const url = await page.evaluate(({ dex, trait }) => (window as unknown as {
            __pmdTestApi: LugiaApi;
        }).__pmdTestApi.assetUrl(`portraits/${dex}/0000/${trait}.png`),
        { dex: speaker.dex, trait: speaker.trait ?? 'Normal' });
        const source = await page.request.get(url);
        expect(source.ok(), `${speaker.name}'s authentic portrait is available`).toBe(true);
        expected = createHash('sha256').update(await source.body()).digest('hex');
        portraitDigests.set(face, expected);
    }
    return expected;
}

/**
 * Read a specific real authored line: its text, the locked turn, no reply,
 * and its speaker's name and portrait bytes, checked in one in-page wait
 * (`lineShown`); then `advanceReadyLine` finishes the crawl if it is still
 * typing, checks the finished line shows `text`, and acknowledges it. A line
 * that progresses on its own before a press is acknowledged by that, and no
 * second Enter goes blind. It was a dozen round trips a line and two
 * `ElementHandle.press`es (~0.8s each), twelve lines a run (2026-10-22).
 */
async function readLine(page: Page, line: string, speaker?: { name: string; dex: string; trait?: string }): Promise<void> {
    const text = plainStoryText(line);
    requestedLine = { text, speaker };
    const digest = speaker ? await portraitDigest(page, speaker) : null;
    await expect.poll(() => page.evaluate(lineShown, { text, name: speaker?.name ?? null, digest, sliceMs: 2_000 }), {
        message: `the box shows ${JSON.stringify(text)}${speaker ? ` from ${speaker.name}` : ''}, ready to read`,
        intervals: [0],
    }).toBe('ok');
    expect(await advanceReadyLine(page, { shows: text })).toBe('read');
}

/**
 * From the boss's last hit to the outro's first box. The knockout's EXP is
 * paid before the body leaves the board, and a member it lifts to a level
 * that teaches a move, with four known, is asked which to forget. The outro
 * waits behind that answer, so no line comes while the prompt is up. Whether
 * one opens is the EXP balance's to say (nightly 2026-12-26: a new award took
 * the partner to Lv 8, Double Team), so each prompt is answered as it
 * comes, keeping the four, until the box is up.
 */
async function keepMovesUntilTheOutro(page: Page): Promise<void> {
    while (true) {
        const shown = await page.waitForFunction(() => {
            const up = (el: Element | null) => (el?.checkVisibility() ? el : null);
            return up(document.querySelector('app-story-text-dialog')) ??
                up(document.querySelector('app-move-replace-dialog .skip'));
        }, undefined, { timeout: 10_000 });
        const element = shown.asElement() as ElementHandle<HTMLElement>;
        if (await element.evaluate(el => el.matches('app-story-text-dialog'))) return;
        await element.click();
        await element.waitForElementState('hidden');
    }
}

test('Lugia is defeated through combat, explains the gray sea and completes Act1', async ({ game }) => {
    // Two floor builds (the gate's floor, then the arena), sixteen story lines
    // each read through the real box with its portrait checked byte for byte,
    // a real fight and the three-second heal: 43s on the operator's box, past
    // 90s on the CI runner, which runs about twice as slow (run 39111310747).
    test.slow();
    const { page } = game;
    requestedLine = null;
    let nativeTimeline: Awaited<ReturnType<typeof startNativeTimeline>> | undefined;
    const timelineErrors: string[] = [];
    try {
    await game.skipWithoutAssets();
    // A strong roster is a declared precondition too (the beats are the reset's).
    // Written with Phaser's loop asleep (`arrange`), not on the standing square.
    const arranged = await page.evaluate(async () => {
        const api = (window as unknown as { __pmdTestApi: LugiaApi }).__pmdTestApi;
        return api.arrange(async () => {
            const partner = await api.recruitPartner('Pikachu');
            const leader = (await api.getRoster()).find(entry => entry.partySlot === 0);
            if (!leader) throw new Error('Real starter leader is missing');
            await api.updateRosterEntry(leader.id, { level: 100, xp: 100 ** 3, iq: 0, moves: ['Thunderbolt'] });
            return { leader: (await api.getRoster()).find(entry => entry.id === leader.id),
                partner, story: await api.getStoryRecord() };
        });
    });
    expect(arranged.leader).toMatchObject({ level: 100, iq: 0 });
    expect(arranged.partner).toMatchObject({ species: 'Pikachu', partySlot: 1 });
    expect(arranged.story?.beats['spine.act1.lugia']).not.toBe(true);
    expect(arranged.story?.beats['spine.act1.complete']).not.toBe(true);

    await enterBossFloor(page, 'surrounded-sea', 2492009);
    expect(await page.evaluate(() => (window as unknown as {
        __pmdTestApi: LugiaApi;
    }).__pmdTestApi.bossEncounter())).toMatchObject({ dungeonId: 'surrounded-sea', firstVisit: true });
    const partner = { name: 'Pikachu', dex: '0025' };
    const lugia = { name: 'Lugia', dex: '0249' };
    await readLine(page, COPY.approach['1'], { ...partner, trait: 'Worried' });
    await test.info().attach('Lugia gray sea challenge', {
        body: await page.screenshot(), contentType: 'image/png',
    });
    for (const key of ['1', '2', '3', '4'] as const) await readLine(page, COPY.challenge[key], { ...lugia, trait: 'Angry' });
    try {
        await expect.poll(() => page.evaluate(() => (window as unknown as {
            __pmdTestApi: LugiaApi;
        }).__pmdTestApi.playerPromptReady())).toBe(true);
    } catch (error) {
        try {
            const facts = await page.evaluate(() => {
                const api = (window as unknown as { __pmdTestApi: LugiaApi }).__pmdTestApi;
                return { scene: api.currentScene(), lifecycle: api.resetLifecycleState(),
                    checkout: api.shopCheckoutDiagnostics(), player: api.playerDebugFlags(),
                    run: api.runState(), dungeon: api.dungeonState(), encounter: api.bossEncounter(),
                    loop: api.phaserLoop(), camera: api.cameraEffects(), pacing: api.turnPacing(),
                    openDialogs: api.hasOpenDialogs() };
            });
            await test.info().attach('Lugia combat prompt failure facts', {
                body: JSON.stringify(facts, null, 2), contentType: 'application/json',
            });
        } catch (diagnosticError) {
            await test.info().attach('Lugia failure diagnostic error', {
                body: String(diagnosticError), contentType: 'text/plain',
            }).catch(() => undefined);
        }
        throw error;
    }
    const living = await state(page);
    expect(living.bossCount).toBe(1);
    expect(living.enemies).toHaveLength(1);
    const boss = living.enemies[0];
    expect(boss.hp).toBeGreaterThan(0);
    expect(await page.evaluate(() => (window as unknown as {
        __pmdTestApi: LugiaApi;
    }).__pmdTestApi.dungeonEnemies())).toEqual([
        expect.objectContaining({ id: boss.id, species: 'Lugia', hp: boss.hp }),
    ]);
    await page.evaluate(() => (window as unknown as { __pmdTestApi: LugiaApi }).__pmdTestApi.clearDamageLog());

    // Each attempt submits ONE real action. Positioning is the existing host/
    // solo fixture seam; HP, defeat, victory and the outro remain real engine work.
    for (let attempt = 0; attempt < 4 && (await state(page)).bossCount > 0; attempt++) {
        const before = await state(page);
        if (!before.player) throw new Error('Actual combat player is missing');
        const delta = DELTAS[before.player.direction];
        if (!delta) throw new Error('Unknown actual player direction');
        const x = before.player.position.x + delta[0];
        const y = before.player.position.y + delta[1];
        const current = before.enemies.find(enemy => enemy.id === boss.id);
        if (!current) throw new Error('Live Lugia body disappeared before an attack');
        if (current.x !== x || current.y !== y) {
            expect(await page.evaluate(({ id, x, y }) => (window as unknown as {
                __pmdTestApi: LugiaApi;
            }).__pmdTestApi.stageEnemy(id, x, y), { id: boss.id, x, y })).toBe(true);
        }
        await page.evaluate(() => (window as unknown as { __pmdTestApi: LugiaApi }).__pmdTestApi.useMove('Thunderbolt'));
        await expect.poll(() => page.evaluate(turn => {
            const api = (window as unknown as { __pmdTestApi: LugiaApi }).__pmdTestApi;
            const now = api.dungeonState();
            return now.bossCount === 0 || (now.turnNumber > turn && api.playerPromptReady());
        }, before.turnNumber)).toBe(true);
    }
    expect((await state(page)).bossCount).toBe(0);
    const hits = await page.evaluate(id => (window as unknown as {
        __pmdTestApi: LugiaApi;
    }).__pmdTestApi.damageLog().filter(hit => hit.entityId === id), boss.id);
    expect(hits.some(hit => hit.damage > 0 && hit.remainingHp < boss.hp)).toBe(true);
    expect(hits.some(hit => hit.remainingHp <= 0)).toBe(true);
    await test.info().attach('Lugia actual combat damage', {
        body: JSON.stringify({ before: boss, hits }, null, 2), contentType: 'application/json',
    });

    try { nativeTimeline = await startNativeTimeline(page); }
    catch (error) { timelineErrors.push('start: ' + String(error)); }
    await keepMovesUntilTheOutro(page);
    for (const key of ['1', '2', '3', '4', '5'] as const) {
        await readLine(page, COPY.aftermath[key], { ...lugia, trait: key === '1' || key === '2' ? 'Sad' : 'Normal' });
    }
    await nativeTimeline?.owner.evaluate(owner => owner.mark('aftermath5-accepted'))
        .catch(error => timelineErrors.push('aftermath5 mark: ' + String(error)));
    // The actual 3-second heal precedes Lugia's first healed line. The anonymous
    // graypatch Rectangle has no honest alpha census; retain rendered evidence.
    await expect(page.locator('app-story-text-dialog .story-line-sizer'))
        .toHaveAttribute('data-text', plainStoryText(COPY.healed['1']));
    await nativeTimeline?.owner.evaluate(owner => { owner.mark('healed1-visible'); owner.stop(); })
        .catch(error => timelineErrors.push('healed1 mark: ' + String(error)));
    await test.info().attach('Lugia healed sea', {
        body: await page.screenshot(), contentType: 'image/png',
    });
    // Lugia names the graypatch and points at the other Keepers (#5072 R45).
    for (const key of ['1', '2', '3', '4'] as const) await readLine(page, COPY.healed[key], lugia);
    const beforeReward = await money(page);
    await readLine(page, COPY.aftermath['6'], partner);
    await expect(page.locator('app-story-text-dialog .story-line-sizer'))
        .toHaveAttribute('data-text', plainStoryText(REWARD_LINE));
    expect(await money(page)).toBe(beforeReward + REWARD);
    await readLine(page, REWARD_LINE);
    await expect.poll(() => page.evaluate(async () => {
        const record = await (window as unknown as { __pmdTestApi: LugiaApi }).__pmdTestApi.getStoryRecord();
        return { lugia: record?.beats['spine.act1.lugia'], complete: record?.beats['spine.act1.complete'] };
    })).toEqual({ lugia: true, complete: true });
    await expect.poll(async () => (await state(page)).endReason).toBe('clear');
    // Replay/duplicate-award proof is not claimed here. It needs the actually
    // earned saved clear, not a fabricated completion beat or forced victory.
    } catch (error) {
        try {
            const facts = await page.evaluate(async () => {
                const api = (window as unknown as { __pmdTestApi: LugiaApi }).__pmdTestApi;
                return { scene: api.currentScene(), lifecycle: api.resetLifecycleState(),
                    checkout: api.shopCheckoutDiagnostics(), player: api.playerDebugFlags(),
                    run: api.runState(), dungeon: api.dungeonState(), encounter: api.bossEncounter(),
                    loop: api.phaserLoop(), camera: api.cameraEffects(), pacing: api.turnPacing(),
                    openDialogs: api.hasOpenDialogs(), hits: api.damageLog(),
                    money: api.shopState().runMoney, story: await api.getStoryRecord() };
            });
            const reader = await page.evaluateHandle(nativeClockReader);
            let native;
            try { native = await reader.evaluate(read => read()); }
            finally { await reader.dispose(); }
            await test.info().attach('Lugia failed checkpoint facts', {
                body: JSON.stringify({ requestedLine, facts: { ...facts, native } }, null, 2), contentType: 'application/json',
            });
        } catch (diagnosticError) {
            await test.info().attach('Lugia checkpoint diagnostic error', {
                body: String(diagnosticError), contentType: 'text/plain',
            }).catch(() => undefined);
        }
        throw error;
    } finally {
        if (timelineErrors.length) {
            await test.info().attach('Lugia native timeline diagnostic errors', {
                body: JSON.stringify(timelineErrors), contentType: 'application/json',
            }).catch(() => undefined);
        }
        if (nativeTimeline) {
            try {
                const timeline = await nativeTimeline.owner.evaluate(owner => owner.stop());
                await test.info().attach('Lugia aftermath native timeline', {
                    body: JSON.stringify(timeline, null, 2), contentType: 'application/json',
                });
            } catch (timelineError) {
                await test.info().attach('Lugia native timeline diagnostic error', {
                    body: String(timelineError), contentType: 'text/plain',
                }).catch(() => undefined);
            } finally {
                await nativeTimeline.owner.dispose().catch(() => undefined);
                await nativeTimeline.reader.dispose().catch(() => undefined);
            }
        }
    }
});
