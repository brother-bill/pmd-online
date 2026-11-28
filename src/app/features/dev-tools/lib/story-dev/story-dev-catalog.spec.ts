import EN from '../../../../../../public/i18n/en.json';
import { BUILT_IN_STORY_CAMPAIGNS } from '../../../story/lib/campaigns';
import { STORY_QUESTS } from '../../../story/config/story-quests';
import {
    DIALOG_NAMESPACES,
    STORY_BEAT_DEV_INFO,
    STORY_BEAT_TRIGGERS,
    buildDialogCatalog,
    countStoryLines,
    coverageExport,
    coverageMarkdown,
    parseCoverage,
    questChain,
} from './story-dev-catalog';
import { writtenBeatIds } from './story-timeline';
import { Scenes } from '../../../../shared/enums/scenes';
import { NORTH_STATIONS } from '../../../town/scenes/district/guild-grounds-stations';
import { SOUTH_STATIONS } from '../../../town/scenes/district/landing-stations';

describe('STORY_BEAT_DEV_INFO', () => {
    it('names every beat the campaigns write, and nothing else', () => {
        const written = writtenBeatIds(BUILT_IN_STORY_CAMPAIGNS);
        // Completion beats are stamped by the director, not played, so they need no row.
        const completion = new Set(BUILT_IN_STORY_CAMPAIGNS.map(c => c.completionBeat).filter(Boolean));
        for (const id of written) if (!completion.has(id)) expect(STORY_BEAT_DEV_INFO[id], id).toBeDefined();
        for (const id of Object.keys(STORY_BEAT_DEV_INFO)) expect(written.has(id), id).toBe(true);
    });
});

describe('STORY_BEAT_TRIGGERS', () => {
    const districtBeats = BUILT_IN_STORY_CAMPAIGNS.flatMap(c => c.beats).filter(b => b.home.kind === 'district');
    const stationsOf: Readonly<Record<string, readonly string[]>> = {
        [Scenes.DistrictNorth]: NORTH_STATIONS.map(s => s.key),
        [Scenes.DistrictSouth]: SOUTH_STATIONS.map(s => s.key),
    };

    it('names the trigger of every beat whose home is a map, and of nothing else', () => {
        for (const beat of districtBeats) expect(STORY_BEAT_TRIGGERS[beat.id], beat.id).toBeDefined();
        const district = new Set(districtBeats.map(b => b.id));
        for (const id of Object.keys(STORY_BEAT_TRIGGERS)) expect(district.has(id), id).toBe(true);
    });

    it("a station row names a station of the beat's own map", () => {
        for (const beat of districtBeats) {
            const station = STORY_BEAT_TRIGGERS[beat.id]?.station;
            if (!station || beat.home.kind !== 'district') continue;
            expect(stationsOf[beat.home.id] ?? [], beat.id).toContain(station);
        }
    });

    it('no row reads like a scene key', () => {
        for (const [id, row] of Object.entries(STORY_BEAT_TRIGGERS)) expect(row.does, id).not.toMatch(/Scene\b/);
    });
});

describe('buildDialogCatalog', () => {
    const tree = {
        act1: { guild: { oath: { 2: 'b', 1: 'a', 10: 'c' } }, plea: { 1: 'x', speaker: 'Wigglytuff' } },
        quest: { q1: { intro: { 1: 'hi' } } },
    };

    it('makes one dialog per node with string children, lines in number order', () => {
        const [act1, quest] = buildDialogCatalog(tree, [
            { id: 'act1', label: 'Act 1' },
            { id: 'quest', label: 'Quests' },
        ], 'root');
        expect(act1.dialogs.map(d => d.key)).toEqual(['root.act1.guild.oath', 'root.act1.plea']);
        expect(act1.dialogs[0].lines).toEqual(['root.act1.guild.oath.1', 'root.act1.guild.oath.2', 'root.act1.guild.oath.10']);
        expect(act1.dialogs[0].text).toEqual(['a', 'b', 'c']);
        expect(act1.dialogs[0].title).toBe('guild › oath');
        expect(act1.lineCount).toBe(5);
        expect(quest.dialogs[0].key).toBe('root.quest.q1.intro');
    });

    it('reads the real pack into non-empty namespaces', () => {
        const story = (EN as Record<string, unknown>)['story'];
        const groups = buildDialogCatalog(story);
        expect(groups.map(g => g.namespace.id)).toEqual(DIALOG_NAMESPACES.map(n => n.id));
        for (const group of groups) expect(group.dialogs.length, group.namespace.id).toBeGreaterThan(0);
        const listed = groups.reduce((n, g) => n + g.lineCount, 0);
        expect(listed).toBeLessThanOrEqual(countStoryLines(story));
    });
});

describe('questChain', () => {
    it('walks requires.quest back to the first quest, gathering clears, opens and rank', () => {
        const chain = questChain('lake-guardians-3', STORY_QUESTS);
        expect(chain.quests).toEqual(['lake-guardians-1', 'lake-guardians-2']);
        expect(chain.opens).toEqual(expect.arrayContaining(['foggy-forest', 'quicksand-cave', 'crystal-crossing']));
        expect(chain.missing).toEqual([]);
    });

    it('names a prerequisite that does not exist', () => {
        const chain = questChain('b', [
            { id: 'b', title: 'B', requires: { quest: 'ghost' }, mission: { dungeonId: 'd' }, setsFlags: [] },
        ]);
        expect(chain.missing).toEqual(['ghost']);
    });

    it('resolves every shipped quest chain', () => {
        for (const quest of STORY_QUESTS) expect(questChain(quest.id, STORY_QUESTS).missing, quest.id).toEqual([]);
    });
});

describe('coverage', () => {
    const items = [
        { id: 'beat:a', section: 'Act 1', title: 'Wake up' },
        { id: 'beat:b', section: 'Act 1', title: 'Guild' },
        { id: 'dialog:story.x', section: 'Townsfolk', title: 'x' },
    ];

    it('parses only well-formed marks', () => {
        expect(parseCoverage({ a: { reviewed: true, notes: 3 }, b: 'nope', c: { reviewed: false, notes: '' } })).toEqual({
            a: { reviewed: true, notes: '', at: '' },
        });
        expect(parseCoverage(null)).toEqual({});
    });

    it('exports every item with its mark, as JSON and as a markdown checklist', () => {
        const data = coverageExport(items, { 'beat:a': { reviewed: true, notes: 'late portrait\n\nfix pan', at: 't' } }, new Date('2026-10-26T00:00:00Z'));
        expect(data).toMatchObject({ reviewed: 1, total: 3, exportedAt: '2026-10-26T00:00:00.000Z' });
        const md = coverageMarkdown(data);
        expect(md).toContain('## Act 1 (1/2)');
        expect(md).toContain('- [x] Wake up `beat:a`');
        expect(md).toContain('    - fix pan');
        expect(md).toContain('- [ ] x `dialog:story.x`');
    });
});
