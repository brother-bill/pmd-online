import { describe, expect, it } from 'vitest';
import { enNode } from '../../../../testing/en-pack';
import {
    isKeeperDirection,
    isKeeperStagingDirection,
    isKeeperVariant,
    keeperSceneBeats,
    keeperSceneKeys,
    resolveKeeperBlock,
    type KeeperBeat,
    type KeeperLine,
    type KeeperSceneSpec,
    type KeeperStagingDirection,
} from './keeper-scene';
import { AZELF_FIRST } from './keeper-scenes.act2';
import { ARCEUS_FIRST, DARKRAI_VERDICT_CHOICE_ID } from './keeper-scenes.act3';
import {
    ACT4_KEEPER_SCENES,
    CHIME_LOST_AND_FOUND,
    CREDITS_VOWS,
    DARKRAI_MOUTH,
    FEZANDIPITI_FIRST,
    MUNKIDORI_FIRST,
    OKIDOGI_FIRST,
    PECHARUNT_FIRST,
    THIRD_VOW_CHOICE_ID,
    TYRANITAR_CHASM_FLAG,
    TYRANITAR_PATH_FLAGS,
} from './keeper-scenes.act4';
import { BOSS_ENDING_BGM } from '../../../shared/config/music-registry';
import { storySfxCue } from '../../story/config/story-sound.config';
import { keeperSceneAnimations } from './cutscene-assets';
import { floorEncounterBeats } from './floor-encounter';
import { floorEncounterDef } from '../../story/config/story-floor-encounters.config';

/**
 * Act 4's two Chasm floor scenes, staged (the mouth, A4-5a; the Lost and
 * Found, A4-5b). Both are `scene` encounters: `floor-encounter.ts` stands
 * the speaker as a display actor and plays the intro's staging directions
 * between its boxes (`floor-staging.ts`). The specs are data, so this holds
 * the data to what that floor can play.
 */

const FLOOR_SCENES = { 'act4.mouth': DARKRAI_MOUTH, 'act4.lost-and-found': CHIME_LOST_AND_FOUND } as const;

/** What stands on a `scene` encounter's floor: the display actor and the two leads (no cast). */
const ON_STAGE = new Set(['keeper', 'hero', 'partner']);
const LEADS = new Set(['keeper', 'hero', 'partner']);

const staging = (beats: readonly KeeperBeat[]): KeeperStagingDirection[] =>
    beats.filter((entry): entry is KeeperStagingDirection => isKeeperDirection(entry) && isKeeperStagingDirection(entry));
const keys = (beats: readonly KeeperBeat[]): string[] => beats.flatMap(entry => (isKeeperDirection(entry) ? [] : [entry.key]));

/** The body a staging direction moves, or null for one that names none (shake, flash). */
function named(entry: KeeperStagingDirection): string | null {
    if ('walk' in entry) return entry.walk;
    if ('face' in entry) return entry.face;
    if ('emote' in entry) return entry.emote;
    if ('pan' in entry) return entry.pan;
    if ('anim' in entry) return entry.anim;
    return null;
}

/** The Lost and Found as heard with Tyranitar on his feet beside the team, or without him. */
const lostAndFound = (tyranitar: boolean): KeeperBeat[] =>
    resolveKeeperBlock(CHIME_LOST_AND_FOUND.intro, condition => tyranitar && 'guest' in condition && condition.guest === TYRANITAR_CHASM_FLAG);

const mouth = (verdict: 'concede' | 'condemn') =>
    resolveKeeperBlock(DARKRAI_MOUTH.intro, condition => 'choice' in condition && condition.choice === DARKRAI_VERDICT_CHOICE_ID && condition.is === verdict);

