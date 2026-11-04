import { describe, expect, it } from 'vitest';
import type { StoryLine } from '../components/dialog/story-text-dialog/story-text-dialog.component';
import { DUNGEON_REGISTRY, getDungeonById, getDungeonByIndex } from './dungeon-registry';
import { StoryScript } from '../lib/story/story-script';
import { BIDOOF_SAVINGS_CHOICE_ID, playBossIntro } from '../../core/scenes/dungeon/boss-cutscene';
import type { BossEncounterContext } from '../../core/scenes/dungeon/boss-cutscene';
import {
    BOSS_ENCOUNTERS,
    GUARDIAN_TEMPLATE_SHORT,
    bossEncounter,
    bossEncounterScript,
    bossFirstMetFlag,
    bossStoryBeatOf,
    bossVisitFor,
} from './boss-encounters.config';
import type { BossEncounterScript } from './boss-encounters.config';
import { playLugiaIntro, playLugiaOutro } from '../../core/scenes/dungeon/lugia-cutscene';
import { playMewtwoIntro, playMewtwoOutro } from '../../core/scenes/dungeon/mewtwo-cutscene';
import { ACT1_KEEPER_SCENES } from '../../core/scenes/dungeon/keeper-scenes.act1';
import { keeperSceneKeys } from '../../core/scenes/dungeon/keeper-scene';
import { ACT2_KEEPER_SCENES } from '../../core/scenes/dungeon/keeper-scenes.act2';
import { ACT3_KEEPER_SCENES } from '../../core/scenes/dungeon/keeper-scenes.act3';
import { ACT4_KEEPER_SCENES } from '../../core/scenes/dungeon/keeper-scenes.act4';
import { RASCAL_CHASE_ID, SKYREACH_BELL_ID, STORY_RUNS } from './story-runs.config';
import en from '../../../../public/i18n/en.json';

/**
 * Owner brief 2026-10-13: boss scenes are keyed per dungeon, first visit vs
 * revisit. Owner 2026-11-03: every Act 1 legendary has its own lines both
 * ways; the (short) template is only for a guardian with no scene yet, a
 * raid and the pit. Bidoof's FIRST battle keeps the full template (the joke).
 */

/** Every director/music/sfx call resolves at once — only the lines matter. */
function noop<T extends object>(): T {
    return new Proxy({}, { get: () => () => Promise.resolve() }) as T;
}

const SPEAKER = { rosterId: 'hero', species: 'Riolu', dexNo: 447, name: 'Riolu' };

/** Run one half of an encounter and return the keys it said, in order. */
async function linesOf(
    play: (ctx: BossEncounterContext) => Promise<unknown>,
    dungeonId: string,
    choice: Record<string, string> = {},
): Promise<string[]> {
    const said: string[] = [];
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
        playerDexNo: SPEAKER.dexNo,
        boss: getDungeonById(dungeonId)!.boss,
        dungeonId,
        script: new StoryScript({ instant: (key: string) => key }, { hero: SPEAKER, partner: SPEAKER }),
        say: async (lines: (string | StoryLine)[]) => {
            for (const line of lines) {
                if (typeof line !== 'string') said.push(line.choice?.id ?? line.text);
            }
            const asked = lines.find(l => typeof l !== 'string' && l.choice);
            return asked ? choice : {};
        },
        spawnLoneBoss: async () => null,
        placeGoldenChest: async () => null,
        awardMoney: () => undefined,
        walkAlliesTo: async () => undefined,
        walkInTarget: { x: 5, y: 5 },
        bossTile: { x: 5, y: 2 },
        scene: {},
        setGraypatch: () => undefined,
        healGraypatch: async () => undefined,
    } as unknown as BossEncounterContext;
    await play(ctx);
    return said;
}

const ACT_1 = Array.from({ length: 10 }, (_, i) => getDungeonByIndex(i + 1)!.id);
/** Act 2's Keeper rows (doc 68 §2.3 to §2.5) and the chase's story run. */
const ACT_2_ROWS = [
    'mt-faraway',
    'purity-forest',
    'pitfall-valley',
    'northern-range',
    RASCAL_CHASE_ID,
    // Movements 3 to 5: the weathers, the sky, the wish and the lake trio
    'stormy-sea',
    'magma-cavern',
    'sky-tower',
    'wish-cave',
    'foggy-forest',
    'quicksand-cave',
    'crystal-crossing',
];
/** Act 3's Keeper rows (doc 70 §4, §6 to §10) and Chime's story run. */
/** Act 4's story Keepers (doc 71, Movements 1 to 3), and Pecharunt at the Silent Chasm (Movement 5). */
const ACT_4_ROWS = ['apple-woods', 'tiny-meadow', 'rock-path', 'side-path', 'forest-path', 'uproar-forest', 'crystal-cave-depths', 'silent-chasm'];

