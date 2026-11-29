import {
    BOSS_CUTSCENE_BGM,
    BOSS_FIGHT_BGM,
    BOSS_INTRO_BGM,
    BOSS_OUTRO_BGM,
    STORY_BGM,
    bossFightTrack,
    bossIntroTrack,
    bossOutroTrack,
} from '../../../shared/config/music-registry';
import { STORY_SCORE, storyScoreTracks } from '../../story/config/story-score.config';
import { ENTEI_FIRST } from '../scenes/keeper-scenes.act1';
import { BOSS_ENCOUNTERS } from './boss-encounters.config';

/**
 * Each boss's own scene music (owner playtest 2026-11-29: "all the music is
 * the same for the outro for the bosses (like bidoof's song)", and "I am not
 * seeing all the categorized songs I made being used efficiently in the
 * story in Act 1"). The tables live in `music-registry.ts`; this holds them
 * to the encounter table they are keyed by, and Act 1 to its variety rule.
 * The catalog side (one outro per boss, catalog tracks, never a floor
 * track) is `music-catalog.spec.ts`.
 */

/** Act 1's guardians, in story order: Tiny Woods to the Surrounded Sea (doc 15). */
const ACT1_GUARDIANS = [
    'tiny-woods',
    'frosty-forest',
    'mt-thunder',
    'mt-blaze',
    'western-cave',
    'buried-relic',
    'lightning-field',
    'deep-dark-crater',
    'northwind-field',
    'surrounded-sea',
] as const;

/** How many Act 1 moments one track may be fixed to (the 2026-11-29 brief). */
const MAX_ACT1_MOMENTS = 2;

describe('boss scene music', () => {
    it('every boss but Bidoof makes up to its own track after the battle (Bidoof keeps the template\'s)', () => {
        const missing = Object.keys(BOSS_ENCOUNTERS).filter(id => id !== 'tiny-woods' && !Object.hasOwn(BOSS_OUTRO_BGM, id));
        expect(missing).toEqual([]);
        expect(bossOutroTrack('tiny-woods')).toBeNull();
    });

    it('every row is keyed by a boss the encounter table plays', () => {
        for (const table of [BOSS_INTRO_BGM, BOSS_FIGHT_BGM, BOSS_OUTRO_BGM]) {
            for (const id of Object.keys(table)) expect(Object.hasOwn(BOSS_ENCOUNTERS, id), id).toBe(true);
        }
    });

    it('a boss without a row keeps the shared score, through null', () => {
        // A voiced guardian (the template in its own voice) walks in on the room's theme.
        expect(bossIntroTrack('magma-cavern-pit')).toBeNull();
        expect(bossFightTrack('mt-faraway')).toBeNull();
        expect(bossOutroTrack('mt-faraway')).toBe(BOSS_OUTRO_BGM['mt-faraway'].track);
        expect(bossOutroTrack('no-such-dungeon')).toBeNull();
        // `Object.hasOwn`, not `in`: a prototype key is not a boss.
        expect(bossOutroTrack('toString')).toBeNull();
    });

    it('Ho-Oh\'s fire going out is solemn and warm, not triumphant (owner: "the music also doesn\'t match the mood")', () => {
        expect(BOSS_OUTRO_BGM['mt-faraway'].track).not.toBe(BOSS_CUTSCENE_BGM.heartwarming);
        expect(BOSS_OUTRO_BGM['mt-faraway'].why).toMatch(/sacred/);
    });

    it(`no track is fixed to more than ${MAX_ACT1_MOMENTS} Act 1 moments`, () => {
        // Entei's arrival is silent: a solemn Keeper's music dies as it comes.
        expect(ENTEI_FIRST.mood).toBe('solemn');
        const moments = new Map<string, string[]>();
        const add = (track: string | null, moment: string) => {
            if (track) moments.set(track, [...(moments.get(track) ?? []), moment]);
        };
        for (const id of ACT1_GUARDIANS) {
            expect(Object.hasOwn(BOSS_ENCOUNTERS, id), id).toBe(true);
            if (id === 'surrounded-sea') {
                // Lugia's own scene (`lugia-cutscene.ts`): the Refrain and Defy the Legends.
                add(STORY_BGM.fartherAway, `${id} arrival`);
                add(STORY_BGM.defyLegends, `${id} fight`);
            } else {
                add(id === 'deep-dark-crater' ? null : (bossIntroTrack(id) ?? BOSS_CUTSCENE_BGM.depths), `${id} arrival`);
                add(bossFightTrack(id) ?? BOSS_CUTSCENE_BGM.fight, `${id} fight`);
            }
            add(bossOutroTrack(id) ?? BOSS_CUTSCENE_BGM.heartwarming, `${id} after the battle`);
        }
        // Bidoof's template opens its outro on the boss room's track again.
        add(BOSS_CUTSCENE_BGM.depths, 'tiny-woods confrontation after the battle');
        // The beach's cold open, and every story point of Act 1 and the square.
        add(STORY_BGM.duskBeach, 'act1.awakening');
        for (const [beat, score] of Object.entries(STORY_SCORE)) {
            if (!beat.startsWith('act1.') && !beat.startsWith('square.')) continue;
            for (const track of storyScoreTracks(score)) add(track, beat);
        }
        const over = [...moments].filter(([, where]) => where.length > MAX_ACT1_MOMENTS);
        expect(over).toEqual([]);
        // …and Act 1 now reaches well past the four shared boss tracks.
        expect(moments.size).toBeGreaterThanOrEqual(30);
    });
});
