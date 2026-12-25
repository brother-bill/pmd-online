import { describe, beforeEach, afterEach, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
// Real Phaser cannot be imported under jsdom (see `phaser.mock.ts`), and the
// rig reaches for `Phaser.Scenes.Events` / `Phaser.Animations.Events`.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { AssetService } from '../../../../core/services/asset.service';
import MANIFEST from '../../../../../testing/fixtures/icon-manifest.json';
import {
    type FakePhaserScene,
    type FakeSprite,
} from '../../../../../testing/phaser-scene.fake';
import { BALANCE } from '../../../../shared/config/balance.config';
import { chatBubbleAnchor } from '../../../multiplayer/lib/chat/bubble-anchor';
import { ChatBubbleManager } from '../../../multiplayer/lib/chat/chat-bubbles';
import { overheadStackFor } from '../../../multiplayer/lib/chat/overhead-stack';
import { DEFAULT_PMD_STAT_STAGES } from '../../../../shared/lib/pokemon-data';
import { STATUS_META } from '../turn-system/status-engine';
import type { EntityStatus } from '../turn-system/entity-types';
import type { StatusType } from '../../../../shared/types/status';
import { SheetLoaderService } from '../../../../core/services/sheet-loader/sheet-loader.service';
import { StatusBadgeRig, type BadgeAnchor } from './status-badge-rig';
import { fakeBadgeScene } from './badge-scene.fake';

/**
 * The badge rig (design doc 30 §3.1, ticket A2).
 *
 * What is worth pinning here is everything a screenshot of one badge cannot
 * show. **Row order is the status table's, not arrival order** — two clients
 * watching the same poisoned, confused Pokémon must draw the same row, and
 * arrival order is per-client. **The row re-centres** when one of its badges
 * expires, which is the difference between a row and a list. **A status
 * cured while its atlas was in flight mounts nothing** — the load is async
 * and the turn loop is not going to wait for it. And **reduced motion keeps
 * the badge**: the failure mode of that setting is a player who can no
 * longer tell they are asleep.
 *
 * The manifest is the shipped one (`pnpm run emit:icon-manifest`), so the
 * frame sizes these scales divide by are the art's own.
 */

const HEAD_X = 100;
const HEAD_Y = 200;
const STEP = BALANCE.statusBadgePx + BALANCE.statusBadgeGapPx;

function setup(): { fake: FakePhaserScene; loader: SheetLoaderService; anchor: BadgeAnchor } {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        providers: [
            {
                provide: AssetService,
                useValue: { getAssetUrl: (path: string) => `https://cdn.test/${path}` },
            },
        ],
    });
    const fake = fakeBadgeScene();
    const loader = TestBed.inject(SheetLoaderService);
    fake.seedJson('sheet_icon_manifest', MANIFEST);
    loader.initFromCache(fake.scene, ['icon']);
    const anchor = {
        x: HEAD_X,
        y: HEAD_Y,
        alpha: 1,
        visible: true,
        height: 32,
        displayOriginY: 16,
        scaleY: 1,
        texture: { key: '__DEFAULT', frames: {}, getSourceImage: () => null },
        depth: 10,
        scene: fake.scene,
    } as unknown as BadgeAnchor;
    return { fake, loader, anchor };
}

function rigFor(
    fake: FakePhaserScene,
    loader: SheetLoaderService,
    anchor: BadgeAnchor,
    reducedMotion = false,
): StatusBadgeRig {
    return new StatusBadgeRig(fake.scene, anchor, { sheets: loader, reducedMotion });
}

/** Statuses in the shape the engine hands `updateStatusIndicator`. */
function statuses(...types: StatusType[]): EntityStatus[] {
    return types.map(type => ({ type, turnsLeft: 3, data: {} }));
}

/** Drain the rig's in-flight sheet loads (the fake completes them on start). */
function settle(): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, 0));
}

/** The badge row, in draw order, ignoring sprites already destroyed. */
function live(fake: FakePhaserScene): FakeSprite[] {
    return fake.sprites.filter(sprite => !sprite.destroyed);
}

function frameSide(key: string): number {
    return MANIFEST.sheets.find(sheet => sheet.key === key)!.frame_height;
}

const SLEEP = STATUS_META.sleep.icon;
const CONFUSE = STATUS_META.confusion.icon;