const ACT_3_ROWS = [
    'temporal-tower',
    'spacial-rift',
    'miracle-sea',
    SKYREACH_BELL_ID,
    'world-abyss',
    'concealed-ruins',
    'the-nightmare',
    'dark-crater',
    'hidden-land',
    'sky-peak-summit',
    'wyvern-hill',
    'far-amp-plains',
    'vast-ice-mountain',
];

describe('the boss-encounter table', () => {
    it('keys every row on a real dungeon id (or a story run)', () => {
        const ids = new Set([...DUNGEON_REGISTRY.map(d => d.id), ...Object.keys(STORY_RUNS)]);
        for (const id of Object.keys(BOSS_ENCOUNTERS)) expect(ids).toContain(id);
    });

    it('lists every Act 1 guardian, so the next first scene has a row to change', () => {
        expect(Object.keys(BOSS_ENCOUNTERS).sort()).toEqual([...ACT_1, ...ACT_2_ROWS, ...ACT_3_ROWS, ...ACT_4_ROWS].sort());
    });

    it('gives the story bosses their bespoke first scene', () => {
        expect(bossEncounter('western-cave').first).toEqual({
            intro: playMewtwoIntro,
            outro: playMewtwoOutro,
        });
        expect(bossEncounter('surrounded-sea').first).toEqual({
            intro: playLugiaIntro,
            outro: playLugiaOutro,
        });
    });

    it('gives every Act 1 legendary its own revisit scene, not the template', () => {
        for (const id of ACT_1.filter(id => id !== 'tiny-woods')) {
            const row = bossEncounter(id);
            expect(row.revisit, id).not.toBe(GUARDIAN_TEMPLATE_SHORT);
            expect(row.revisitWithStory, id).toBeDefined();
        }
        expect(bossEncounter('tiny-woods').revisit).toBe(GUARDIAN_TEMPLATE_SHORT);
    });

    it('plays the short template wherever the table names no scene', () => {
        for (const def of DUNGEON_REGISTRY.filter(d => !(d.id in BOSS_ENCOUNTERS))) {
            expect(bossEncounter(def.id).first, def.id).toBe(GUARDIAN_TEMPLATE_SHORT);
            expect(bossEncounter(def.id).revisit, def.id).toBe(GUARDIAN_TEMPLATE_SHORT);
        }
        expect(bossEncounter('not-a-dungeon')).toEqual({
            first: GUARDIAN_TEMPLATE_SHORT,
            revisit: GUARDIAN_TEMPLATE_SHORT,
        });
    });

    it('has an English line for every key a Keeper scene can say', () => {
        const lookup = (key: string): unknown =>
            key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], en);
        for (const [name, spec] of Object.entries({ ...ACT1_KEEPER_SCENES, ...ACT2_KEEPER_SCENES, ...ACT3_KEEPER_SCENES, ...ACT4_KEEPER_SCENES })) {
            for (const key of keeperSceneKeys(spec)) {
                expect(typeof lookup(key), `${name}: ${key}`).toBe('string');
            }
        }
    });
});

