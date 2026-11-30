import { describe, expect, it } from 'vitest';
import { enNode } from '../../../../../testing/en-pack';
import { plainStoryText } from '../../../story/ui/dialog/story-text-dialog/story-markup';
import { isKeeperDirection, keeperSceneKeys, type KeeperBeat, type KeeperBlock, type KeeperLine } from '../../../dungeon/scenes/keeper-scene';
import { CHIME_BELL, CORSOLA_BOUND, PACHIRISU_BOUND, WINGULL_BOUND } from '../../../dungeon/scenes/keeper-scenes.act3';
import { CALYREX_FIRST, PECHARUNT_FIRST } from '../../../dungeon/scenes/keeper-scenes.act4';
import { JIRACHI_WEEK_LINES } from './jirachi-week-cutscene';
import { ACT3_SQUARE_LINES } from './act3-square-cutscenes';
import { ACT4_SQUARE_LINES } from './act4-square-cutscenes';

/**
 * The buyer's presence before the Chasm (owner 2026-11-29: "pecharun shadow
 * in act 3, giggles, and other small details might help"; report §2, §6
 * change 3). Each sign is seen or remarked on by a hero in one short line, so
 * a player can add them up before Pecharunt is on screen at B40F:
 *
 * | Sign | Scene |
 * |---|---|
 * | a sweet smell, like peaches, that goes off with Chime | A2-4 Jirachi's Week, day 3 |
 * | a sweet's purple wrapper under the slip box | A3-3a The empty post |
 * | the giggle down a snapped chain (the first) | A3 Corsola, Spacial Rift 12F |
 * | a peach-shaped shadow at the chain's end, and the giggle | A3-3d Under the waystation bell |
 * | the same shadow between the stash's shelves, and the giggle | A3-4a Nib |
 * | the giggle again | A3 Wingull, The Nightmare 9F |
 * | the giggle again | A3 Pachirisu, Dark Crater 14F |
 * | one purple chain link, joined to nothing | A4-1a Harrowfield |
 *
 * The Act 4 pass (#2065) added its own, which this table does not test:
 * Persian's purple-wrapped mochi at the bank (`story.act3.charter.mochi`), a
 * round shape and the giggle on the hill the night of the bell
 * (`story.act4.hold-it.shadow`), and the giggle up the Lost and Found's stairs
 * (`story.act4.lost-and-found.voice`).
 *
 * And the two who name it say how they know (report §6 change 5): Calyrex
 * (A4-1b) and Kirlia (A4-2a).
 */
const english = (key: string): string => {
    const value = enNode(key);
    if (typeof value !== 'string') throw new Error(`no English for ${key}`);
    return plainStoryText(value);
};
const said = (block: KeeperBlock): KeeperLine[] => (block as KeeperBeat[]).filter((entry): entry is KeeperLine => !isKeeperDirection(entry));

/** Pecharunt's own laugh, as the Chasm says it (A4-5c). */
const GIGGLE = 'Ehehe~.';

describe('the buyer, felt before it is seen (owner 2026-11-29)', () => {
    it('giggles the way Pecharunt does at the bottom of the Chasm', () => {
        expect(english('story.act4.pecharunt.first.intro.4c')).toContain(GIGGLE);
        expect(keeperSceneKeys(PECHARUNT_FIRST)).toContain('story.act4.pecharunt.first.intro.4c');
    });

    it('A2-4 day 3: the Partner smells something sweet that goes off with Chime', () => {
        const last = JIRACHI_WEEK_LINES.day3.after.at(-1)!;
        expect(last).toMatchObject({ who: 'partner', key: 'story.act2.jirachi.day3.6' });
        expect(english(last.key)).toMatch(/sweet/);
        expect(english(last.key)).toMatch(/Chime/);
    });

    it('A3-3a: a purple wrapper under the slip box, and the hero adds it to Corsola\'s sweet', () => {
        const [seen, thought] = ACT3_SQUARE_LINES.emptyPost.wrapper;
        expect(seen).toMatchObject({ who: 'narrator' });
        expect(english(seen.key)).toMatch(/wrapper/);
        expect(thought).toMatchObject({ who: 'hero', thought: true });
        expect(english(thought.key)).toMatch(/Corsola/);
    });

    it('A3-3d and A3-4a: the giggle is a line with no nameplate, and a hero saw the shape', () => {
        const chime = said(CHIME_BELL.outro);
        const giggle = chime.findIndex(line => line.key === 'story.act3.chime.bell.outro.giggle');
        expect(chime[giggle].who).toBe('narrator');
        expect(chime[giggle + 1]).toMatchObject({ who: 'hero', thought: true, key: 'story.act3.chime.bell.outro.shape' });
        const [nibGiggle, nibSaw] = ACT3_SQUARE_LINES.nib.shadow;
        expect(nibGiggle.who).toBe('narrator');
        expect(nibSaw).toMatchObject({ who: 'hero', thought: true });
        for (const key of ['story.act3.chime.bell.outro.giggle', 'story.act3.nib.shadow.1']) expect(english(key)).toBe(GIGGLE);
        for (const key of ['story.act3.chime.bell.outro.shape', 'story.act3.nib.shadow.2']) expect(english(key)).toMatch(/peach|round shape/);
    });

    it.each([
        ['Corsola', CORSOLA_BOUND, 'corsola', 'shiver'],
        ['Wingull', WINGULL_BOUND, 'wingull', 'guess'],
        ['Pachirisu', PACHIRISU_BOUND, 'pachirisu', 'guess'],
    ] as const)('%s: the giggle down the snapped chain, right after it snaps, and a hero says something about it', (_name, spec, slug, remark) => {
        const lines = said(spec.outro);
        const at = (key: string) => lines.findIndex(line => line.key === `story.act3.mochi.${slug}.freed.${key}`);
        expect(at('giggle')).toBe(at('0') + 1);
        expect(lines[at('giggle')].who).toBe('narrator');
        expect(english(`story.act3.mochi.${slug}.freed.giggle`)).toBe(GIGGLE);
        expect(at(remark)).toBe(at('giggle') + 1);
        expect(['hero', 'partner']).toContain(lines[at(remark)].who);
    });

    it('A4-1a: one purple link of chain by the stone, and the hero knows the purple', () => {
        const [seen, thought] = ACT4_SQUARE_LINES.harrowfield.link;
        expect(english(seen.key)).toMatch(/purple/);
        expect(english(seen.key)).toMatch(/link of chain/);
        expect(thought).toMatchObject({ who: 'hero', thought: true });
    });
});

describe('the two who name it say how they know (report §6 change 5)', () => {
    it('Calyrex: the three masked ones ate at its table, before the sweets, right after it names Pecharunt', () => {
        const keys = keeperSceneKeys(CALYREX_FIRST);
        const named = keys.indexOf('story.act4.calyrex.first.rev.2');
        expect(keys.indexOf('story.act4.calyrex.first.rev.know')).toBe(named + 1);
        expect(english('story.act4.calyrex.first.rev.know')).toMatch(/masked ones ate at our table/);
    });

    it('Kirlia: it feels what people fear, and on the Paths it is always the same name', () => {
        const board = ACT4_SQUARE_LINES.lastlight.board.map(line => line.key);
        expect(board.indexOf('story.act4.lastlight.8b')).toBe(board.indexOf('story.act4.lastlight.8') + 1);
        expect(ACT4_SQUARE_LINES.lastlight.board[board.indexOf('story.act4.lastlight.8b')].who).toBe('kirlia');
        expect(english('story.act4.lastlight.8b')).toMatch(/same name/);
    });
});
