import { describe, expect, it } from 'vitest';
import { enNode } from '../../../../../testing/en-pack';
import { plainStoryText } from '../../../story/ui/dialog/story-text-dialog/story-markup';
import { keeperSceneKeys, resolveKeeperBlock, isKeeperDirection, type KeeperBeat } from '../../../dungeon/scenes/keeper-scene';
import { CHIME_BELL, DARKRAI_FIRST, DARKRAI_VERDICT_CHOICE_ID, RESHIRAM_FIRST, ZEKROM_FIRST } from '../../../dungeon/scenes/keeper-scenes.act3';
import { CHIME_LOST_AND_FOUND, DARKRAI_MOUTH } from '../../../dungeon/scenes/keeper-scenes.act4';
import { ACT3_SQUARE_LINES } from './act3-square-cutscenes';
import { ACT3_NORTH_LINES } from './act3-north-cutscenes';
import { ACT4_SQUARE_LINES } from './act4-square-cutscenes';
import type { SceneLine } from '../../../story/scenes/story-staging';

/**
 * Act 3's dialogue pass (#5072 R53, R54, R56 to R58, R63): the threads the
 * owner asked to be unmistakable, held across the scenes that carry them, so
 * a later edit to one scene cannot quietly drop the other end.
 *
 * - The Partner's town has a name, Evensong, said at the offer (A3-2a), by
 *   Darkrai (A3-5b), at the Chasm's mouth on both sides of his verdict
 *   (A4-5a) and in the town itself (A4-7c).
 * - Chime's betrayal is said the morning after (A3-3a), owned under the bell
 *   with the hour it gave away (A3-3d), and apologized for in Act 4 (A4-5b,
 *   and first of all at the post, A4-7b).
 * - Alakazam's new lines on the summit stay haiku (#5072 R33).
 */

/** A line's English as a player reads it: the story box's markup tags (`[buyer]`, `[key]`) taken out. */
const english = (key: string): string => {
    const value = enNode(key);
    if (typeof value !== 'string') throw new Error(`no English for ${key}`);
    return plainStoryText(value);
};
const said = (lines: readonly SceneLine[]) => lines.map(line => english(line.key)).join(' ');
const keeperKeys = (beats: readonly KeeperBeat[]) => beats.filter(entry => !isKeeperDirection(entry)).map(entry => ('key' in entry ? entry.key : ''));
const mouth = (verdict: 'concede' | 'condemn') =>
    keeperKeys(resolveKeeperBlock(DARKRAI_MOUTH.intro, condition => 'choice' in condition && condition.choice === DARKRAI_VERDICT_CHOICE_ID && condition.is === verdict));

describe('Act 3 dialogue: the Partner\'s town is named, and paid off (R53, R56)', () => {
    it('is named at the offer, by Dialga, and the Partner answers to it', () => {
        const lane = ACT3_SQUARE_LINES.offer.lane;
        const named = lane.findIndex(line => english(line.key).includes('Evensong'));
        expect(lane[named]?.who).toBe('dialga');
        expect(lane[named + 1]).toMatchObject({ who: 'partner', emotion: 'Teary-Eyed' });
        expect(said(ACT3_SQUARE_LINES.offer.door)).toContain('Evensong');
    });

    it('says at the offer how it went (at 6:14, everyone home), which Chime owns under the bell', () => {
        expect(said(ACT3_SQUARE_LINES.offer.lane)).toContain('fourteen past six');
        expect(said(ACT3_SQUARE_LINES.offer.lane)).toContain('Everyone was home');
        const intro = keeperKeys(resolveKeeperBlock(CHIME_BELL.intro, () => false));
        const roll = intro.indexOf('story.act3.chime.bell.intro.10');
        expect(intro[roll + 1]).toBe('story.act3.chime.bell.intro.10b');
        expect(english('story.act3.chime.bell.intro.10b')).toContain('Fourteen past six');
    });

    it('is the town Darkrai remembers, and the Partner says so', () => {
        const keys = keeperSceneKeys(DARKRAI_FIRST);
        expect(english('story.keeper.darkrai.first.intro.8')).toContain('Evensong');
        expect(keys.indexOf('story.keeper.darkrai.first.intro.9')).toBeGreaterThan(keys.indexOf('story.keeper.darkrai.first.intro.8b'));
        expect(english('story.keeper.darkrai.first.intro.9')).toContain('Evensong is my town');
    });

    it('is down the Chasm on both sides of the verdict, and lit in the town at the end', () => {
        for (const verdict of ['concede', 'condemn'] as const) {
            expect(mouth(verdict).map(english).join(' '), verdict).toContain('Evensong');
        }
        expect(said(ACT4_SQUARE_LINES.evensong.lamps)).toContain('Darkrai said nobody knew it was here');
    });

    it('is at the end of the road both dragons describe (R57, the two doors in step)', () => {
        for (const [name, spec] of [
            ['Reshiram', RESHIRAM_FIRST],
            ['Zekrom', ZEKROM_FIRST],
        ] as const) {
            const keys = keeperSceneKeys(spec);
            const asked = keys.find(key => english(key).includes('Alakazam wants to hold Vast Ice Mountain still'));
            expect(asked, name).toBeDefined();
            expect(keys.map(english).join(' '), name).toContain('Everything that was taken is at the end of it.');
            expect(keys.map(english), name).toContain('…Evensong. {{nib}}\'s name. Chime.');
        }
    });
});

describe('Act 3 dialogue: Chime\'s betrayal, its reason and its aftermath (R63)', () => {
    it('is said the morning after: Chime was taking the bell to somebody', () => {
        const bell = ACT3_SQUARE_LINES.emptyPost.bell;
        expect(said(bell)).toContain('Chime was taking it to somebody');
        expect(bell.some(line => line.who === 'partner')).toBe(true);
    });

    it('is owned under the bell, and Chime says sorry before the fight and after it', () => {
        expect(english('story.act3.chime.bell.intro.2')).toContain('You were taking it to the buyer');
        expect(english('story.act3.chime.bell.intro.3')).toContain('Yes. I was.');
        const keys = keeperSceneKeys(CHIME_BELL);
        expect(keys).toEqual(expect.arrayContaining(['story.act3.chime.bell.intro.11b', 'story.act3.chime.bell.outro.2b']));
        expect(keys.indexOf('story.act3.chime.bell.intro.11b')).toBeLessThan(keys.indexOf('story.act3.chime.bell.challenge.1'));
    });

    it('is apologized for in Act 4: at the empty hook, and first of all at the post, before the bell is given', () => {
        expect(keeperSceneKeys(CHIME_LOST_AND_FOUND).map(english).join(' ')).toContain("I'm sorry");
        const bell = ACT4_SQUARE_LINES.post.bell;
        const sorry = bell.findIndex(line => english(line.key).includes("I'm sorry"));
        const gives = bell.findIndex(line => english(line.key).includes('give something back'));
        expect(sorry).toBeGreaterThan(0);
        expect(sorry).toBeLessThan(gives);
    });
});

describe("Act 3 dialogue: Alakazam's goodbye stays haiku (R58, #5072 R33)", () => {
    it('gives every line of his on the summit three lines, after an optional stage direction', () => {
        for (const line of ACT3_NORTH_LINES.map.hold.filter(line => line.who === 'alakazam')) {
            const rows = english(line.key).split('\n');
            const verse = rows[0]?.startsWith('(') ? rows.slice(1) : rows;
            expect(verse, line.key).toHaveLength(3);
        }
    });
});
