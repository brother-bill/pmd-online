import type { StoryLine } from '../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { StoryScript } from '../../story/lib/story-script';
import type { StoryScriptCast } from '../../story/lib/story-script';
import { vi } from 'vitest';
import { bossCutsceneCast, payStoryReward, playBossIntro, playBossOutro } from './boss-cutscene';
import { GUARDIAN_CHEST_EMPTY_KEY } from '../lib/boss-story-reward';
import type { BossCutsceneContext } from './boss-cutscene';

/**
 * Owner 2026-09-23: after a leader swap the boss cutscene still spoke with
 * the quiz starter's portrait. The dungeon casts `bossCutsceneCast(cast)`,
 * which must pick the party's pair — and the template's hero lines must
 * carry that pair's face.
 */

const ORIGINAL: StoryScriptCast = {
    hero: { rosterId: 'hero', species: 'Charmander', dexNo: 4, name: 'Charmander' },
    partner: { rosterId: 'pick', species: 'Pikachu', dexNo: 25, name: 'Pikachu' },
};
const CURRENT: StoryScriptCast = {
    hero: { rosterId: 'recruit', species: 'Riolu', dexNo: 447, name: 'Riolu' },
    partner: { rosterId: 'buddy', species: 'Eevee', dexNo: 133, name: 'Eevee' },
};
const LEADER = { rosterId: 'recruit', species: 'Riolu', dexNo: 447, name: 'Riolu' };

const trans = {
    instant: (key: string, params?: Record<string, string>) =>
        `${key}|player=${params?.['player']}|partner=${params?.['partner']}${params?.['money'] ? `|money=${params['money']}` : ''}`,
};

/** Every director/music/sfx call resolves at once — only the lines matter. */
function noop<T extends object>(): T {
    return new Proxy({}, { get: () => () => Promise.resolve() }) as T;
}

describe('bossCutsceneCast', () => {
    it('casts the current pair, not the recorded one', () => {
        expect(bossCutsceneCast({ original: ORIGINAL, current: CURRENT } as never, LEADER)).toBe(
            CURRENT,
        );
    });

    it('pre-cast, the leader stands in for both slots', () => {
        expect(bossCutsceneCast(null, LEADER)).toEqual({ hero: LEADER, partner: LEADER });
    });
});

describe('playBossIntro with a swapped leader', () => {
    it("speaks the hero lines with the current leader's portrait and names", async () => {
        const script = new StoryScript(
            trans,
            bossCutsceneCast({ original: ORIGINAL, current: CURRENT } as never, LEADER),
        );
        const revealed: unknown[] = [];
        const said: StoryLine[] = [];
        const ctx = {
            director: noop(),
            music: noop(),
            sfx: noop(),
            player: {
                sprite: {},
                turnLocked: false,
                cinematicWalkTo: () => Promise.resolve(),
                face: () => undefined,
            },
            playerDexNo: LEADER.dexNo,
            boss: { species: 'Bidoof', dexNo: 399 },
            dungeonId: 'tiny-woods',
            script,
            say: async (lines: (string | StoryLine)[]) => {
                said.push(...lines.filter((l): l is StoryLine => typeof l !== 'string'));
                return {};
            },
            spawnLoneBoss: async () => null,
            bossRevealed: (lone: unknown) => void revealed.push({ lone, linesBefore: said.length }),
            placeGoldenChest: async () => null,
            awardMoney: () => undefined,
            walkAlliesTo: async () => undefined,
            walkInTarget: { x: 5, y: 5 },
            bossTile: { x: 5, y: 2 },
        } as unknown as BossCutsceneContext;

        await playBossIntro(ctx);

        // The guardian is announced once it is in view, before anybody speaks (doc 103 §2.4)
        expect(revealed).toEqual([{ lone: null, linesBefore: 0 }]);
        const heroLines = said.filter(l => l.text.startsWith('story.guardian.intro.3'));
        expect(heroLines).toHaveLength(1);
        expect(heroLines[0].speaker).toEqual({ dexNo: 447, name: 'Riolu', emotion: 'Normal', species: 'Riolu', who: 'hero' });
        // No line anywhere wears the quiz starter's face, and the params
        // interpolate the party's names.
        expect(said.some(l => l.speaker?.dexNo === ORIGINAL.hero.dexNo)).toBe(false);
        expect(heroLines[0].text).toContain('player=Riolu');
        expect(heroLines[0].text).toContain('partner=Eevee');
    });
});

