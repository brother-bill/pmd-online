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
import { DARKRAI_VERDICT_CHOICE_ID } from './keeper-scenes.act3';
import { ACT4_KEEPER_SCENES, CHIME_LOST_AND_FOUND, DARKRAI_MOUTH } from './keeper-scenes.act4';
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

    it('has Chime count with its back turned, the Partner turn to it with a "!", and Chime turn back for its last line', () => {
        const beats = CHIME_LOST_AND_FOUND.intro as KeeperBeat[];
        const at = (key: string) => beats.findIndex(entry => !isKeeperDirection(entry) && entry.key === `story.act4.lost-and-found.${key}`);
        const where = (match: (entry: KeeperBeat) => boolean) => beats.findIndex(match);

        // Its back to the team before a word is said.
        expect(beats[0]).toEqual({ face: 'keeper', to: 'up' });
        // A '…' per count ("One, two."), and its nod, before the line that counts.
        const counts = beats.flatMap((entry, i) => ('emote' in entry && entry.emote === 'keeper' && entry.glyph === '…' ? [i] : []));
        expect(counts).toHaveLength(2);
        const nod = where(entry => 'anim' in entry && entry.anim === 'keeper');
        expect(beats[nod]).toEqual({ anim: 'keeper', name: 'Nod', fallback: 'Idle' });
        expect(Math.max(...counts, nod)).toBeLessThan(at('2'));
        expect(Math.min(...counts)).toBeGreaterThan(at('1'));
        // The Partner turns to it, with a '!', to ask.
        const partnerTurns = where(entry => 'face' in entry && entry.face === 'partner' && entry.to === 'keeper');
        const partnerStarts = where(entry => 'emote' in entry && entry.emote === 'partner' && entry.glyph === '!');
        expect(partnerTurns).toBeGreaterThan(at('3'));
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
        expect(keys(CHIME_LOST_AND_FOUND.intro as KeeperBeat[])).toEqual(
            [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 'voice.0', 'voice.1'].map(n => `story.act4.lost-and-found.${n}`),
        );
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