describe("Act 4's Chasm floor scenes, staged (the mouth, the Lost and Found)", () => {
    it('are scene encounters with no cast, so the keeper, the hero and the Partner are the whole stage', () => {
        for (const [beat, spec] of Object.entries(FLOOR_SCENES)) {
            const def = floorEncounterDef(beat);
            expect(def?.kind, beat).toBe('scene');
            expect(def?.scene, beat).toBe(spec);
            expect(spec.cast, beat).toBeUndefined();
        }
    });

    it('names only bodies that are on stage, and turns only toward one of them', () => {
        for (const [beat, spec] of Object.entries(FLOOR_SCENES)) {
            const directions = staging(keeperSceneBeats(spec));
            expect(directions.length, beat).toBeGreaterThan(0);
            for (const entry of directions) {
                const id = named(entry);
                if (id !== null) expect(ON_STAGE.has(id), `${beat}: ${JSON.stringify(entry)}`).toBe(true);
                if ('face' in entry && LEADS.has(entry.to)) expect(entry.to, beat).not.toBe(entry.face);
            }
        }
    });

    it('carries only directions a floor plays, so the floor drops none of them', () => {
        for (const [beat, spec] of Object.entries(FLOOR_SCENES)) {
            for (const holds of [() => true, () => false]) {
                const heard = resolveKeeperBlock(spec.intro, holds);
                expect(floorEncounterBeats(spec.intro, holds), beat).toEqual(heard);
            }
            expect(spec.challenge, beat).toEqual([]);
            expect(spec.outro, beat).toEqual([]);
        }
    });

    it("stages both sides of Darkrai's verdict: the leads face it and it turns to the hero, then each side its own", () => {
        expect(DARKRAI_MOUTH.intro.every(isKeeperVariant)).toBe(true);
        const turns = [
            { face: 'hero', to: 'keeper' },
            { face: 'partner', to: 'keeper' },
            { face: 'keeper', to: 'hero' },
            // Owner playtest 2026-11-29: the Partner starts at Darkrai, met far from its crater.
            { emote: 'partner', glyph: '!' },
        ];
        expect(staging(mouth('concede'))).toEqual([...turns, { anim: 'keeper', name: 'Pose', fallback: 'Idle' }, { emote: 'keeper', glyph: '…' }]);
        expect(staging(mouth('condemn'))).toEqual([...turns, { shake: 'light' }, { emote: 'partner', glyph: '…' }]);
    });

    it('turns everyone after the narration that sets the mouth, and before Darkrai speaks', () => {
        for (const verdict of ['concede', 'condemn'] as const) {
            const beats = mouth(verdict);
            const firstTurn = beats.findIndex(entry => 'face' in entry);
            const firstWord = beats.findIndex(entry => !isKeeperDirection(entry) && entry.who === 'keeper');
            expect(beats[0], verdict).toMatchObject({ who: 'narrator', key: `story.act4.mouth.${verdict}.0` });
            expect(firstTurn, verdict).toBeGreaterThan(0);
            expect(firstTurn, verdict).toBeLessThan(firstWord);
        }
    });

    it.each([
        { tyranitar: true, count: 3, line: 'three' },
        { tyranitar: false, count: 2, line: '2' },
    ])('has Chime count with its back turned (Tyranitar there: $tyranitar), the Partner turn to it with a "!", and Chime turn back for its last line', ({ tyranitar, count, line }) => {
        const beats = lostAndFound(tyranitar);
        const at = (key: string) => beats.findIndex(entry => !isKeeperDirection(entry) && entry.key === `story.act4.lost-and-found.${key}`);
        const where = (match: (entry: KeeperBeat) => boolean) => beats.findIndex(match);

        // Its back to the team before a word is said.
        expect(beats[0]).toEqual({ face: 'keeper', to: 'up' });
        // A '…' per count ("One, two, three." with Tyranitar, "One, two." without), and its nod, before the line that counts.
        const counts = beats.flatMap((entry, i) => ('emote' in entry && entry.emote === 'keeper' && entry.glyph === '…' ? [i] : []));
        expect(counts).toHaveLength(count);
        const nod = where(entry => 'anim' in entry && entry.anim === 'keeper');
        expect(beats[nod]).toEqual({ anim: 'keeper', name: 'Nod', fallback: 'Idle' });
        expect(Math.max(...counts, nod)).toBeLessThan(at(line));
        expect(at(line)).toBe(nod + 1);
        expect(Math.min(...counts)).toBeGreaterThan(at('1'));
        // The Partner turns to it, with a '!', to ask.
        const partnerTurns = where(entry => 'face' in entry && entry.face === 'partner' && entry.to === 'keeper');
        const partnerStarts = where(entry => 'emote' in entry && entry.emote === 'partner' && entry.glyph === '!');
        expect(partnerTurns).toBeGreaterThan(at('3'));
        expect(at('3')).toBeGreaterThan(at(line));
        expect(partnerTurns).toBeLessThan(partnerStarts);
        expect(partnerStarts).toBeLessThan(at('4'));
        // Chime turns to the Partner for its last line, and not before.
        const chimeTurns = where(entry => 'face' in entry && entry.face === 'keeper' && entry.to === 'partner');
        expect(chimeTurns).toBeGreaterThan(at('4'));
        expect(chimeTurns).toBe(at('5') - 1);
    });

    it('keeps every line: the same keys, in order, with staging only between them', () => {
        // #5072 R56: each side names Evensong after Darkrai's first line.
        // R60: both sides end on the Partner saying how far down, and who is there.
        // Owner playtest 2026-11-29: the surprise and the wrong guess (seen, guess) before Darkrai's
        // answer, and the Partner's fear (fear) before the last line.
        const M = 'story.act4.mouth';
        expect(keys(mouth('concede'))).toEqual([`${M}.concede.0`, `${M}.seen`, `${M}.guess`, ...[1, 'evensong', 2, 3].map(n => `${M}.concede.${n}`), `${M}.fear`, `${M}.down`]);
        expect(keys(mouth('condemn'))).toEqual([`${M}.condemn.0`, `${M}.seen`, `${M}.guess`, ...[1, 'evensong'].map(n => `${M}.condemn.${n}`), `${M}.fear`, `${M}.down`]);
        // #5072 R63: the empty hook's apology (6), and the Partner counting it (7); R31: the shelves named (8), and the rest below (9);
        // owner playtest 2026-11-29: Pecharunt's giggle from below, and the Partner placing it.
        // Doc 71 A4-5b: "One, two, three." with Tyranitar, "One, two." without; the rest the same.
        expect(keys(lostAndFound(false))).toEqual(
            [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 'voice.0', 'voice.1'].map(n => `story.act4.lost-and-found.${n}`),
        );
        expect(keys(lostAndFound(true))).toEqual(
            [0, 1, 'three', 3, 4, 5, 6, 7, 8, 9, 'voice.0', 'voice.1'].map(n => `story.act4.lost-and-found.${n}`),
        );
        expect(enNode('story.act4.lost-and-found.three')).toBe('(no chime at all) One, two, three. Good.');
        expect(enNode('story.act4.lost-and-found.2')).toBe('(no chime at all) One, two. Good.');
    });

    it('declares every { anim } through keeperSceneAnimations, on the body that plays it', () => {
        for (const [beat, spec] of Object.entries(FLOOR_SCENES)) {
            const species = floorEncounterDef(beat)?.species ?? '';
            const needs = keeperSceneAnimations(spec, species);
            const keeper = needs.stage.find(body => body.species === species);
            expect(keeper, beat).toBeDefined();
            const declared: Record<string, readonly string[]> = { keeper: keeper?.animations ?? [], hero: needs.hero, partner: needs.partner };
            const anims = staging(keeperSceneBeats(spec)).filter(entry => 'anim' in entry);
            expect(anims.length, beat).toBeGreaterThan(0);
            for (const entry of anims) {
                if (!('anim' in entry)) continue;
                const own = declared[entry.anim] ?? [];
                expect(own, `${beat}: ${entry.name}`).toContain(entry.name);
                expect(entry.fallback, `${beat}: ${entry.name} has a fallback`).toBeDefined();
                if (entry.fallback) expect(own, `${beat}: ${entry.fallback}`).toContain(entry.fallback);
            }
        }
    });

    it('has an English line for every key it can say', () => {
        for (const [beat, spec] of Object.entries(FLOOR_SCENES)) {
            for (const key of keeperSceneKeys(spec)) expect(typeof enNode(key), `${beat}: ${key}`).toBe('string');
        }
    });

    it('has an English line for every key every Act 4 Keeper scene can say', () => {
        for (const [name, spec] of Object.entries(ACT4_KEEPER_SCENES) as [string, KeeperSceneSpec][]) {
            for (const key of keeperSceneKeys(spec)) expect(typeof enNode(key), `${name}: ${key}`).toBe('string');
        }
    });
});

