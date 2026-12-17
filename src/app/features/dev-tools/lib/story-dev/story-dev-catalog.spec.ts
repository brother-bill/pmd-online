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
    storyPointRows,
    storySittings,
} from './story-dev-catalog';
import { bossFloorDungeon, writtenBeatIds } from '../../../town/lib/story-stage/story-timeline';
import type { StoryStep } from '../../../town/lib/story-stage/story-timeline';
import { PECHARUNT_ALSO_PLAYS } from '../../../dungeon/scenes/keeper-scenes.act4';
import { Scenes } from '../../../../shared/enums/scenes';
import { NORTH_STATIONS } from '../../../town/scenes/district/guild-grounds-stations';
import { SOUTH_STATIONS } from '../../../town/scenes/district/landing-stations';
import { POST_OFFICE_STATIONS } from '../../../town/scenes/district/post-office-stations';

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
        [Scenes.PostOffice]: POST_OFFICE_STATIONS.map(s => s.key),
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

    it("lists a lettered line right after its number (Alakazam's haiku, one box each, #5072 R33)", () => {
        const [act3] = buildDialogCatalog({ act3: { map: { 3: 'c', '2b': 'b2', 1: 'a', '3b': 'c2', 2: 'b', open: { 1: 'o' } } } }, [
            { id: 'act3', label: 'Act 3' },
        ], 'root');
        expect(act3.dialogs[0].lines.map(key => key.split('.').at(-1))).toEqual(['1', '2', '2b', '3', '3b']);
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

    it("walks every prerequisite of a quest that waits on several (A3-4b's shell)", () => {
        const chain = questChain('return-shell', STORY_QUESTS);
        expect(chain.quests).toEqual(['return-ribbon', 'return-kite-string', 'return-teacup']);
        expect(chain.flags).toEqual(['act3_returned_ribbon', 'act3_returned_kite_string', 'act3_returned_teacup']);
        expect(chain.beats).toEqual(['act3.nib']);
        expect(chain.opens).toEqual(expect.arrayContaining(['wish-cave', 'tiny-woods', 'sky-tower', 'foggy-forest']));
        expect(chain.missing).toEqual([]);
    });

    it('lists a prerequisite two quests share once, before both', () => {
        const chain = questChain('d', [
            { id: 'a', requires: {}, mission: { dungeonId: 'd' }, setsFlags: ['a_done'] },
            { id: 'b', requires: { quest: 'a' }, mission: { dungeonId: 'd' }, setsFlags: ['b_done'] },
            { id: 'c', requires: { quest: 'a' }, mission: { dungeonId: 'd' }, setsFlags: ['c_done'] },
            { id: 'd', requires: { quest: ['b', 'c'] }, mission: { dungeonId: 'd' }, setsFlags: [] },
        ]);
        expect(chain.quests).toEqual(['a', 'b', 'c']);
    });

    it('names a prerequisite that does not exist', () => {
        const chain = questChain('b', [
            { id: 'b', requires: { quest: 'ghost' }, mission: { dungeonId: 'd' }, setsFlags: [] },
        ]);
        expect(chain.missing).toEqual(['ghost']);
    });

    it('gathers the beats the chain needs: every requires.beat and the prerequisites\' setsBeat', () => {
        const chain = questChain('c', [
            { id: 'a', requires: {}, mission: { dungeonId: 'd' }, setsFlags: ['a_done'], setsBeat: 'quest.a' },
            { id: 'b', requires: { quest: 'a', beat: 'act1.tutorial' }, mission: { dungeonId: 'd' }, setsFlags: ['b_done'] },
            { id: 'c', requires: { quest: 'b', beat: 'square.post-intro' }, mission: { dungeonId: 'd' }, setsFlags: [], setsBeat: 'quest.c' },
        ]);
        expect(chain.quests).toEqual(['a', 'b']);
        expect(chain.flags).toEqual(['a_done', 'b_done']);
        // The quest's own setsBeat is left for its claim.
        expect([...chain.beats].sort()).toEqual(['act1.tutorial', 'quest.a', 'square.post-intro']);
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

describe('story sittings (R62)', () => {
    it("lists Pecharunt's alsoPlays and the camp welcome, every id a written beat; the Return is a point of its own", () => {
        const sittings = storySittings();
        expect(sittings['act4.pecharunt']).toEqual([...PECHARUNT_ALSO_PLAYS]);
        // Story consistency report 2026-11-29, §8.3: no longer folded into Three seats.
        expect(sittings['act4.three-seats']).toBeUndefined();
        expect(Object.values(sittings).flat()).not.toContain('act4.return');
        // The camp welcome plays straight on from whichever scene first sends the team home.
        expect(sittings['act1.tutorial']).toEqual(['home.arrival']);
        expect(sittings['square.plot']).toEqual(['home.arrival']);
        const written = writtenBeatIds(BUILT_IN_STORY_CAMPAIGNS);
        for (const [host, beats] of Object.entries(sittings)) {
            expect(written.has(host), host).toBe(true);
            for (const id of beats) expect(written.has(id), id).toBe(true);
        }
    });

    it("names the beats a point's scene also plays on its row, and says nothing on a point with none", () => {
        const pecharunt = BUILT_IN_STORY_CAMPAIGNS.flatMap(c => c.beats).find(b => b.id === 'act4.pecharunt')!;
        const adds = { beats: ['act4.pecharunt'], clears: [], flags: [], grants: [] };
        const steps: StoryStep[] = [
            { kind: 'beat', index: 0, campaignId: 'act4', beat: pecharunt, alsoPlays: ['act4.unbinding', 'act4.farewell'], adds },
            { kind: 'beat', index: 1, campaignId: 'act4', beat: pecharunt, adds },
        ];
        const [folded, plain] = storyPointRows(steps, [], id => id);
        expect(folded.sitting).toBe(
            'Same sitting: then A4-5c The unbinding, A4-5d The farewell. Each is recorded here, not a point of its own.',
        );
        expect(plain.sitting).toBeUndefined();
    });

    it('marks every point fought on a boss floor for "Play the outro", and no other (R78)', () => {
        const beats = BUILT_IN_STORY_CAMPAIGNS.flatMap(c => c.beats);
        const lugia = beats.find(b => b.id === 'act1.lugia')!;
        const graypatch = beats.find(b => b.id === 'act1.first-graypatch')!;
        const adds = { beats: [], clears: [], flags: [], grants: [] };
        const steps: StoryStep[] = [
            { kind: 'beat', index: 0, campaignId: 'act1', beat: lugia, dungeonId: 'surrounded-sea', adds },
            { kind: 'beat', index: 1, campaignId: 'act1', beat: graypatch, dungeonId: 'mt-thunder', adds },
            { kind: 'boss', index: 2, dungeonId: 'western-cave', adds },
            { kind: 'clear', index: 3, dungeonId: 'tiny-woods', adds },
        ];
        expect(storyPointRows(steps, [], id => id).map(row => row.bossOutro)).toEqual([true, undefined, true, true]);
        expect(steps.map(bossFloorDungeon)).toEqual(['surrounded-sea', null, 'western-cave', 'tiny-woods']);
    });
});
