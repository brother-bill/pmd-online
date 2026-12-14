import { vowLogRows, type VowLogSave } from './vow-log';

function save(choices: Record<string, unknown> = {}, beats: string[] = []): VowLogSave {
    return { choices, beats: new Set(beats) };
}

describe('vowLogRows (doc 68 §3.4, doc 70 §14 item 13, doc 71 §15 item 12)', () => {
    it('lists nothing before the first vow', () => {
        expect(vowLogRows(save())).toEqual([]);
        // Other choices on the save are not vows.
        expect(vowLogRows(save({ 'awakening-anthony': 'no', 'yveltal-question': 'deny' }))).toEqual([]);
    });

    it('lists only the vows answered so far, each with the label of the answer given', () => {
        expect(vowLogRows(save({ 'vow-1': 'later' }))).toEqual([
            {
                id: 'vow-1',
                headingKey: 'story.square.log.story.vows.lake',
                answerKey: 'story.keeper.azelf.first.vow.ask-opt.later',
            },
        ]);
        expect(vowLogRows(save({ 'vow-2': 'look' })).map(row => [row.id, row.answerKey])).toEqual([
            ['vow-2', 'story.keeper.arceus.first.vow.ask-opt.look'],
        ]);
    });

    it('lists every vow and what was kept, in story order', () => {
        const rows = vowLogRows(save({ 'vow-3': 'count', 'vow-1': 'yes', 'vow-2': 'both' }, ['act4.unbinding']));
        expect(rows.map(row => [row.id, row.headingKey, row.answerKey])).toEqual([
            ['vow-1', 'story.square.log.story.vows.lake', 'story.keeper.azelf.first.vow.ask-opt.yes'],
            ['vow-2', 'story.square.log.story.vows.wells', 'story.keeper.arceus.first.vow.ask-opt.both'],
            ['kept', 'story.square.log.story.vows.kept', 'story.act4.pecharunt.first.keep-ask-opt.go'],
            ['vow-3', 'story.square.log.story.vows.left', 'story.act4.vow-3.ask-opt.count'],
        ]);
    });

    it('shows the kept row only once act4.unbinding is on the save', () => {
        const answered = { 'vow-1': 'yes', 'vow-2': 'answered' };
        expect(vowLogRows(save(answered, ['act4.pecharunt'])).map(row => row.id)).toEqual(['vow-1', 'vow-2']);
        expect(vowLogRows(save(answered, ['act4.pecharunt', 'act4.unbinding'])).map(row => row.id)).toEqual([
            'vow-1',
            'vow-2',
            'kept',
        ]);
        // Kept with no vow recorded (a save edited by hand, a vow lost) still says it.
        expect(vowLogRows(save({}, ['act4.unbinding'])).map(row => row.id)).toEqual(['kept']);
    });

    it('drops an answer the vow does not offer', () => {
        const rows = vowLogRows(
            save({
                'vow-1': 'maybe',
                'vow-2': 'toString',
                'vow-3': 42,
            }),
        );
        expect(rows).toEqual([]);
        // An option of ANOTHER vow is not this vow's answer.
        expect(vowLogRows(save({ 'vow-1': 'thanks', 'vow-3': 'thanks' })).map(row => row.id)).toEqual(['vow-3']);
    });
});