describe('Act 4 story pass, 2026-11-29: the hero thinks before they answer (doc 14 §4a, doc 71 §23)', () => {
    it("every thought is the hero's and bracketed in its English, and only Pecharunt's scene has them", () => {
        const thoughtsBy = new Map<string, KeeperLine[]>();
        for (const [name, spec] of Object.entries(ACT4_KEEPER_SCENES) as [string, KeeperSceneSpec][]) {
            const thoughts = keeperSceneBeats(spec).filter((entry): entry is KeeperLine => !isKeeperDirection(entry) && entry.thought === true);
            if (thoughts.length) thoughtsBy.set(name, thoughts);
            for (const line of thoughts) {
                expect(line.who, `${name}: ${line.key}`).toBe('hero');
                expect(enNode(line.key), `${name}: ${line.key}`).toMatch(/^\(.*\)$/s);
            }
        }
        expect([...thoughtsBy.keys()]).toEqual(['PECHARUNT_FIRST']);
        // Knowing the giggle, wanting the chains shut too, and the last mochi's pull.
        expect(thoughtsBy.get('PECHARUNT_FIRST')?.map(line => line.key.replace('story.act4.pecharunt.first.', ''))).toEqual([
            'intro.1c',
            'phase2.waver.2',
            'mochi.0c',
        ]);
    });
});

