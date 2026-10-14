import { describe, expect, it } from 'vitest';
import type { StoryLine } from '../components/dialog/story-text-dialog/story-text-dialog.component';
import { DUNGEON_REGISTRY, getDungeonById, getDungeonByIndex } from './dungeon-registry';
import { StoryScript } from '../lib/story/story-script';
import { BIDOOF_SAVINGS_CHOICE_ID, playBossIntro } from '../../core/scenes/dungeon/boss-cutscene';
import type { BossEncounterContext } from '../../core/scenes/dungeon/boss-cutscene';
import {
    BOSS_ENCOUNTERS,
    GUARDIAN_TEMPLATE,
    bossEncounter,
    bossEncounterScript,
    bossFirstMetFlag,
    bossVisitFor,
} from './boss-encounters.config';
import type { BossEncounterScript } from './boss-encounters.config';
import { playLugiaIntro, playLugiaOutro } from '../../core/scenes/dungeon/lugia-cutscene';
import { playMewtwoIntro, playMewtwoOutro } from '../../core/scenes/dungeon/mewtwo-cutscene';

/**
 * Owner brief 2026-10-13: boss scenes are keyed per dungeon, first visit vs
 * revisit. The "You have come here to destroy me!" template is every
 * guardian's revisit, and Bidoof's FIRST battle too (it is the joke).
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

describe('the boss-encounter table', () => {
    it('keys every row on a real dungeon id', () => {
        const ids = new Set(DUNGEON_REGISTRY.map(d => d.id));
        for (const id of Object.keys(BOSS_ENCOUNTERS)) expect(ids).toContain(id);
    });

    it('lists every Act 1 guardian, so the next first scene has a row to change', () => {
        expect(Object.keys(BOSS_ENCOUNTERS).sort()).toEqual([...ACT_1].sort());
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

    it('plays the template on every revisit', () => {
        for (const def of DUNGEON_REGISTRY) {
            expect(bossEncounter(def.id).revisit, def.id).toBe(GUARDIAN_TEMPLATE);
        }
    });

    it('plays the template on the first visit wherever the table names no scene', () => {
        const bespoke = new Set(['tiny-woods', 'frosty-forest', 'western-cave', 'buried-relic', 'surrounded-sea']);
        for (const def of DUNGEON_REGISTRY.filter(d => !bespoke.has(d.id))) {
            expect(bossEncounter(def.id).first, def.id).toBe(GUARDIAN_TEMPLATE);
        }
        expect(bossEncounter('not-a-dungeon')).toEqual({
            first: GUARDIAN_TEMPLATE,
            revisit: GUARDIAN_TEMPLATE,
        });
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
        expect(bossEncounterScript('western-cave', 'revisit', story)).toBe(GUARDIAN_TEMPLATE);
        expect(bossEncounterScript('surrounded-sea', 'first', story).intro).toBe(playLugiaIntro);
        expect(bossEncounterScript('surrounded-sea', 'revisit', story)).toBe(GUARDIAN_TEMPLATE);
    });

    it('forces the template for a raid or the pit, whose id is borrowed', () => {
        for (const id of ['tiny-woods', 'western-cave', 'buried-relic', 'surrounded-sea', 'sky-tower']) {
            for (const visit of ['first', 'revisit'] as const) {
                expect(bossEncounterScript(id, visit, { storyGuardian: false })).toBe(GUARDIAN_TEMPLATE);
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
        const lines = await linesOf(bossEncounter('mt-thunder').first.outro, 'mt-thunder');
        expect(lines).not.toContain(BIDOOF_SAVINGS_CHOICE_ID);
        expect(lines).toContain('story.guardian.chest.4');
    });
});