describe('first or revisit', () => {
    it('is a first visit only while the dungeon is uncleared and the meeting unrecorded', () => {
        expect(bossVisitFor({ cleared: false, firstMet: false })).toBe('first');
        expect(bossVisitFor({ cleared: true, firstMet: false })).toBe('revisit');
        expect(bossVisitFor({ cleared: false, firstMet: true })).toBe('revisit');
        expect(bossVisitFor({ cleared: true, firstMet: true })).toBe('revisit');
    });

    it('picks the row by visit', () => {
        const story = { storyGuardian: true };
        expect(bossEncounterScript('western-cave', 'first', story).intro).toBe(playMewtwoIntro);
        expect(bossEncounterScript('western-cave', 'revisit', story)).toBe(bossEncounter('western-cave').revisit);
        expect(bossEncounterScript('surrounded-sea', 'first', story).intro).toBe(playLugiaIntro);
        expect(bossEncounterScript('surrounded-sea', 'revisit', story)).toBe(bossEncounter('surrounded-sea').revisit);
    });

    it('forces the short template for a raid or the pit, whose id is borrowed', () => {
        for (const id of ['tiny-woods', 'western-cave', 'buried-relic', 'surrounded-sea', 'sky-tower']) {
            for (const visit of ['first', 'revisit'] as const) {
                expect(bossEncounterScript(id, visit, { storyGuardian: false })).toBe(GUARDIAN_TEMPLATE_SHORT);
            }
        }
    });

    it('names the first-met flag per dungeon', () => {
        expect(bossFirstMetFlag('tiny-woods')).toBe('bossFirstMet.tiny-woods');
    });
});

describe("Bidoof's first battle is the template", () => {
    const first: BossEncounterScript = bossEncounter('tiny-woods').first;

    it('opens with the "You have come here to destroy me!" intro', async () => {
        expect(first.intro).toBe(playBossIntro);
        const lines = await linesOf(first.intro, 'tiny-woods');
        expect(lines).toContain('story.guardian.intro.1');
        expect(lines).toContain('story.guardian.snap.1');
        expect(lines).toContain('story.guardian.snap.7');
    });

    it('asks the life-savings choice and returns it to be recorded', async () => {
        let picks: unknown;
        const lines = await linesOf(
            async ctx => {
                picks = await first.outro(ctx);
            },
            'tiny-woods',
            { [BIDOOF_SAVINGS_CHOICE_ID]: 'refuse' },
        );
        expect(lines).toContain(BIDOOF_SAVINGS_CHOICE_ID);
        expect(lines).toContain('story.act1.bidoof.outro.refuse.1');
        expect(picks).toEqual({ [BIDOOF_SAVINGS_CHOICE_ID]: 'refuse' });
    });

    it('does not ask it again on a revisit — the classic chest instead', async () => {
        const lines = await linesOf(bossEncounter('tiny-woods').revisit.outro, 'tiny-woods');
        expect(lines).not.toContain(BIDOOF_SAVINGS_CHOICE_ID);
        expect(lines).toContain('story.guardian.chest.4');
    });

    it('is the only guardian whose template outro carries the choice', async () => {
        const lines = await linesOf(bossEncounter('sky-tower').first.outro, 'sky-tower');
        expect(lines).not.toContain(BIDOOF_SAVINGS_CHOICE_ID);
        expect(lines).toContain('story.guardian.chest.4');
    });
});

describe("Act 2's story Keepers (doc 68 §2.3, §2.4)", () => {
    it('names the beat each Act 2 row plays', () => {
        expect(bossStoryBeatOf('mt-faraway')).toBe('act2.ho-oh');
        expect(bossStoryBeatOf('purity-forest')).toBe('act2.celebi');
        expect(bossStoryBeatOf('pitfall-valley')).toBe('act2.latias');
        expect(bossStoryBeatOf('northern-range')).toBe('act2.latios');
        expect(bossStoryBeatOf('tiny-woods')).toBeNull();
    });

    it('plays the Keeper scene only when the director hands the floor its beat', async () => {
        const handed = bossEncounterScript('purity-forest', 'first', { storyGuardian: true, storyBeat: 'act2.celebi' });
        expect(await linesOf(handed.intro, 'purity-forest')).toContain('story.keeper.celebi.first.intro.1');

        // Not handed (Act 1, or Act 2 unreleased): the template.
        const template = bossEncounterScript('purity-forest', 'first', { storyGuardian: true, storyBeat: null });
        expect(await linesOf(template.intro, 'purity-forest')).not.toContain('story.keeper.celebi.first.intro.1');

        // Met already: the Keeper's revisit.
        const again = bossEncounterScript('purity-forest', 'revisit', { storyGuardian: true, storyMet: true });
        expect(await linesOf(again.intro, 'purity-forest')).toContain('story.keeper.celebi.revisit.intro.1');

        // A raid wearing the id never gets the Keeper.
        expect(bossEncounterScript('purity-forest', 'first', { storyGuardian: false, storyBeat: 'act2.celebi' })).toBe(GUARDIAN_TEMPLATE_SHORT);
    });
});