describe("Pecharunt's chains (keeper-chains.ts, owner 2026-11-29: on the hands' joint points, any species)", () => {
    type Chains = Extract<KeeperBeat, { chains: string }>;
    const isChains = (entry: KeeperBeat): entry is Chains => isKeeperDirection(entry) && 'chains' in entry;
    /** A block's beats as one list of words: a line by its key's last parts, a chain by what it does. */
    const words = (beats: readonly KeeperBeat[]): string[] =>
        beats.flatMap(entry => {
            if (isChains(entry)) return [`chains:${entry.chains}:${entry.state ?? 'bind'}${entry.joint ? `:${entry.joint}` : ''}`];
            if (isKeeperDirection(entry)) return 'walk' in entry ? [`walk:${entry.walk}`] : 'anim' in entry ? [`anim:${entry.anim}:${entry.name}`] : 'leave' in entry ? [`leave:${entry.leave}`] : [];
            return [entry.key.split('.').slice(-2).join('.')];
        });
    /** `after` comes right after `before` in `list` (directions between them that are not chains are allowed). */
    const follows = (list: string[], before: string, after: string) => {
        const at = list.indexOf(before);
        expect(at, before).toBeGreaterThanOrEqual(0);
        expect(list.slice(at + 1).find(word => word.startsWith('chains:') || !word.includes(':')), `${before} → ${after}`).toBe(after);
    };
    const scene = (key: string) => ACT4_KEEPER_SCENES[key as keyof typeof ACT4_KEEPER_SCENES] as KeeperSceneSpec;

    it('binds the Partner after the chains turn for them, bites on the Hurt, loosens a link and bites again, and lets go at the unbinding', () => {
        const outro = words(resolveKeeperBlock(scene('PECHARUNT_FIRST').outro, () => true));
        follows(outro, 'phase2.0', 'chains:partner:bind');
        expect(outro.indexOf('walk:partner')).toBe(outro.indexOf('chains:partner:bind') + 1);
        follows(outro, 'phase2.3', 'chains:partner:taut');
        expect(outro.indexOf('anim:partner:Hurt')).toBe(outro.indexOf('chains:partner:taut') + 1);
        expect(outro.slice(outro.indexOf('chains:all:loosened'), outro.indexOf('chains:all:loosened') + 3)).toEqual(['chains:all:loosened', 'shake.0', 'chains:all:taut']);
        follows(outro, 'unbind.0', 'chains:all:slack');
        expect(outro.indexOf('chains:all:release')).toBe(outro.indexOf('unbind.3') - 1);
    });

    it('holds the Loyal Three by the neck from Pecharunt, in its intro and as its outro comes back', () => {
        const intro = words(resolveKeeperBlock(scene('PECHARUNT_FIRST').intro, () => true));
        const outro = words(resolveKeeperBlock(scene('PECHARUNT_FIRST').outro, () => true));
        for (const who of ['okidogi', 'munkidori', 'fezandipiti']) {
            expect(intro).toContain(`chains:${who}:bind:neck`);
            expect(outro.indexOf(`chains:${who}:bind:neck`)).toBeLessThan(outro.indexOf('waves.0'));
        }
    });

    it("chains each Loyal Three's neck up the path: held, it breaks before the snap, re-forms at the line, bites and pulls it off", () => {
        for (const [key, reforms] of [['OKIDOGI_FIRST', 'snap.4'], ['MUNKIDORI_FIRST', 'snap.4'], ['FEZANDIPITI_FIRST', 'snap.3']] as const) {
            const spec = scene(key);
            expect(words(resolveKeeperBlock(spec.intro, () => true))[0]).toBe('chains:keeper:bind:neck');
            const outro = words(resolveKeeperBlock(spec.outro, () => true));
            expect(outro.slice(0, 4)).toEqual(['chains:keeper:bind:neck', 'chains:keeper:taut', 'chains:keeper:release', 'snap.0']);
            expect(outro[outro.indexOf(reforms) - 1]).toBe('chains:keeper:bind:neck');
            for (const option of ['kind', 'silent']) {
                const reply = words(spec.outroChoice!.replies[option]);
                expect(reply.slice(-4)).toEqual(['chains:keeper:taut', 'first.pulled', 'walk:keeper', 'leave:keeper']);
            }
        }
    });

    it('names only states the rig knows, in every Act 4 scene', () => {
        for (const spec of Object.values(ACT4_KEEPER_SCENES)) {
            for (const entry of keeperSceneBeats(spec as KeeperSceneSpec)) {
                if (!isChains(entry)) continue;
                expect(['slack', 'taut', 'loosened', 'release', undefined]).toContain(entry.state);
            }
        }
    });
});

