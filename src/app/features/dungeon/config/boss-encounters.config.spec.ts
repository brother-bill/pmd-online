import { describe, expect, it } from 'vitest';
import type { StoryLine } from '../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { DUNGEON_REGISTRY, getDungeonById, getDungeonByIndex } from '../../../shared/config/dungeon-registry';
import { StoryScript } from '../../story/lib/story-script';
import { BIDOOF_SAVINGS_CHOICE_ID, playBossIntro } from '../scenes/boss-cutscene';
import type { BossEncounterContext } from '../scenes/boss-cutscene';
import {
    BOSS_ENCOUNTERS,
    GUARDIAN_TEMPLATE_SHORT,
    bossEncounter,
    bossEncounterScript,
    bossSceneSource,
    bossFirstMetFlag,
    bossStoryBeatOf,
    bossStoryPartyNeed,
    bossVisitFor,
    isGuardianTemplate,
    storyChoiceHpScale,
    GUARDIAN_TEMPLATE,
} from './boss-encounters.config';
import { BALANCE } from '../../../shared/config/balance.config';
import { MEWTWO_PAYOFF_BEAT } from '../../story/lib/campaigns/act2-epilogue.campaign';
import { BIDOOF_GUARDIAN_VOICE, GUARDIAN_TEMPLATE_SLOTS, GUARDIAN_VOICES, guardianVoiceKey } from './guardian-voices.config';
import type { BossEncounterScript, BossVisit, EncounterMemory } from './boss-encounters.config';
import { playLugiaIntro, playLugiaOutro } from '../scenes/lugia-cutscene';
import { playMewtwoIntro, playMewtwoOutro } from '../scenes/mewtwo-cutscene';
import { ACT1_KEEPER_SCENES } from '../scenes/keeper-scenes.act1';
import { keeperSceneKeys } from '../scenes/keeper-scene';
import { ACT2_KEEPER_SCENES } from '../scenes/keeper-scenes.act2';
import { ACT3_KEEPER_SCENES } from '../scenes/keeper-scenes.act3';
import { ACT4_KEEPER_SCENES } from '../scenes/keeper-scenes.act4';
import { RASCAL_CHASE_ID, SKYREACH_BELL_ID, STORY_RUNS } from '../../story/config/story-runs.config';
import en from '../../../../../public/i18n/en.json';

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

/**
 * A stand-in for the Phaser scene a mood's entrance pokes (the camera,
 * tweens, sprites): every property is callable and every call returns another.
 */
