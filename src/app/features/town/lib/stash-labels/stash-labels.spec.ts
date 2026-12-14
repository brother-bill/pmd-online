import { describe, expect, it, vi } from 'vitest';
import { ACT3_SQUARE_LINES } from '../../scenes/hub-world/act3-square-cutscenes';
import { STASH_LABEL_KEYS, stashLabelCues, stashLabelRows, type StashLabelsStage } from './stash-labels';

/** Nib's labels as panel rows (doc 70 §14 item 7), and the cues that single each out as it is read. */
describe('stash labels', () => {
    it('are the labels A3-3b reads, in its order', () => {
        expect(ACT3_SQUARE_LINES.stash.labels.map(line => line.key)).toEqual([...STASH_LABEL_KEYS]);
    });

    it("gives Latias and Whiscash their species' faces, the old dear none, and the cushion the Partner's own coat and name", () => {
        const rows = stashLabelRows({ species: 'Eevee', shiny: true, name: 'Pip' });
        expect(rows.map(row => row.key)).toEqual([...STASH_LABEL_KEYS]);
        expect(rows.map(row => row.portrait && { species: row.portrait.species, shiny: row.portrait.shiny })).toEqual([
            { species: 'Latias', shiny: false },
            { species: 'Whiscash', shiny: false },
            null,
            { species: 'Eevee', shiny: true },
        ]);
        expect(rows[3].params).toEqual({ partner: 'Pip' });
        expect(stashLabelRows({ species: 'Eevee', name: 'Pip' })[3].portrait?.shiny).toBe(false);
    });

    it("singles out each label's row as its line shows, by key, and cues nothing for another line", () => {
        const stage: StashLabelsStage = { show: vi.fn(), highlight: vi.fn(), hide: vi.fn() };
        const table = [{ key: 'story.act3.stash.open.2' }, { key: 'story.act3.stash.label.3' }, { key: 'story.act3.stash.label.1' }];
        const cues = stashLabelCues(stage, table);
        expect(Object.keys(cues)).toEqual(['1', '2']);
        cues[1]();
        cues[2]();
        expect(vi.mocked(stage.highlight).mock.calls).toEqual([[2], [0]]);
    });

    it('cues nothing with no stage (a stand-in context)', () => {
        expect(stashLabelCues(undefined, ACT3_SQUARE_LINES.stash.labels)).toEqual({});
    });
});