describe("Pecharunt's hoard (keeper-hoard.ts, doc 71 §15 item 10): hung, then lifted at the unbinding", () => {
    const scene = PECHARUNT_FIRST;
    const hoards = (block: KeeperSceneSpec['intro']) =>
        resolveKeeperBlock(block, () => true).flatMap(entry => (isKeeperDirection(entry) && 'hoard' in entry ? [entry.hoard] : []));

    it('hangs in the intro, before a word, and again as the outro comes up on its new stage', () => {
        expect(scene.intro[0]).toEqual({ hoard: 'hang' });
        expect(scene.outro[0]).toEqual({ hoard: 'hang' });
        expect(hoards(scene.intro)).toEqual(['hang']);
        expect(hoards(scene.outro)).toEqual(['hang', 'lift']);
    });

    it('lifts as every chain lets go, with the rising rush', () => {
        const outro = resolveKeeperBlock(scene.outro, () => true);
        const release = outro.findIndex(entry => isKeeperDirection(entry) && 'chains' in entry && entry.chains === 'all' && entry.state === 'release');
        expect(outro[release + 1]).toEqual({ hoard: 'lift' });
        const rush = storySfxCue('risingRush');
        expect(outro.slice(release + 2, release + 2 + rush.length)).toEqual(rush);
    });
});

describe("Pecharunt's credits (doc 71 A4-6a): the roll, not narrated boxes", () => {
    const P = 'story.act4.pecharunt.first.credits';
    const after = resolveKeeperBlock(PECHARUNT_FIRST.after ?? [], () => true);
    /** The block as words: a line by its key's last part, the music by its track, the roll as `credits`. */
    const words = after.flatMap(entry => {
        if (!isKeeperDirection(entry)) return [entry.key.replace(`${P}.`, '')];
        if ('music' in entry) return [`music:${entry.music}`];
        if ('credits' in entry) return ['credits'];
        return [];
    });
    const roll = after.find((entry): entry is Extract<KeeperBeat, { credits: unknown }> => isKeeperDirection(entry) && 'credits' in entry);

    it('sets the scene over the guild, rolls under the Ending Theme, and says its last two lines under the Epilogue Theme', () => {
        expect(words).toEqual([`music:${BOSS_ENDING_BGM.endingTheme}`, '1', 'credits', `music:${BOSS_ENDING_BGM.epilogueTheme}`, '8', '9']);
        expect(after[0]).toEqual({ black: true, backdrop: 'guild-hall' });
    });

    it("rolls the Partner's three lines between its blocks, in the Partner's voice", () => {
        expect(roll?.credits.between).toEqual([
            { who: 'partner', key: `${P}.3` },
            { who: 'partner', key: `${P}.5` },
            { who: 'partner', key: `${P}.7`, emotion: 'Happy' },
        ]);
    });

    it('reads back the three vows, each as the scene that asks it asks it', () => {
        expect(roll?.credits.vows).toBe(CREDITS_VOWS);
        expect(CREDITS_VOWS).toEqual([
            { id: AZELF_FIRST.choice?.id, promptKey: AZELF_FIRST.choice?.promptKey },
            { id: ARCEUS_FIRST.choice?.id, promptKey: ARCEUS_FIRST.choice?.promptKey },
            { id: THIRD_VOW_CHOICE_ID, promptKey: PECHARUNT_FIRST.outroChoice?.promptKey },
        ]);
    });

    it('no longer narrates the roll: the stage-note boxes are gone from the scene and the packs', () => {
        const spoken = keeperSceneKeys(PECHARUNT_FIRST);
        for (const gone of ['2', '4', '6']) {
            expect(spoken).not.toContain(`${P}.${gone}`);
            expect(enNode(`${P}.${gone}`)).toBeUndefined();
        }
        for (const kept of ['1', '3', '5', '7', '8', '9']) expect(spoken).toContain(`${P}.${kept}`);
    });
});