function deepNoop(): unknown {
    const target = () => undefined;
    return new Proxy(target, {
        get: (_t, prop) => {
            if (prop === 'then') return undefined;
            if (prop === Symbol.toPrimitive) return () => 0;
            return deepNoop();
        },
        apply: () => deepNoop(),
    });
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
        spawn: async () => null,
        passWithoutFight: async () => undefined,
        partyChoice: async (asked: { promptKey: string; optionKeys: string[] }) => {
            said.push(asked.promptKey);
            return asked.optionKeys[0];
        },
        placeGoldenChest: async () => null,
        awardMoney: () => undefined,
        walkAlliesTo: async () => undefined,
        walkInTarget: { x: 5, y: 5 },
        bossTile: { x: 5, y: 2 },
        scene: deepNoop(),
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
    // The Regi archive (optional): plain Keeper rows
    'aegis-cave-rock',
    'aegis-cave-ice',
    'aegis-cave-steel',
    'pitfall-valley',
    'northern-range',
    RASCAL_CHASE_ID,
    // Movements 3 to 5: the weathers, the sky, the wish and the lake trio
    'stormy-sea',
    'magma-cavern',
    'sky-tower',
    'meteor-cave',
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

/** The bosses on the story's path that say the template in their own voice (#5072 R55). */
const VOICED_ROWS = Object.keys(GUARDIAN_VOICES);

describe('the boss-encounter table', () => {
    it('keys every row on a real dungeon id (or a story run)', () => {
        const ids = new Set([...DUNGEON_REGISTRY.map(d => d.id), ...Object.keys(STORY_RUNS)]);
        for (const id of Object.keys(BOSS_ENCOUNTERS)) expect(ids).toContain(id);
    });

    it('lists every Act 1 guardian, so the next first scene has a row to change', () => {
        expect(Object.keys(BOSS_ENCOUNTERS).sort()).toEqual([...ACT_1, ...ACT_2_ROWS, ...ACT_3_ROWS, ...VOICED_ROWS, ...ACT_4_ROWS].sort());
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

/**
 * #3355 (owner 2026-11-01: "a lot of boss battles replay the bidoof scene
 * dialog still"; 2026-11-03: every legendary or boss has its own lines on
 * both visits). Doc 68 §1's first campaign, every dungeon of the four acts
 * (required and optional) and the story runs: none falls to the template,
 * on either visit, on or off its story beat, with or without the save.
 */
const ACT_3_CAMPAIGN = [
    'temporal-tower',
    'spacial-rift',
    'world-abyss',
    'the-nightmare',
    'dark-crater',
    'hidden-land',
    'wyvern-hill',
    'far-amp-plains',
    'vast-ice-mountain',
    'miracle-sea',
    'concealed-ruins',
    'sky-peak-summit',
];
const CAMPAIGN = [
    ...ACT_1,
    ...Array.from({ length: 15 }, (_, i) => getDungeonByIndex(i + 11)!.id),
    ...ACT_3_CAMPAIGN,
    ...ACT_4_ROWS,
    RASCAL_CHASE_ID,
    SKYREACH_BELL_ID,
];
/** Where the template plays on purpose, and why. */
const TEMPLATE_ON_PURPOSE: Record<string, readonly BossVisit[]> = {
    // Bidoof's first battle IS the template (the joke, owner 2026-10-13);
    // its revisit is the classic chest gag, short.
    'tiny-woods': ['first', 'revisit'],
};

/** A save that remembers nothing (every reader answers "no"). */
const BLANK_SAVE: EncounterMemory = {
    getChoice: () => Promise.resolve(null),
    setChoice: () => Promise.resolve(),
    hasBeat: () => Promise.resolve(false),
    getStoryFlag: () => Promise.resolve(false),
};

describe('every campaign boss has its own lines (#3355)', () => {
    it('covers doc 68 §1: its 44 dungeons (the dragon pick counted once, so 45 doors) and the two story runs', () => {
        expect(new Set(CAMPAIGN).size).toBe(45 + 2);
        for (const id of CAMPAIGN) expect(BOSS_ENCOUNTERS[id], id).toBeDefined();
    });

    it.each(CAMPAIGN)('%s never plays the guardian template', id => {
        const beat = bossStoryBeatOf(id);
        const cases: { visit: BossVisit; storyBeat?: string | null; storyMet?: boolean }[] = [
            { visit: 'first', storyBeat: null, storyMet: false },
            { visit: 'revisit', storyBeat: null, storyMet: false },
            ...(beat ? [{ visit: 'first' as const, storyBeat: beat }, { visit: 'revisit' as const, storyMet: true }] : []),
        ];
        for (const { visit, ...story } of cases) {
            if (TEMPLATE_ON_PURPOSE[id]?.includes(visit)) continue;
            for (const storyState of [undefined, BLANK_SAVE]) {
                const script = bossEncounterScript(id, visit, { storyGuardian: true, storyState, ...story });
                const label = `${id} ${visit} ${JSON.stringify(story)} save:${storyState !== undefined}`;
                expect(script, label).not.toBe(GUARDIAN_TEMPLATE_SHORT);
                expect(script.intro, label).not.toBe(playBossIntro);
            }
        }
    });

    it('keeps the allow-list honest: only Bidoof plays the template on purpose', () => {
        expect(Object.keys(TEMPLATE_ON_PURPOSE)).toEqual(['tiny-woods']);
        expect(bossEncounter('tiny-woods').revisit).toBe(GUARDIAN_TEMPLATE_SHORT);
    });

    it('never splices the comedy skeleton into a Keeper scene', () => {
        for (const [name, spec] of Object.entries({ ...ACT1_KEEPER_SCENES, ...ACT2_KEEPER_SCENES, ...ACT3_KEEPER_SCENES, ...ACT4_KEEPER_SCENES })) {
            for (const key of keeperSceneKeys(spec)) expect(key.startsWith('story.guardian.'), `${name}: ${key}`).toBe(false);
        }
    });

    it('lets a handed beat (storyJump, the director) win over the off-story pair on either visit', () => {
        for (const id of CAMPAIGN.filter(id => bossStoryBeatOf(id))) {
            const beat = bossStoryBeatOf(id);
            for (const visit of ['first', 'revisit'] as const) {
                for (const storyState of [undefined, BLANK_SAVE]) {
                    expect(bossSceneSource(id, visit, { storyGuardian: true, storyState, storyBeat: beat }), `${id} ${visit} handed`).toBe('story-first');
                    expect(bossSceneSource(id, visit, { storyGuardian: true, storyState, storyBeat: beat, storyMet: true }), `${id} ${visit} handed again`).toBe('story-first');
                    expect(bossSceneSource(id, visit, { storyGuardian: true, storyState, storyMet: true }), `${id} ${visit} met`).toBe('story-revisit');
                    expect(bossSceneSource(id, visit, { storyGuardian: true, storyState, storyBeat: null }), `${id} ${visit} off`).toMatch(/^row/);
                    expect(bossSceneSource(id, visit, { storyGuardian: false, storyState, storyBeat: beat }), `${id} ${visit} raid`).toBe('template');
                }
            }
        }
    });

    it('asks a party follower for the festival before Pecharunt’s finale, and nobody else for anything (doc 71 §16.1)', () => {
        expect(bossStoryPartyNeed('silent-chasm')).toEqual({ beat: 'act4.pecharunt', needs: 'act4.festival' });
        expect(Object.keys(BOSS_ENCOUNTERS).filter(id => bossStoryPartyNeed(id))).toEqual(['silent-chasm']);
        // A follower without it is handed no beat: the wild Pecharunt.
        expect(bossSceneSource('silent-chasm', 'first', { storyGuardian: true, storyState: BLANK_SAVE, storyBeat: null })).toBe('row-with-save');
        expect(bossEncounter('silent-chasm').first).not.toBe(GUARDIAN_TEMPLATE_SHORT);
    });

    it('meets a story Keeper off its beat with its own off-story lines', async () => {
        // Western Cave's off-beat pair is Act 1's own Mewtwo (its beat is the
        // Act 2 epilogue's pay-off), checked in "Mewtwo pays off" below.
        for (const id of CAMPAIGN.filter(id => bossStoryBeatOf(id) && id !== 'western-cave')) {
            for (const visit of ['first', 'revisit'] as const) {
                const script = bossEncounterScript(id, visit, { storyGuardian: true, storyState: BLANK_SAVE, storyBeat: null });
                const lines = await linesOf(script.intro, id);
                expect(lines.some(key => key.includes(`.wild.${visit}.`)), `${id} ${visit}: ${lines.join(', ')}`).toBe(true);
                expect(lines.some(key => key.startsWith('story.guardian.')), id).toBe(false);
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
        const lines = await linesOf(first.intro, 'tiny-woods');
        expect(lines).toContain('story.guardian.intro.1');
        expect(lines).toContain('story.guardian.snap.1');
        expect(lines).toContain('story.guardian.snap.7');
        // The full joke: three boxes of dots, as the plain template.
        expect(lines.filter(line => /^\.+$/.test(line))).toHaveLength(3);
    });

    it("says three of the intro's boss lines its own way, handing out a business title (doc 60 §7 R4)", async () => {
        const said = await linesOf(first.intro, 'tiny-woods');
        const plain = await linesOf(playBossIntro, 'tiny-woods');
        const own = BIDOOF_GUARDIAN_VOICE.voice.lines;
        expect(own).toEqual(['intro.2', 'snap.4', 'snap.5']);
        for (const slot of own) {
            expect(said).toContain(guardianVoiceKey('tiny-woods', slot));
            expect(said).not.toContain(`story.guardian.${slot}`);
        }
        // Every other line, in order, is the plain template's.
        expect(said.filter(line => !line.includes('.voice.'))).toEqual(
            plain.filter(line => !own.some(slot => line === `story.guardian.${slot}`)),
        );
    });

    it("keeps the template's outro: no Bidoof line after the fight, nor on a revisit", async () => {
        const outro = await linesOf(first.outro, 'tiny-woods', { [BIDOOF_SAVINGS_CHOICE_ID]: 'take' });
        const revisit = [
            ...(await linesOf(bossEncounter('tiny-woods').revisit.intro, 'tiny-woods')),
            ...(await linesOf(bossEncounter('tiny-woods').revisit.outro, 'tiny-woods')),
        ];
        expect([...outro, ...revisit].some(line => line.includes('story.guardian.voice.'))).toBe(false);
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
        // A raid wearing Sky Tower's id plays the short template.
        const lines = await linesOf(bossEncounterScript('sky-tower', 'first', { storyGuardian: false }).outro, 'sky-tower');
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

        // Not handed (Act 1, or Act 2 unreleased): Celebi's off-story meeting, never the template.
        const wild = bossEncounterScript('purity-forest', 'first', { storyGuardian: true, storyBeat: null });
        const wildLines = await linesOf(wild.intro, 'purity-forest');
        expect(wildLines).not.toContain('story.keeper.celebi.first.intro.1');
        expect(wildLines).toContain('story.keeper.celebi.wild.first.intro.1');
        const wildAgain = bossEncounterScript('purity-forest', 'revisit', { storyGuardian: true, storyBeat: null });
        expect(await linesOf(wildAgain.intro, 'purity-forest')).toContain('story.keeper.celebi.wild.revisit.intro.1');

        // Met already: the Keeper's revisit.
        const again = bossEncounterScript('purity-forest', 'revisit', { storyGuardian: true, storyMet: true });
        expect(await linesOf(again.intro, 'purity-forest')).toContain('story.keeper.celebi.revisit.intro.1');

        // A raid wearing the id never gets the Keeper.
        expect(bossEncounterScript('purity-forest', 'first', { storyGuardian: false, storyBeat: 'act2.celebi' })).toBe(GUARDIAN_TEMPLATE_SHORT);
    });
});

describe('Mewtwo pays off (A2-5e, #6489)', () => {
    it("is Western Cave's story beat, the epilogue's", () => {
        expect(bossStoryBeatOf('western-cave')).toBe(MEWTWO_PAYOFF_BEAT);
    });

    it("keeps Act 1's own scenes off the beat: the bespoke first meeting, then the revisit", async () => {
        expect(bossEncounterScript('western-cave', 'first', { storyGuardian: true, storyState: BLANK_SAVE, storyBeat: 'act1.mewtwo' }).intro).toBe(playMewtwoIntro);
        const revisit = bossEncounterScript('western-cave', 'revisit', { storyGuardian: true, storyState: BLANK_SAVE, storyBeat: null });
        const lines = await linesOf(revisit.intro, 'western-cave');
        expect(lines).toEqual(expect.arrayContaining(['story.keeper.mewtwo.revisit.intro.1', 'story.keeper.mewtwo.revisit.intro.2']));
        expect(lines.some(key => key.includes('.called.'))).toBe(false);
    });

    it('hears who called the hero when the director hands the floor the pay-off', async () => {
        const payoff = bossEncounterScript('western-cave', 'revisit', { storyGuardian: true, storyState: BLANK_SAVE, storyBeat: MEWTWO_PAYOFF_BEAT });
        const intro = await linesOf(payoff.intro, 'western-cave');
        const said = ['story.keeper.mewtwo.revisit.intro.1', 'story.keeper.mewtwo.revisit.called.1', 'story.keeper.mewtwo.revisit.called.2', 'story.keeper.mewtwo.revisit.called.3'];
        expect(intro.filter(key => said.includes(key))).toEqual(said);
        expect(intro).not.toContain('story.keeper.mewtwo.revisit.intro.2');
        expect(await linesOf(payoff.outro, 'western-cave')).toEqual(expect.arrayContaining(['story.keeper.mewtwo.payoff.outro.1', 'story.keeper.mewtwo.payoff.outro.2']));
    });

    it('says it has its answer on every visit after, and never asks again', async () => {
        const heard = bossEncounterScript('western-cave', 'revisit', { storyGuardian: true, storyState: BLANK_SAVE, storyMet: true });
        const lines = [...(await linesOf(heard.intro, 'western-cave')), ...(await linesOf(heard.outro, 'western-cave'))];
        expect(lines).toContain('story.keeper.mewtwo.heard.intro.1');
        expect(lines).toContain('story.keeper.mewtwo.heard.outro.1');
        expect(lines.some(key => key.includes('.called.') || key === 'story.keeper.mewtwo.revisit.intro.2')).toBe(false);
    });

    it('after the well, the plain revisit no longer says Mewtwo is still looking at a question', async () => {
        const afterWell: EncounterMemory = { ...BLANK_SAVE, hasBeat: beat => Promise.resolve(beat === 'act2.old-well') };
        const revisit = bossEncounterScript('western-cave', 'revisit', { storyGuardian: true, storyState: afterWell, storyBeat: null });
        const lines = await linesOf(revisit.intro, 'western-cave');
        expect(lines).toContain('story.keeper.mewtwo.revisit.intro.1');
        expect(lines).not.toContain('story.keeper.mewtwo.revisit.intro.2');
        expect(lines.some(key => key.includes('.called.'))).toBe(false);
    });
});

describe("Latios by latias-home (doc 68 §2.4, #6489)", () => {
    const answer = (picked: string | null) => () => Promise.resolve(picked);

    it("is harder when Latias stayed home and easier when she came, on Latios's own beat", async () => {
        expect(await storyChoiceHpScale('northern-range', 'act2.latios', answer('stay'))).toBe(BALANCE.latiasHomeHpScale['stay']);
        expect(await storyChoiceHpScale('northern-range', 'act2.latios', answer('come'))).toBe(BALANCE.latiasHomeHpScale['come']);
        expect(BALANCE.latiasHomeHpScale['stay']).toBeGreaterThan(1);
        expect(BALANCE.latiasHomeHpScale['come']).toBeLessThan(1);
    });

    it('reads the latias-home answer, and only on the beat', async () => {
        const asked: string[] = [];
        const reader = (id: string) => {
            asked.push(id);
            return Promise.resolve('stay');
        };
        expect(await storyChoiceHpScale('northern-range', null, reader)).toBe(1);
        expect(await storyChoiceHpScale('northern-range', 'act2.latias', reader)).toBe(1);
        expect(asked).toEqual([]);
        await storyChoiceHpScale('northern-range', 'act2.latios', reader);
        expect(asked).toEqual(['latias-home']);
    });

    it('is the full fight with no answer, an unknown answer, or on any other Keeper', async () => {
        expect(await storyChoiceHpScale('northern-range', 'act2.latios', answer(null))).toBe(1);
        expect(await storyChoiceHpScale('northern-range', 'act2.latios', answer('constructor'))).toBe(1);
        expect(await storyChoiceHpScale('pitfall-valley', 'act2.latias', answer('stay'))).toBe(1);
        expect(await storyChoiceHpScale('not-a-dungeon', 'act2.latios', answer('stay'))).toBe(1);
    });
});

/**
 * #5072 R55 (owner: Heatran "uses the bidoof dialogue which is fine, but
 * would be nice if it had a subtle twist"; Cobalion and Victini "no plot
 * elements to mention here?"): the bosses on the story's path with no scene
 * of their own say the template in their own voice. Same beats, one box of
 * dots each way, some lines their own, and a plot note before the chest.
 */
describe('the template in a boss\'s own voice (#5072 R55)', () => {
    it('voices the nine story-path bosses that had no scene of their own', () => {
        expect(VOICED_ROWS.map(id => getDungeonById(id)!.index)).toEqual([28, 33, 37, 38, 39, 40, 41, 42, 45]);
        for (const [id, voice] of Object.entries(GUARDIAN_VOICES)) expect(getDungeonById(id)!.boss.species, id).toBe(voice.species);
    });

    it('lists the bosses still on the plain template: the 50 after the story (dungeons 47 to 90, 93 to 98)', () => {
        const plain = DUNGEON_REGISTRY.filter(d => bossEncounter(d.id).first === GUARDIAN_TEMPLATE_SHORT).map(d => d.index);
        const postGame = [...Array.from({ length: 44 }, (_, i) => 47 + i), ...Array.from({ length: 6 }, (_, i) => 93 + i)];
        expect(plain).toEqual(postGame);
    });

    it.each(VOICED_ROWS)('%s plays its voice on both visits, never the plain template', id => {
        const row = bossEncounter(id);
        expect(row.first).toBe(row.revisit);
        for (const visit of ['first', 'revisit'] as const) {
            const script = bossEncounterScript(id, visit, { storyGuardian: true });
            expect(script).not.toBe(GUARDIAN_TEMPLATE_SHORT);
            expect(isGuardianTemplate(script), 'asks no party question').toBe(true);
        }
    });

    it.each(VOICED_ROWS)('%s says its own lines in the template\'s places, and the template\'s everywhere else', async id => {
        const voice = GUARDIAN_VOICES[id as keyof typeof GUARDIAN_VOICES];
        const script = bossEncounter(id).first;
        const said = [...(await linesOf(script.intro, id)), ...(await linesOf(script.outro, id))].join('\n');
        for (const slot of GUARDIAN_TEMPLATE_SLOTS) {
            const own = (voice.lines as readonly string[]).includes(slot);
            expect(said.includes(guardianVoiceKey(id, slot)), `${id} ${slot} voiced`).toBe(own);
            expect(said.includes(`story.guardian.${slot}`), `${id} ${slot} template`).toBe(!own);
        }
        // One box of dots each way, as the short template.
        expect(said.split('\n').filter(line => /^\.+$/.test(line))).toHaveLength(2);
    });

    it('says a plot note after the savings line and before the chest', async () => {
        const said = await linesOf(bossEncounter('northern-desert').first.outro, 'northern-desert');
        const at = (key: string) => said.findIndex(line => line.includes(key));
        const savings = at(guardianVoiceKey('northern-desert', 'outro.2')) + 2;
        expect(said[savings]).toBe('story.guardian.outro.4');
        expect(said[savings + 1]).toBe(guardianVoiceKey('northern-desert', 'note.1'));
        expect(said[savings + 2]).toBe(guardianVoiceKey('northern-desert', 'note.2'));
        expect(at('story.guardian.chest.1')).toBeGreaterThan(savings + 2);
    });

    it('leaves the plain template, and every raid or pit on a voiced floor, as it was', async () => {
        const plain = [...(await linesOf(GUARDIAN_TEMPLATE_SHORT.intro, 'craggy-coast')), ...(await linesOf(GUARDIAN_TEMPLATE_SHORT.outro, 'craggy-coast'))];
        expect(plain.some(line => line.includes('story.guardian.voice.'))).toBe(false);
        for (const id of VOICED_ROWS) {
            expect(bossEncounterScript(id, 'first', { storyGuardian: false }), id).toBe(GUARDIAN_TEMPLATE_SHORT);
        }
        expect(isGuardianTemplate(GUARDIAN_TEMPLATE)).toBe(true);
        expect(isGuardianTemplate(GUARDIAN_TEMPLATE_SHORT)).toBe(true);
        expect(isGuardianTemplate(bossEncounter('western-cave').first)).toBe(false);
    });
});