/** An entity's `stats`, in the slice the persistent arrows read. */
function stageStats(
    overrides: Partial<Record<string, number>> = {},
    travelSpeed = 1,
): { statStages: Record<string, number>; travelSpeed: number } {
    return { statStages: { ...DEFAULT_PMD_STAT_STAGES, ...overrides }, travelSpeed };
}

describe('status badge rig (doc 30 §3.1, A2)', () => {
    let fake: FakePhaserScene;
    let loader: SheetLoaderService;
    let anchor: BadgeAnchor;
    let rig: StatusBadgeRig;

    beforeEach(() => {
        ({ fake, loader, anchor } = setup());
        rig = rigFor(fake, loader, anchor);
    });

    it('loads a status sheet once, registering the flash and the idle loop', async () => {
        rig.setStatuses(statuses('sleep'));
        await settle();

        expect(fake.loads).toEqual([
            {
                kind: 'atlas',
                key: `sheet:icon:${SLEEP}`,
                urls: [`https://cdn.test/icon/${SLEEP}.png`, `https://cdn.test/icon/${SLEEP}.json`],
            },
        ]);
        // Two registrations of one strip: the arrival one-shot at 12 and the
        // row's loop at 8. Rate and repeat are both part of the anim key.
        expect(fake.createdAnims).toEqual([
            `sheet:icon:${SLEEP}:down@${BALANCE.statusBadgeFlashFps}`,
            `sheet:icon:${SLEEP}:down@${BALANCE.statusBadgeFps}r-1`,
        ]);
    });

    /*
     * The three below were the live-scene half of `e2e/tests/status-badges.
     * spec.ts`: nothing over a healthy head, sleep puts ONE visible, playing
     * `Sleep.None` badge up, and the per-tick `updateStatusIndicator` storm
     * does not stack a sprite per call. That the strip has more than one
     * frame to play is `status-badge-icons.spec.ts` (the shipped manifest).
     */
    it('draws nothing over a head with nothing wrong with it', async () => {
        rig.setStatuses([]);
        await settle();

        expect(fake.sprites).toEqual([]);
        expect(fake.loads).toEqual([]);
    });

    it('sleep puts one visible, playing Sleep.None badge over the head', async () => {
        expect(SLEEP).toBe('Sleep.None');
        rig.setStatuses(statuses('sleep'));
        await settle();

        const [badge, ...rest] = live(fake);
        expect(rest).toEqual([]);
        expect(badge.texture).toBe('sheet:icon:Sleep.None');
        // Visible, not a zero-alpha ghost
        expect(badge.visible).toBe(true);
        expect(badge.alpha).toBeGreaterThan(0);
        // Playing: the arrival flash first, then the row's idle loop
        expect(badge.played).toHaveLength(1);
        expect(badge.played[0]).toContain('sheet:icon:Sleep.None:down@');
        badge.emit('animationcomplete');
        expect(badge.played[1]).toContain('sheet:icon:Sleep.None:down@');
    });

    it('one status, one badge — re-sending the same row every tick adds nothing', async () => {
        for (let tick = 0; tick < 5; tick++) {
            rig.setStatuses(statuses('sleep'));
            await settle();
        }

        expect(live(fake)).toHaveLength(1);
        expect(fake.sprites).toHaveLength(1);
        expect(fake.loads).toHaveLength(1);
        expect(rig.row).toEqual(['sleep']);
    });

    it('flashes at full size over the head, then settles into the row', async () => {
        rig.setStatuses(statuses('sleep'));
        await settle();

        const badge = live(fake)[0];
        expect(badge.played).toEqual([`sheet:icon:${SLEEP}:down@${BALANCE.statusBadgeFlashFps}`]);
        // Full size = the sheet's own 32², not the 16 the row draws at.
        expect(badge.scaleX).toBe(1);
        expect(badge.x).toBe(HEAD_X);
        expect(badge.y).toBe(HEAD_Y - 16 - BALANCE.chatBubbleHeadGapPx);
        expect(badge.depth).toBe(anchor.depth + 1);

        badge.emit('animationcomplete');

        expect(badge.played[1]).toBe(`sheet:icon:${SLEEP}:down@${BALANCE.statusBadgeFps}r-1`);
        expect(badge.scaleX).toBe(BALANCE.statusBadgePx / frameSide(SLEEP));
        expect(badge.x).toBe(HEAD_X);
    });

    it('orders the row by the status table, not by arrival', async () => {
        rig.setStatuses(statuses('confusion'));
        await settle();
        rig.setStatuses(statuses('confusion', 'sleep'));
        await settle();

        // sleep is declared before confusion in STATUS_META; it arrived second.
        expect(rig.row).toEqual(['sleep', 'confusion']);
        const [confusion, sleep] = live(fake);
        expect(confusion.texture).toBe(`sheet:icon:${CONFUSE}`);
        expect(sleep.texture).toBe(`sheet:icon:${SLEEP}`);
    });

    it('stacks the row horizontally, centred on the head', async () => {
        rig.setStatuses(statuses('sleep', 'confusion'));
        await settle();
        for (const badge of live(fake)) badge.emit('animationcomplete');

        const xs = live(fake)
            .map(badge => badge.x)
            .sort((a, b) => a - b);
        expect(xs).toEqual([HEAD_X - STEP / 2, HEAD_X + STEP / 2]);
        // Integer positions: these are pixel-art frames on a 24px grid.
        for (const x of xs) expect(Number.isInteger(x)).toBe(true);
    });

    it('rides the sprite every postupdate, alpha included', async () => {
        rig.setStatuses(statuses('sleep'));
        await settle();
        const badge = live(fake)[0];
        badge.emit('animationcomplete');

        // Mid movement tween: the anchor has moved and faded (a hurt blink).
        (anchor as { x: number }).x = 148.4;
        (anchor as { y: number }).y = 96;
        (anchor as { alpha: number }).alpha = 0.5;
        fake.fireSceneEvent('postupdate');

        expect(badge.x).toBe(148);
        expect(badge.y).toBe(96 - 16 - BALANCE.chatBubbleHeadGapPx);
        expect(badge.alpha).toBe(0.5);
    });

    it('fades an expired badge out and re-centres what is left', async () => {
        rig.setStatuses(statuses('sleep', 'confusion'));
        await settle();
        for (const badge of live(fake)) badge.emit('animationcomplete');
        const [sleep, confusion] = fake.sprites;

        rig.setStatuses(statuses('confusion'));

        expect(rig.row).toEqual(['confusion']);
        // Faded, not blinked out — and then removed.
        expect(fake.tweenCalls.at(-1)).toMatchObject({
            alpha: 0,
            duration: BALANCE.statusBadgeFadeMs,
        });
        expect(sleep.destroyed).toBe(true);
        // The survivor takes the centre it now deserves.
        expect(confusion.x).toBe(HEAD_X);
    });

    it('caps the row, leaving the full list to the HUD chips and the log', async () => {
        rig.setStatuses(
            statuses('sleep', 'confusion', 'yawn', 'cringe', 'recharging', 'immobilized'),
        );
        await settle();

        expect(rig.row.length).toBe(BALANCE.statusBadgeMaxInRow);
        expect(live(fake).length).toBe(BALANCE.statusBadgeMaxInRow);
    });

    it('draws nothing when the sheet 404s', async () => {
        fake.failLoads(`sheet:icon:${SLEEP}`);

        rig.setStatuses(statuses('sleep'));
        await settle();

        expect(live(fake)).toEqual([]);
        expect(rig.row).toEqual([]);
    });

    it('mounts nothing for a status cured while its atlas was in flight', async () => {
        fake.deferLoads(true);
        rig.setStatuses(statuses('sleep'));
        await settle();

        rig.setStatuses([]);
        fake.flush();
        await settle();

        expect(live(fake)).toEqual([]);
        expect(rig.row).toEqual([]);
    });

    it('keeps the badge and drops the animation under reduced motion', async () => {
        rig = rigFor(fake, loader, anchor, true);
        rig.setStatuses(statuses('sleep'));
        await settle();

        const badge = live(fake)[0];
        expect(rig.row).toEqual(['sleep']);
        expect(badge.played).toEqual([]);
        expect(badge.frame).toBe(`${SLEEP}_000_000.png`);
        // No flash to settle out of: it is in its row slot from the start.
        expect(badge.scaleX).toBe(BALANCE.statusBadgePx / frameSide(SLEEP));
        expect(badge.x).toBe(HEAD_X);
    });

    it('does not settle a badge that expired mid-flash', async () => {
        // Cringe lasts one turn — it can be gone before its own arrival has
        // finished playing, and settling it then would cancel the fade and
        // start the idle loop on a sprite that is on its way out.
        rig.setStatuses(statuses('cringe'));
        await settle();
        const badge = fake.sprites[0];

        rig.setStatuses([]);
        badge.emit('animationcomplete');

        expect(badge.destroyed).toBe(true);
        expect(badge.played.length).toBe(1);
    });

    describe('stat-stage arrows', () => {
        it('pops one arrow per stat, coloured per doc 30 §3.1 and stacked', async () => {
            rig.showStatStageChange({ atk: 2, def: -2 });
            await settle();

            expect(fake.sprites.map(sprite => sprite.texture)).toEqual([
                'sheet:icon:Arrow_Up_Red.None',
                'sheet:icon:Arrow_Down_Blue.None',
            ]);
            // Two at once stack like the badge row does.
            expect(fake.sprites.map(sprite => sprite.x)).toEqual([
                HEAD_X - STEP / 2,
                HEAD_X + STEP / 2,
            ]);
        });

        it('rises and fades, then removes itself', async () => {
            rig.showStatStageChange({ spAtk: 2 });
            await settle();

            expect(fake.tweenCalls.at(-1)).toMatchObject({
                y: HEAD_Y - BALANCE.statusBadgeOffsetY - BALANCE.statStageArrowRisePx,
                alpha: 0,
                duration: BALANCE.statStageArrowMs,
            });
            expect(fake.sprites[0].destroyed).toBe(true);
        });

        it('fades in place under reduced motion', async () => {
            rig = rigFor(fake, loader, anchor, true);
            rig.showStatStageChange({ spAtk: 2 });
            await settle();

            expect(fake.sprites[0].played).toEqual([]);
            expect(fake.tweenCalls.at(-1)).toMatchObject({
                y: HEAD_Y - BALANCE.statusBadgeOffsetY,
                alpha: 0,
            });
        });

        it('ignores a stat that did not move, and one with no arrow', async () => {
            rig.showStatStageChange({ atk: 0, hp: 3 });
            await settle();

            expect(fake.sprites).toEqual([]);
        });
    });

    describe('persistent stat-stage badges', () => {
        /**
         * The gap the owner hit playtesting on 2026-09-20: a burned Pokémon
         * carries a badge until the burn ends, and a Pokémon at -2 Defence
         * carried NOTHING a second after the arrow faded. These stay for as
         * long as the stat is away from neutral.
         *
         * They are POLLED off the entity's live stats every `postupdate`
         * rather than pushed, because a stage is written from a dozen places
         * and none of them is a choke point — so every one of these drives
         * the rig the way the game does: mutate the stats, tick a frame.
         */
        const DEF_DOWN = 'Arrow_Down_Blue.None';

        /** A rig watching a mutable stats object, the way an entity's does. */
        function rigWatching(
            stats: { statStages: Record<string, number>; travelSpeed: number },
            reducedMotion = false,
        ): StatusBadgeRig {
            return new StatusBadgeRig(fake.scene, anchor, {
                sheets: loader,
                reducedMotion,
                stats: () => stats,
            });
        }

        it('keeps a looping arrow in the row for as long as the stat is down', async () => {
            const stats = stageStats({ def: 6 });
            rig = rigWatching(stats);
            fake.fireSceneEvent('postupdate');
            await settle();

            expect(rig.statStageRow).toEqual([DEF_DOWN]);
            const badge = live(fake)[0];
            // The row's quiet loop, and no arrival flash: the rising one-shot
            // already announced the change, and saying it twice is noise.
            expect(badge.played).toEqual([
                `sheet:icon:${DEF_DOWN}:down@${BALANCE.statusBadgeFps}r-1`,
            ]);
            expect(badge.scaleX).toBe(BALANCE.statusBadgePx / frameSide(DEF_DOWN));

            // Frames later it is still the same sprite — this is not a pop.
            fake.fireSceneEvent('postupdate');
            fake.fireSceneEvent('postupdate');
            await settle();

            expect(rig.statStageRow).toEqual([DEF_DOWN]);
            expect(badge.destroyed).toBe(false);
            expect(live(fake).length).toBe(1);
        });

        it('drops the arrow the moment the stage comes home', async () => {
            const stats = stageStats({ def: 6 });
            rig = rigWatching(stats);
            fake.fireSceneEvent('postupdate');
            await settle();
            const badge = live(fake)[0];

            // Whatever put it back — turns expiring, a Wonder Tile, the
            // stairs — the rig sees the number, not the event.
            stats.statStages['def'] = DEFAULT_PMD_STAT_STAGES.def;
            fake.fireSceneEvent('postupdate');

            expect(rig.statStageRow).toEqual([]);
            expect(fake.tweenCalls.at(-1)).toMatchObject({
                alpha: 0,
                duration: BALANCE.statusBadgeFadeMs,
            });
            expect(badge.destroyed).toBe(true);
        });

        it('aggregates every lowered stat into ONE arrow, coloured by the worst', async () => {
            // Screech + Sand-Attack + a Growl: four arrows would be wider
            // than the head. One down arrow, wearing the colour of the stat
            // that has fallen furthest (atk, -2 mainline stages).
            rig = rigWatching(stageStats({ atk: 6, def: 8, accuracy: 8 }));
            fake.fireSceneEvent('postupdate');
            await settle();

            expect(rig.statStageRow).toEqual(['Arrow_Down_Red.None']);
        });

        it('shows both directions when the entity is up on one and down on another', async () => {
            rig = rigWatching(stageStats({ atk: 14, def: 6 }));
            fake.fireSceneEvent('postupdate');
            await settle();

            // Down first, and the SHAPE is the signal — never the colour
            // (WCAG 1.4.1), which only names the stat that moved furthest.
            expect(rig.statStageRow).toEqual(['Arrow_Down_Blue.None', 'Arrow_Up_Red.None']);
            expect(live(fake).map(badge => badge.x)).toEqual([
                HEAD_X - STEP / 2,
                HEAD_X + STEP / 2,
            ]);
        });

        it('watches the travel LEVEL too, which is where a slow really lands', async () => {
            // `speed` is not a 0–20 stage in this engine (stepTravelSpeed):
            // String Shot sets travelSpeed 0.5, and that is a debuff the
            // player must be able to see.
            const stats = stageStats({}, 0.5);
            rig = rigWatching(stats);
            fake.fireSceneEvent('postupdate');
            await settle();

            expect(rig.statStageRow).toEqual(['Arrow_Down_Yellow.None']);

            stats.travelSpeed = 1;
            fake.fireSceneEvent('postupdate');

            expect(rig.statStageRow).toEqual([]);
        });

        it('rides the movement tween like the rest of the row', async () => {
            rig = rigWatching(stageStats({ def: 6 }));
            fake.fireSceneEvent('postupdate');
            await settle();
            const badge = live(fake)[0];

            (anchor as { x: number }).x = 148.4;
            (anchor as { y: number }).y = 96;
            fake.fireSceneEvent('postupdate');

            expect(badge.x).toBe(148);
            expect(badge.y).toBe(96 - 16 - BALANCE.chatBubbleHeadGapPx);
        });

        it('keeps the arrow and drops the animation under reduced motion', async () => {
            rig = rigWatching(stageStats({ def: 6 }), true);
            fake.fireSceneEvent('postupdate');
            await settle();

            // Calmed, not removed: a debuff you cannot see is worse than one
            // that does not animate.
            const badge = live(fake)[0];
            expect(rig.statStageRow).toEqual([DEF_DOWN]);
            expect(badge.played).toEqual([]);
            expect(badge.frame).toBe(`${DEF_DOWN}_000_000.png`);
        });

        it('takes its slot from a fifth status, never the other way round', async () => {
            rig = rigWatching(stageStats({ def: 6 }));
            rig.setStatuses(
                statuses('sleep', 'confusion', 'yawn', 'cringe', 'recharging', 'immobilized'),
            );
            fake.fireSceneEvent('postupdate');
            await settle();

            // Four badges total, and the arrow is one of them — the statuses
            // that lost a slot are still in the HUD chips and the log.
            expect(rig.row.length).toBe(BALANCE.statusBadgeMaxInRow - 1);
            expect(rig.statStageRow).toEqual([DEF_DOWN]);
            expect(live(fake).length).toBe(BALANCE.statusBadgeMaxInRow);
        });

        it('recolours in place when a different stat becomes the worst', async () => {
            const stats = stageStats({ def: 6 });
            rig = rigWatching(stats);
            fake.fireSceneEvent('postupdate');
            await settle();

            stats.statStages['atk'] = 4;
            fake.fireSceneEvent('postupdate');
            await settle();

            expect(rig.statStageRow).toEqual(['Arrow_Down_Red.None']);
            expect(live(fake).length).toBe(1);
        });

        it('mounts nothing for a stage healed while its atlas was in flight', async () => {
            const stats = stageStats({ def: 6 });
            rig = rigWatching(stats);
            fake.deferLoads(true);
            fake.fireSceneEvent('postupdate');
            await settle();

            stats.statStages['def'] = DEFAULT_PMD_STAT_STAGES.def;
            fake.fireSceneEvent('postupdate');
            fake.flush();
            await settle();

            expect(live(fake)).toEqual([]);
            expect(rig.statStageRow).toEqual([]);
        });

        it('stops reading the stats once destroyed', async () => {
            const stats = stageStats({ def: 6 });
            rig = rigWatching(stats);
            fake.fireSceneEvent('postupdate');
            await settle();
            const badge = live(fake)[0];

            rig.destroy();

            expect(badge.destroyed).toBe(true);
            // Dead rigs do not draw: this one is glued to a fainted entity.
            stats.statStages['atk'] = 4;
            fake.fireSceneEvent('postupdate');
            await settle();

            expect(live(fake)).toEqual([]);
            expect(rig.statStageRow).toEqual([]);
        });
    });

    describe('aggro markers', () => {
        it('plays the marker once over the head', async () => {
            rig.showMarker('notice');
            await settle();

            const mark = live(fake)[0];
            expect(mark.texture).toBe('sheet:icon:Exclaim_Red.None');
            expect(mark.played).toEqual([
                `sheet:icon:Exclaim_Red.None:down@${BALANCE.statusBadgeFlashFps}`,
            ]);
            expect(mark.x).toBe(HEAD_X);
        });

        it('does not re-pop the marker it is already showing', async () => {
            rig.showMarker('notice');
            await settle();
            rig.showMarker('notice');
            await settle();

            expect(fake.sprites.length).toBe(1);
        });

        it('replaces the mark when the mood changes, and clears when it ends', async () => {
            rig.showMarker('notice');
            await settle();
            rig.showMarker('lost');
            await settle();

            const [exclaim, question] = fake.sprites;
            expect(exclaim.destroyed).toBe(true);
            expect(question.texture).toBe('sheet:icon:Question_Blue.None');

            question.emit('animationcomplete');
            expect(question.destroyed).toBe(true);
        });
    });

    it('takes its listener and its sprites with it when destroyed', async () => {
        rig.setStatuses(statuses('sleep'));
        await settle();
        const badge = live(fake)[0];

        rig.destroy();

        expect(badge.destroyed).toBe(true);
        // A dead rig must not keep moving things on a scene that outlives it.
        (anchor as { x: number }).x = 999;
        fake.fireSceneEvent('postupdate');
        expect(badge.x).not.toBe(999);
    });

    it('is inert when the scene published no loader', async () => {
        const bare = new StatusBadgeRig(fake.scene, anchor);
        bare.setStatuses(statuses('burn'));
        bare.showStatStageChange({ atk: 2 });
        bare.showMarker('notice');
        await settle();

        expect(fake.sprites).toEqual([]);
        expect(bare.row).toEqual([]);
    });

    it('stands the row upright over the head when the body does, under a turned view', async () => {
        rig.destroy();
        rig = rigFor(fake, loader, anchor, true);
        rig.setStatuses(statuses('sleep', 'confusion'));
        await settle();
        Object.assign(anchor, { rotation: -Math.PI });
        fake.fireSceneEvent('postupdate');
        const [first, second] = live(fake);
        expect(first.rotation).toBe(-Math.PI);
        // Below the body on the board, and first to last the other way: over it, in order, on the screen.
        expect(first.y).toBeGreaterThan(HEAD_Y);
        expect(second.y).toBe(first.y);
        expect(first.x - second.x).toBe(STEP);
        Object.assign(anchor, { rotation: 0 });
        fake.fireSceneEvent('postupdate');
        expect(first.rotation).toBe(0);
        expect(second.x - first.x).toBe(STEP);
    });

    describe('shared dungeon overhead stack', () => {
        let now: number;
        let restoreClock: () => void;
        let bubbles: ChatBubbleManager;
        let position = vi.fn<(x: number, y: number) => void>();
        const bubbleHeight = 32;

        beforeEach(() => {
            now = 0;
            const clock = vi.spyOn(performance, 'now').mockImplementation(() => now);
            restoreClock = () => clock.mockRestore();
            position = vi.fn();
            bubbles = new ChatBubbleManager(
                { time: { delayedCall: () => undefined } },
                () => ({
                    setPosition: position,
                    destroy: () => undefined,
                    extent: () => ({ width: 80, height: bubbleHeight }),
                }),
                () => overheadStackFor(anchor),
            );
            // A tall Pokémon proves the row uses the measured head, not the
            // old fixed offset. Both renderers receive this SAME sprite.
            anchor.height = 80;
            anchor.displayOriginY = 40;
        });

        afterEach(() => {
            rig.destroy();
            bubbles.destroyAll();
            restoreClock();
        });

        function update(): void {
            fake.fireSceneEvent('postupdate');
            bubbles.updatePositions(() => chatBubbleAnchor(anchor));
        }

        it.each(['badges first', 'speech first'])('stacks real badge renders in arrival order: %s', async order => {
            if (order === 'speech first') bubbles.show('self', 'Hello');
            rig.setStatuses(statuses('sleep', 'confusion'));
            await settle();
            if (order === 'badges first') bubbles.show('self', 'Hello');
            update();

            const badges = live(fake);
            const head = chatBubbleAnchor(anchor);
            const height = Math.max(...badges.map(badge => badge.displayHeight));
            const rowY = order === 'badges first'
                ? head.y
                : head.y - bubbleHeight - BALANCE.overheadStackGapPx;
            expect(badges.map(badge => badge.y)).toEqual([rowY, rowY]);
            expect(position).toHaveBeenLastCalledWith(head.x, order === 'badges first'
                ? head.y - height - BALANCE.overheadStackGapPx
                : head.y);

            for (const badge of badges) badge.emit('animationcomplete');
            now += BALANCE.overheadStackSettleMs;
            update();
            expect(badges.map(badge => badge.y)).toEqual([rowY, rowY]);
            expect(position).toHaveBeenLastCalledWith(head.x, order === 'badges first'
                ? head.y - BALANCE.statusBadgePx - BALANCE.overheadStackGapPx
                : head.y);

            anchor.x += 24;
            anchor.y += 24;
            update();
            expect(badges.map(badge => badge.y)).toEqual([rowY + 24, rowY + 24]);

            bubbles.destroyAll();
            now += BALANCE.overheadStackSettleMs;
            update();
            expect(badges.map(badge => badge.y)).toEqual([head.y + 24, head.y + 24]);
        });

        it.each(['rig hidden', 'sprite hidden', 'transparent', 'empty', 'destroyed'])(
            'releases a row that becomes %s', async reason => {
                rig.setStatuses(statuses('sleep'));
                await settle();
                bubbles.show('self', 'Hello');
                update();
                const head = chatBubbleAnchor(anchor);
                expect(position.mock.lastCall?.[1]).toBeLessThan(head.y);

                if (reason === 'rig hidden') rig.setVisible(false);
                if (reason === 'sprite hidden') anchor.visible = false;
                if (reason === 'transparent') anchor.alpha = 0;
                if (reason === 'empty') rig.setStatuses([]);
                if (reason === 'destroyed') rig.destroy();
                update();
                now += BALANCE.overheadStackSettleMs;
                update();
                expect(position).toHaveBeenLastCalledWith(head.x, head.y);

                if (reason === 'destroyed') return;
                anchor.visible = true;
                anchor.alpha = 1;
                rig.setVisible(true);
                rig.setStatuses(statuses('sleep'));
                await settle();
                update();
                expect(position).toHaveBeenLastCalledWith(head.x, head.y);
                expect(live(fake)[0].y).toBe(head.y - bubbleHeight - BALANCE.overheadStackGapPx);
            },
        );

        it('reserves no row while its atlas is loading, or when it fails', async () => {
            fake.deferLoads(true);
            fake.failLoads(`sheet:icon:${SLEEP}`);
            rig.setStatuses(statuses('sleep'));
            bubbles.show('self', 'Hello');
            update();
            const head = chatBubbleAnchor(anchor);
            expect(position).toHaveBeenLastCalledWith(head.x, head.y);
            fake.flush();
            await settle();
            update();
            expect(position).toHaveBeenLastCalledWith(head.x, head.y);
            expect(live(fake)).toEqual([]);
        });
    });
});