describe("The Loyal Three's voices (doc 71 §5, §15 item 6): bound while the chain holds, free from the snap until it re-forms", () => {
    const LOYAL = { OKIDOGI_FIRST, MUNKIDORI_FIRST, FEZANDIPITI_FIRST } as const;
    const lines = (beats: readonly KeeperBeat[]): KeeperLine[] => beats.filter((entry): entry is KeeperLine => !isKeeperDirection(entry));
    const keeperVoices = (beats: readonly KeeperBeat[]) => lines(beats).filter(line => line.who === 'keeper').map(line => line.voice);
    /** The outro split at its chain directions: held, glows taut, breaks, re-forms. */
    const outroAt = (spec: KeeperSceneSpec) => {
        const outro = spec.outro as KeeperBeat[];
        const chains = outro.flatMap((entry, at) => (isKeeperDirection(entry) && 'chains' in entry ? [at] : []));
        // NECK_CHAIN_HELD, taut, release, then NECK_CHAIN_REFORMS (the one that reaches back down).
        const reforms = outro.findIndex(entry => isKeeperDirection(entry) && 'chains' in entry && 'from' in entry && !('reach' in entry));
        return { outro, release: chains[2]!, reforms };
    };

    it('each Path stages Tyranitar as its guest by that Path\'s join flag: never spawned, never a line (doc 71 §15 item 5)', () => {
        const paths = { OKIDOGI_FIRST: 'rock-path', MUNKIDORI_FIRST: 'side-path', FEZANDIPITI_FIRST: 'forest-path' } as const;
        for (const [name, spec] of Object.entries(LOYAL)) {
            expect(spec.cast, name).toEqual([
                { id: 'tyranitar', species: 'Tyranitar', dexNo: 248, offset: { x: -2, y: 2 }, guest: TYRANITAR_PATH_FLAGS[paths[name as keyof typeof paths]] },
            ]);
            expect(keeperSceneBeats(spec).some(entry => !isKeeperDirection(entry) && entry.who === 'cast:tyranitar'), name).toBe(false);
        }
    });

    for (const [name, spec] of Object.entries(LOYAL)) {
        it(`${name}: bound before the fight and through it`, () => {
            const before = [...(spec.intro as KeeperBeat[]), ...(spec.challenge as KeeperBeat[])];
            expect(keeperVoices(before).length).toBeGreaterThan(0);
            expect(new Set(keeperVoices(before))).toEqual(new Set(['bound']));
        });

        it(`${name}: free from the break to the re-forming, bound again after it and in the parting reply`, () => {
            const { outro, release, reforms } = outroAt(spec);
            expect(outro[release]).toEqual({ chains: 'keeper', state: 'release' });
            expect(reforms).toBeGreaterThan(release);
            const free = keeperVoices(outro.slice(release, reforms));
            expect(free.length).toBeGreaterThan(0);
            expect(new Set(free)).toEqual(new Set(['free']));
            const after = keeperVoices(outro.slice(reforms));
            expect(after.length).toBeGreaterThan(0);
            expect(new Set(after)).toEqual(new Set(['bound']));
            expect(keeperVoices(spec.outroChoice?.replies['kind'] ?? [])).toEqual(['bound']);
        });

        it(`${name}: only the Keeper's own lines carry a voice`, () => {
            const others = lines(keeperSceneBeats(spec)).filter(line => line.who !== 'keeper');
            expect(others.length).toBeGreaterThan(0);
            for (const line of others) expect(line.voice, line.key).toBeUndefined();
        });
    }

    it('no other Act 4 scene speaks in a voice', () => {
        const voiced = Object.entries(ACT4_KEEPER_SCENES)
            .filter(([, spec]) => lines(keeperSceneBeats(spec)).some(line => line.voice !== undefined))
            .map(([name]) => name);
        expect(voiced.sort()).toEqual(Object.keys(LOYAL).sort());
    });
});
