import { enText } from '../../../../testing/en-pack';
import {
    FIRST_VOW_CHOICE_ID,
    FIRST_VOW_OPTIONS,
    KEPT_BEAT,
    SECOND_VOW_CHOICE_ID,
    SECOND_VOW_OPTIONS,
    THIRD_VOW_CHOICE_ID,
    THIRD_VOW_OPTIONS,
    VOW_LOG_HEADING_KEY,
    VOW_TABLE,
    type VowRow,
} from './vows.config';

/**
 * The one vow table. The keeper scenes in `features/dungeon` record their
 * answers under these ids and options today (`keeper-scenes.act2.ts`'s
 * `FIRST_VOW_CHOICE_ID` and Azelf's inline options, `.act3.ts`'s and
 * `.act4.ts`'s `*_VOW_CHOICE_ID` / `*_VOW_OPTIONS`), so they are pinned here
 * as literals: a save already holds them, and renaming one here would
 * forget every answer recorded under the old one.
 */
describe('vows.config (doc 68 §3.4)', () => {
    it('pins the ids and options the keeper scenes record', () => {
        expect(FIRST_VOW_CHOICE_ID).toBe('vow-1');
        expect(FIRST_VOW_OPTIONS).toEqual(['yes', 'later', 'silent']);
        expect(SECOND_VOW_CHOICE_ID).toBe('vow-2');
        expect(SECOND_VOW_OPTIONS).toEqual(['answered', 'both', 'look']);
        expect(THIRD_VOW_CHOICE_ID).toBe('vow-3');
        expect(THIRD_VOW_OPTIONS).toEqual(['remember', 'thanks', 'count']);
        expect(KEPT_BEAT).toBe('act4.unbinding');
    });

    it('lists the rows in story order: the lake, the wells, "Keep it.", the goodbye', () => {
        expect(VOW_TABLE.map(row => row.id)).toEqual(['vow-1', 'vow-2', 'kept', 'vow-3']);
    });

    it("asks each vow with the prompt the keeper scene shows, and labels each option with that prompt's own words", () => {
        const vows = VOW_TABLE.filter((row): row is VowRow => row.kind === 'vow');
        expect(vows.map(row => [row.id, row.promptKey])).toEqual([
            ['vow-1', 'story.keeper.azelf.first.vow.ask'],
            ['vow-2', 'story.keeper.arceus.first.vow.ask'],
            ['vow-3', 'story.act4.vow-3.ask'],
        ]);
        const options: Record<string, readonly string[]> = {
            'vow-1': FIRST_VOW_OPTIONS,
            'vow-2': SECOND_VOW_OPTIONS,
            'vow-3': THIRD_VOW_OPTIONS,
        };
        for (const row of vows) {
            expect(Object.keys(row.answerKeys)).toEqual([...options[row.id]!]);
            for (const [option, key] of Object.entries(row.answerKeys)) {
                // The label the prompt rendered (`<promptKey>-opt.<option>`).
                expect(key).toBe(`${row.promptKey}-opt.${option}`);
                expect(enText(key)).not.toBe('');
            }
        }
    });

    it("words the kept row as Pecharunt's keep-ask prompt's one option", () => {
        const kept = VOW_TABLE.find(row => row.kind === 'kept');
        expect(kept).toMatchObject({ beat: 'act4.unbinding', answerKey: 'story.act4.pecharunt.first.keep-ask-opt.go' });
        expect(enText('story.act4.pecharunt.first.keep-ask-opt.go')).toBe('Keep it.');
    });

    it('has an English heading for the section and for every row', () => {
        expect(enText(VOW_LOG_HEADING_KEY)).toBe('In your own words');
        expect(VOW_TABLE.map(row => enText(row.headingKey))).toEqual([
            'What you said at the lake',
            'What you said on the mountain of wells',
            'What you kept',
            'What you said when you left',
        ]);
    });
});