describe('playBossOutro: the life savings pay on the first clear only (owner 2026-12-06)', () => {
    function outroCtx(owed: boolean | undefined, savingsChoice?: string) {
        const script = new StoryScript(trans, bossCutsceneCast(null, LEADER));
        const batches: string[][] = [];
        const awardMoney = vi.fn();
        const sfx = { play: vi.fn(() => Promise.resolve()) };
        const options: string[][] = [];
        const ctx = {
            director: noop(),
            music: noop(),
            sfx,
            player: {
                sprite: {},
                turnLocked: false,
                cinematicWalkTo: () => Promise.resolve(),
                face: () => undefined,
            },
            playerDexNo: LEADER.dexNo,
            boss: { species: 'Bidoof', dexNo: 399 },
            dungeonId: 'tiny-woods',
            script,
            say: async (lines: (string | StoryLine)[]) => {
                batches.push(lines.map(l => (typeof l === 'string' ? l : l.text)));
                for (const l of lines) {
                    if (typeof l !== 'string' && l.choice) options.push(l.choice.options.map(o => o.label));
                }
                return savingsChoice ? { [savingsChoice]: 'take' } : {};
            },
            spawnLoneBoss: async () => ({ destroy: () => undefined, sprite: {} }),
            placeGoldenChest: async () => ({ destroy: () => undefined }),
            awardMoney,
            dungeonLevel: 3,
            ...(owed === undefined ? {} : { storyRewardOwed: () => owed }),
            walkAlliesTo: async () => undefined,
            walkInTarget: { x: 5, y: 5 },
            bossTile: { x: 5, y: 2 },
        } as unknown as BossCutsceneContext;
        return { ctx, batches, awardMoney, sfx, options };
    }

    const chestBatch = (batches: string[][]) => batches.find(b => b[0]?.startsWith('story.guardian.chest.1'));

    it("pays the curve's sum for Tiny Woods (DL 3, 270) and names it on the first clear", async () => {
        const { ctx, batches, awardMoney, sfx } = outroCtx(true);
        await playBossOutro(ctx);
        expect(awardMoney).toHaveBeenCalledExactlyOnceWith(270);
        expect(sfx.play).toHaveBeenCalledWith('DUN_Money');
        expect(chestBatch(batches)?.[1]).toContain('story.guardian.chest.3');
        expect(chestBatch(batches)?.[1]).toContain('money=270');
    });

    it("Bidoof's offer names the sum the chest then pays", async () => {
        const { ctx, awardMoney, options } = outroCtx(true, 'bidoof-savings');
        await playBossOutro(ctx, { savingsChoice: 'bidoof-savings' });
        expect(options).toHaveLength(1);
        expect(options[0][0]).toContain('story.act1.bidoof.savings-opt.take');
        expect(options[0][0]).toContain('money=270');
        expect(awardMoney).toHaveBeenCalledExactlyOnceWith(270);
    });

    it('pays nothing on a later clear: the box is empty, in the same number of lines', async () => {
        const first = outroCtx(true);
        await playBossOutro(first.ctx);
        const later = outroCtx(false);
        await playBossOutro(later.ctx);
        expect(later.awardMoney).not.toHaveBeenCalled();
        expect(later.sfx.play).not.toHaveBeenCalledWith('DUN_Money');
        const chest = chestBatch(later.batches);
        expect(chest?.[1]).toContain(GUARDIAN_CHEST_EMPTY_KEY);
        expect(chest?.join(' ')).not.toContain('story.guardian.chest.3');
        expect(later.batches.map(b => b.length)).toEqual(first.batches.map(b => b.length));
    });

    it('a stand-in context with no answer reads as owed (the boss floor gates the money itself)', async () => {
        const { ctx, awardMoney } = outroCtx(undefined);
        await playBossOutro(ctx);
        expect(awardMoney).toHaveBeenCalledWith(270);
    });
});

describe('payStoryReward', () => {
    it("pays the run's curve and answers the line's params while owed, and touches nothing otherwise", () => {
        const owed = { awardMoney: vi.fn(), storyRewardOwed: () => true, dungeonLevel: 7 };
        expect(payStoryReward(owed)).toEqual({ money: '580' });
        expect(owed.awardMoney).toHaveBeenCalledExactlyOnceWith(580);
        const paid = { awardMoney: vi.fn(), storyRewardOwed: () => false, dungeonLevel: 7 };
        expect(payStoryReward(paid)).toBeNull();
        expect(paid.awardMoney).not.toHaveBeenCalled();
    });

    it('a share scales the sum, and a four-digit sum is written with the separator', () => {
        const ctx = { awardMoney: vi.fn(), dungeonLevel: 100 };
        expect(payStoryReward(ctx)).toEqual({ money: '6,310' });
        expect(payStoryReward(ctx, 0.5)).toEqual({ money: '3,150' });
        expect(ctx.awardMoney.mock.calls).toEqual([[6310], [3150]]);
    });
});
