import { describe, expect, it, vi } from 'vitest';
import { getDungeonById } from '../../../shared/config/dungeon-registry';
import { DungeonScene } from './dungeon.scene';
import type { BossFloor } from './boss-floor';
import { payStoryReward } from './boss-cutscene';
import type { BossEncounterContext } from './boss-cutscene';
import type { BossEncounterScript } from '../config/boss-encounters.config';
import type { StoryLine } from '../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { StoryScript } from '../../story/lib/story-script';
import { bossRewardPaidFlag } from '../lib/boss-story-reward';

/**
 * The boss floor is the gate on a boss's story reward (owner 2026-12-06:
 * Explorers of Sky pays it once): `awardMoney` pays into the run only while
 * the save is owed it, decided at run start before the clear can land, and
 * counts what it paid so the settlement can record it and name it on the
 * results. Tiny Woods' Bidoof is the case the ticket names.
 */

const TINY_WOODS = getDungeonById('tiny-woods')!;

async function bossFloor(opts: { cleared?: boolean; flagged?: boolean; raid?: boolean; flagReadFails?: boolean; savings?: 'take' | 'refuse' } = {}) {
    const earnRunMoney = vi.fn();
    const flags = new Set(opts.flagged ? [bossRewardPaidFlag(TINY_WOODS.id)] : []);
    const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
        scene: { isActive: () => true },
        logger: { debug: vi.fn(), warn: vi.fn() },
        run: {
            dungeon: () => TINY_WOODS,
            runInstanceId: () => 1,
            runSeed: () => 7,
            dl: () => 3,
            isRaid: () => opts.raid === true,
            isPit: () => false,
        },
        session: { isActive: () => false },
        progress: { whenLoaded: async () => undefined, isCleared: () => opts.cleared === true },
        saveService: {
            getStoryFlag: async (flag: string) => {
                if (opts.flagReadFails) throw new Error('profile closed');
                return flags.has(flag);
            },
            setStoryFlag: async () => undefined,
        },
        storyState: {
            getChoice: async (id: string) => (id === 'bidoof-savings' ? opts.savings ?? null : null),
            hasBeat: async () => false,
        },
        crashReports: { reportRejection: () => () => undefined },
        dungeonTurnStore: { earnRunMoney, floorNumber: () => 4 },
        bossArena: { playerSpawn: { x: 5, y: 9 }, bossSpawns: [{ x: 5, y: 3 }] },
        player: { sprite: {} },
        currentPokemonId: '0399',
        buildDungeonStoryScript: async () => ({}),
        spawnCutsceneActor: vi.fn(async () => null),
    }) as Record<string, unknown>;
    const floor = (scene as unknown as { bossFloor: BossFloor }).bossFloor;
    floor.beginRun();
    const ctx = await (floor as unknown as { buildBossCutsceneCtx(): Promise<BossEncounterContext | null> }).buildBossCutsceneCtx();
    if (!ctx) throw new Error('no boss cutscene context');
    return { floor, ctx, earnRunMoney };
}

describe("BossFloor's story reward gate", () => {
    it("pays Bidoof's savings, sized by the run's dungeon level (DL 3: 270 Poké), into the run on the first clear, and counts it", async () => {
        const { floor, ctx, earnRunMoney } = await bossFloor();
        expect(ctx.storyRewardOwed?.()).toBe(true);
        expect(ctx.dungeonLevel).toBe(3);
        expect(payStoryReward(ctx)).toEqual({ money: '270' });
        expect(earnRunMoney).toHaveBeenCalledWith(270);
        expect(floor.storyRewardPaid).toBe(270);
    });

    it('pays nothing once the save has cleared Tiny Woods (a save from before the rule included)', async () => {
        const { floor, ctx, earnRunMoney } = await bossFloor({ cleared: true });
        expect(ctx.storyRewardOwed?.()).toBe(false);
        ctx.awardMoney(1000);
        expect(earnRunMoney).not.toHaveBeenCalled();
        expect(floor.storyRewardPaid).toBe(0);
    });

    it('pays nothing once the paid flag is recorded, cleared or not', async () => {
        const { ctx, earnRunMoney } = await bossFloor({ flagged: true });
        expect(ctx.storyRewardOwed?.()).toBe(false);
        ctx.awardMoney(1000);
        expect(earnRunMoney).not.toHaveBeenCalled();
    });

    it('owes nothing on a raid, which plays no story scene', async () => {
        const { ctx } = await bossFloor({ raid: true });
        expect(ctx.storyRewardOwed?.()).toBe(false);
    });

    it('decides on the cleared set alone when the flag cannot be read', async () => {
        expect((await bossFloor({ flagReadFails: true })).ctx.storyRewardOwed?.()).toBe(true);
        expect((await bossFloor({ flagReadFails: true, cleared: true })).ctx.storyRewardOwed?.()).toBe(false);
    });

    it('forgets the last run\'s payment at the next run start', async () => {
        const { floor, ctx } = await bossFloor();
        ctx.awardMoney(1000);
        floor.beginRun();
        expect(floor.storyRewardPaid).toBe(0);
    });
});

describe("what a later clear's empty chest says (user 4814, 2026-12-23)", () => {
    const LEADER = { rosterId: 'hero', species: 'Riolu', dexNo: 447, name: 'Riolu' };
    /** Every director/music/sfx call resolves at once: only the lines matter. */
    const noop = (): object => new Proxy({}, { get: () => () => Promise.resolve() });

    /** The chest's lines on a Tiny Woods revisit, from the script the real boss floor picks for this save. */
    async function chestLines(savings?: 'take' | 'refuse') {
        const { floor, ctx, earnRunMoney } = await bossFloor({ cleared: true, ...(savings ? { savings } : {}) });
        const { script } = await (floor as unknown as {
            bossEncounterFor(ctx: BossEncounterContext): Promise<{ script: BossEncounterScript }>;
        }).bossEncounterFor(ctx);
        const batches: string[][] = [];
        const picks = await script.outro({
            ...ctx,
            director: noop(),
            music: noop(),
            sfx: noop(),
            player: { sprite: {}, turnLocked: false, cinematicWalkTo: async () => undefined, face: () => undefined },
            script: new StoryScript({ instant: (key: string) => key }, { hero: LEADER, partner: LEADER }),
            say: async (lines: (string | StoryLine)[]) => {
                batches.push(lines.map(line => (typeof line === 'string' ? line : line.text)));
                return {};
            },
            placeGoldenChest: async () => null,
        } as unknown as BossEncounterContext);
        expect(picks, 'the choice is not asked again').toEqual({});
        expect(earnRunMoney).not.toHaveBeenCalled();
        return batches.find(batch => batch[0] === 'story.guardian.chest.1');
    }

    it('does not say the savings went to you when you told Bidoof to keep them', async () => {
        expect(await chestLines('refuse')).toEqual(['story.guardian.chest.1', 'story.guardian.chest.kept', 'story.guardian.chest.4']);
    });

    it.each(['take', undefined] as const)('keeps the old line when the save holds %s', async savings => {
        expect(await chestLines(savings)).toEqual(['story.guardian.chest.1', 'story.guardian.chest.empty', 'story.guardian.chest.4']);
    });
});
