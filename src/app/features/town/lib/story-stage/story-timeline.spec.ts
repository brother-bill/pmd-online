import { defineCampaign } from '../../../story/lib/campaign';
import type { StoryCampaign } from '../../../story/lib/campaign';
import { BUILT_IN_STORY_CAMPAIGNS } from '../../../story/lib/campaigns';
import { DUNGEON_REGISTRY } from '../../../../shared/config/dungeon-registry';
import { evaluateUnlocks } from '../../../story/lib/progression/unlock';
import { emptyGateSnapshot, evaluateGate } from '../../../../shared/lib/progression-gate/gate';
import type { GateSnapshot } from '../../../../shared/lib/progression-gate/gate';
import { isCampaignActive } from '../../../story/lib/campaign';
import { storyBeatEffects, storyQuestBeats, storySittings } from './story-stage-catalog';
import { KECLEON_MESSAGES_BEAT } from '../../../story/lib/campaigns/act2-epilogue.campaign';
import { KECLEON_MESSAGES_OPENS } from '../../../story/config/story-quests';
import { STORY_DESCENTS } from '../../../story/config/story-descents.config';
import {
    beatChain,
    buildStoryTimeline,
    clearPathTo,
    gateClears,
    stateAfterAll,
    stateBefore,
    stepId,
    unwrittenGateBeats,
} from './story-timeline';
import type { StoryTimeline, StoryTimelineInput, TimelineDungeon } from './story-timeline';

const D = (id: string, index: number): TimelineDungeon => ({ id, index, displayName: id });
const DUNGEONS = [D('woods', 1), D('cave', 2), D('peak', 3), D('sea', 4)];

/** A linear chain: each dungeon opens once the previous one is cleared. */
function linearUnlocks(snapshot: GateSnapshot): ReadonlySet<string> {
    const open = new Set<string>(['woods']);
    if (snapshot.clearedCounts['woods']) open.add('cave');
    if (snapshot.clearedCounts['cave']) open.add('peak');
    if (snapshot.clearedCounts['peak']) open.add('sea');
    return open;
}

const MAIN = defineCampaign({
    id: 'main',
    order: 0,
    nameKey: 'x',
    completionBeat: 'main.complete',
    beats: [
        { id: 'main.wake', home: { kind: 'district', id: 'Beach' }, pushAt: [], priority: 100 },
        { id: 'main.boss', home: { kind: 'boss', dungeonId: 'woods' }, pushAt: ['boss-floor'] },
        { id: 'main.after', requires: { kind: 'cleared', dungeonId: 'woods' }, home: { kind: 'hub' }, priority: 50 },
        { id: 'main.desk', requires: { kind: 'beat', beat: 'main.after' }, home: { kind: 'station', id: 'guild' }, priority: 40 },
        { id: 'main.room', home: { kind: 'floor', dungeonId: 'peak', floor: 3 }, pushAt: ['floor-enter'] },
        { id: 'main.final', home: { kind: 'boss', dungeonId: 'sea' }, pushAt: ['boss-floor'] },
    ],
});

const SIDE = defineCampaign({
    id: 'side',
    order: 10,
    nameKey: 'y',
    gate: { kind: 'beat', beat: 'main.desk' },
    completionBeat: 'side.complete',
    beats: [
        { id: 'side.a', home: { kind: 'hub' }, priority: 60 },
        { id: 'side.b', requires: { kind: 'all', of: [{ kind: 'beat', beat: 'side.a' }, { kind: 'cleared', dungeonId: 'cave' }] }, home: { kind: 'district', id: 'South' }, priority: 30 },
    ],
});

function fixture(extra: Partial<StoryTimelineInput> = {}): StoryTimeline {
    return buildStoryTimeline({
        campaigns: [MAIN, SIDE],
        dungeons: DUNGEONS,
        unlocked: linearUnlocks,
        storyBossDungeons: new Set(['cave']),
        effects: { 'main.after': { flags: ['saw-after'] }, 'side.a': { grants: ['plot'] } },
        clearFlags: id => [`met.${id}`],
        ...extra,
    });
}

describe('buildStoryTimeline (fixture campaigns)', () => {
    it('orders town beats by priority, then clears the next open dungeon, playing boss and floor beats inside it', () => {
        const timeline = fixture();
        expect(timeline.steps.map(stepId)).toEqual([
            'beat:main.wake',
            'beat:main.boss', // the woods' boss beat IS its clear
            'beat:main.after',
            'beat:main.desk',
            'beat:side.a', // side opens on main.desk
            'boss:cave', // a story boss with no beat
            'beat:side.b', // due once the cave is cleared
            'beat:main.room', // peak floor 3, on the way through the peak
            'clear:peak',
            'beat:main.final',
        ]);
        expect(timeline.unreached).toEqual([]);
    });

    it('records the clear, its flags and the beat effects on the step that makes them', () => {
        const timeline = fixture();
        const boss = timeline.steps.find(step => stepId(step) === 'beat:main.boss')!;
        expect(boss.adds).toEqual({ beats: ['main.boss'], clears: ['woods'], flags: ['met.woods'], grants: [] });
        const after = timeline.steps.find(step => stepId(step) === 'beat:main.after')!;
        expect(after.adds.flags).toEqual(['saw-after']);
        const sideA = timeline.steps.find(step => stepId(step) === 'beat:side.a')!;
        expect(sideA.adds.grants).toEqual(['plot']);
    });

    it("records a beat a scene writes beside its own on that scene's step, and never makes it a point", () => {
        // main.desk's scene also records side.b, which would otherwise wait for the cave.
        const timeline = fixture({ effects: { 'main.desk': { beats: ['side.b'] } } });
        const desk = timeline.steps.find(step => stepId(step) === 'beat:main.desk')!;
        expect(desk.adds.beats).toEqual(['main.desk', 'side.b']);
        expect(timeline.steps.map(stepId)).not.toContain('beat:side.b');
        // And a beat its sitting joins can be due because of it.
        const joined = fixture({
            effects: { 'main.wake': { beats: ['main.after'] } },
            sittings: { 'main.wake': ['main.desk'] },
        });
        const wake = joined.steps[0];
        expect(wake.kind === 'beat' && wake.alsoPlays).toEqual(['main.desk']);
        expect(wake.adds.beats).toEqual(['main.wake', 'main.after', 'main.desk']);
    });

    it('stamps a campaign completion beat on the step that finishes it', () => {
        const timeline = fixture();
        const sideB = timeline.steps.find(step => stepId(step) === 'beat:side.b')!;
        expect(sideB.adds.beats).toEqual(['side.b', 'side.complete']);
        const last = timeline.steps[timeline.steps.length - 1];
        expect(last.adds.beats).toEqual(['main.final', 'main.complete']);
        expect(last.adds.clears).toEqual(['sea']);
    });

    it("folds the beats a scene plays in the same sitting into its host's step, each only where it is due then", () => {
        const timeline = fixture({
            sittings: {
                // main.desk needs main.after: due the moment its host records it.
                'main.after': ['main.desk'],
                // main.after needs the woods cleared: not due after the wake, so it stays a step of its own.
                'main.wake': ['main.after'],
            },
        });
        expect(timeline.steps.map(stepId)).toEqual([
            'beat:main.wake',
            'beat:main.boss',
            'beat:main.after', // and main.desk, one sitting
            'beat:side.a',
            'boss:cave',
            'beat:side.b',
            'beat:main.room',
            'clear:peak',
            'beat:main.final',
        ]);
        const after = timeline.steps.find(step => stepId(step) === 'beat:main.after')!;
        expect(after.kind === 'beat' && after.alsoPlays).toEqual(['main.desk']);
        expect(after.adds.beats).toEqual(['main.after', 'main.desk']);
        const wake = timeline.steps[0];
        expect(wake.kind === 'beat' && wake.alsoPlays).toBeUndefined();
        // The joined beat's own effects land on the host's step.
        const withEffects = fixture({ sittings: { 'main.desk': ['side.a'] } });
        const desk = withEffects.steps.find(step => stepId(step) === 'beat:main.desk')!;
        expect(desk.adds).toMatchObject({ beats: ['main.desk', 'side.a'], grants: ['plot'] });
        expect(withEffects.steps.map(stepId)).not.toContain('beat:side.a');
    });

    it('stateBefore is the union of every earlier step, so each step is exactly the next one due', () => {
        const timeline = fixture();
        const index = timeline.steps.findIndex(step => stepId(step) === 'beat:side.b');
        const before = stateBefore(timeline, index);
        expect(before.beats).toEqual(['main.wake', 'main.boss', 'main.after', 'main.desk', 'side.a']);
        expect(before.clears).toEqual(['woods', 'cave']);
        expect(before.flags).toEqual(['met.woods', 'saw-after', 'met.cave']);
        expect(before.grants).toEqual(['plot']);
        expect(stateBefore(timeline, 0)).toEqual({ beats: [], clears: [], flags: [], grants: [] });
        // Clamped at both ends.
        expect(stateBefore(timeline, -3)).toEqual(stateBefore(timeline, 0));
        expect(stateBefore(timeline, 999)).toEqual(stateAfterAll(timeline));
    });

    it('reports a boss beat whose gate never passed before its dungeon fell, and does not clear past what is needed', () => {
        const late = defineCampaign({
            id: 'late',
            order: 20,
            nameKey: 'z',
            beats: [
                { id: 'late.boss', requires: { kind: 'beat', beat: 'nobody.writes.this' }, home: { kind: 'boss', dungeonId: 'woods' }, pushAt: ['boss-floor'] },
            ],
        });
        const timeline = buildStoryTimeline({ campaigns: [late], dungeons: DUNGEONS, unlocked: linearUnlocks });
        expect(timeline.steps.map(stepId)).toEqual(['clear:woods']);
        expect(timeline.unreached).toEqual([
            { campaignId: 'late', beatId: 'late.boss', reason: "its dungeon 'woods' was cleared before its gate passed" },
        ]);
    });

    it('clears only the dungeons the story names, never every open one in index order (R59)', () => {
        // A side dungeon open from the start that no beat, gate or story boss asks for.
        const unlocked = (snapshot: GateSnapshot) => new Set([...linearUnlocks(snapshot), 'marsh']);
        const timeline = fixture({ dungeons: [...DUNGEONS, D('marsh', 0)], unlocked });
        expect(timeline.steps.map(stepId)).toEqual(fixture().steps.map(stepId));
        expect(timeline.steps.map(stepId)).not.toContain('clear:marsh');
        // A story boss is met when its door is open (the cave), a plain dungeon only on the way to one.
        const viaDoor = (snapshot: GateSnapshot) => {
            const open = new Set(['woods', 'marsh']);
            if (snapshot.clearedCounts['woods']) open.add('cave');
            if (snapshot.clearedCounts['marsh']) open.add('peak');
            if (snapshot.clearedCounts['peak']) open.add('sea');
            return open;
        };
        const detour = fixture({ dungeons: [...DUNGEONS, D('marsh', 5)], unlocked: viaDoor });
        const ids = detour.steps.map(stepId);
        expect(ids).toContain('clear:marsh');
        expect(ids.indexOf('clear:marsh')).toBe(ids.indexOf('beat:main.room') - 1);
        expect(detour.unreached).toEqual([]);
    });

    it("never clears a dungeon a beat not due yet lives in while the story's next door is elsewhere", () => {
        // peak is open from the start and numbered first, but main.room (peak 3F) waits for main.desk.
        const gated = defineCampaign({
            ...MAIN,
            beats: MAIN.beats.map(beat => (beat.id === 'main.room' ? { ...beat, requires: { kind: 'beat', beat: 'main.desk' } } : beat)),
        });
        const early = (snapshot: GateSnapshot) => new Set([...linearUnlocks(snapshot), 'peak']);
        const dungeons = DUNGEONS.map(d => (d.id === 'peak' ? D('peak', 0) : d));
        const timeline = fixture({ campaigns: [gated, SIDE], dungeons, unlocked: early });
        expect(timeline.unreached).toEqual([]);
        const ids = timeline.steps.map(stepId);
        expect(ids.indexOf('beat:main.room')).toBeGreaterThan(ids.indexOf('beat:main.desk'));
    });

    it('records a board quest\'s beat on the step that opens its chain, so a beat gated on it comes due (questBeats)', () => {
        // A hub beat behind a quest's claim, the way the Kecleon dinner waits
        // on `quest.kecleon-messages`. The chain's second quest records the
        // beat; the first opens on `main.after`.
        const FED = defineCampaign({
            id: 'fed',
            order: 20,
            nameKey: 'z',
            gate: { kind: 'beat', beat: 'main.desk' },
            beats: [{ id: 'fed.dinner', requires: { kind: 'beat', beat: 'quest.fixture' }, home: { kind: 'hub' }, priority: 99, required: false }],
        });
        const questBeats = [{ beat: 'quest.fixture', requires: { kind: 'all' as const, of: [{ kind: 'beat' as const, beat: 'main.after' }] } }];
        const without = buildStoryTimeline({ campaigns: [MAIN, FED], dungeons: DUNGEONS, unlocked: linearUnlocks });
        expect(without.steps.map(stepId)).not.toContain('beat:fed.dinner');
        expect(without.unreached.map(u => u.beatId)).toEqual(['fed.dinner']);

        const timeline = buildStoryTimeline({ campaigns: [MAIN, FED], dungeons: DUNGEONS, unlocked: linearUnlocks, questBeats });
        const after = timeline.steps.find(step => stepId(step) === 'beat:main.after')!;
        expect(after.adds.beats).toEqual(['main.after', 'quest.fixture']);
        const ids = timeline.steps.map(stepId);
        // The desk opens the campaign; the dinner (priority 99) plays at once.
        expect(ids.indexOf('beat:fed.dinner')).toBe(ids.indexOf('beat:main.desk') + 1);
        expect(stateBefore(timeline, ids.indexOf('beat:fed.dinner')).beats).toContain('quest.fixture');
        expect(timeline.unreached).toEqual([]);
        // The chain knows the quest's beat and walks the gate its quest is offered on.
        expect(beatChain('fed.dinner', [MAIN, FED])).toMatchObject({ requiresUnknown: ['quest.fixture'] });
        const chain = beatChain('fed.dinner', [MAIN, FED], questBeats);
        expect(chain.requiresUnknown).toEqual([]);
        expect(new Set(chain.beats)).toEqual(new Set(['main.desk', 'main.after', 'quest.fixture']));
    });

    it('stops when the dungeon a beat needs never opens', () => {
        const timeline = buildStoryTimeline({ campaigns: [MAIN], dungeons: DUNGEONS, unlocked: () => new Set(['woods']) });
        expect(timeline.unreached.map(u => u.beatId)).toEqual(['main.room', 'main.final']);
        expect(timeline.unreached[0].reason).toBe("its dungeon 'peak' never opens");
    });
});

describe('beatChain', () => {
    it('walks gates transitively through beats and the campaign gate', () => {
        expect(beatChain('side.b', [MAIN, SIDE])).toEqual({
            beats: ['main.desk', 'main.after', 'side.a'],
            clears: ['woods', 'cave'],
            requiresUnknown: [],
        });
    });

    it('expands a completion beat into its campaign and names beats nobody declares', () => {
        const after = defineCampaign({
            id: 'after',
            order: 30,
            nameKey: 'q',
            gate: { kind: 'any', of: [{ kind: 'beat', beat: 'side.complete' }, { kind: 'beat', beat: 'act9.none' }] },
            beats: [{ id: 'after.a', requires: { kind: 'beat', beat: 'act9.ghost' }, home: { kind: 'hub' } }],
        });
        const chain = beatChain('after.a', [MAIN, SIDE, after]);
        expect(new Set(chain.beats)).toEqual(new Set(['side.a', 'side.b', 'main.desk', 'main.after']));
        // `any` takes its first branch, so act9.none is not followed.
        expect(chain.requiresUnknown).toEqual(['act9.ghost']);
        expect(beatChain('not.a.beat', [MAIN]).requiresUnknown).toEqual(['not.a.beat']);
    });
});

describe('clearPathTo and unwrittenGateBeats', () => {
    it('clears in chain order until the targets are cleared, null when one never opens', () => {
        const from = { beats: [], clears: ['woods'], flags: [], grants: [] };
        expect(clearPathTo(['peak'], { dungeons: DUNGEONS, unlocked: linearUnlocks }, from)).toEqual(['cave', 'peak']);
        expect(clearPathTo(['woods'], { dungeons: DUNGEONS, unlocked: linearUnlocks }, from)).toEqual([]);
        expect(clearPathTo(['nowhere'], { dungeons: DUNGEONS, unlocked: linearUnlocks }, from)).toBeNull();
    });

    it('lists gate beats no campaign writes, with what each guards', () => {
        const map = unwrittenGateBeats(
            [
                { owner: 'zone:a', gate: { kind: 'beat', beat: 'act2.start' } },
                { owner: 'zone:b', gate: { kind: 'any', of: [{ kind: 'beat', beat: 'act2.start' }, { kind: 'beat', beat: 'main.desk' }] } },
                { owner: 'zone:c', gate: { kind: 'beat', beat: 'main.complete' } },
            ],
            [MAIN, SIDE],
        );
        expect([...map.entries()]).toEqual([['act2.start', ['zone:a', 'zone:b']]]);
    });
});

describe('the shipped story line', () => {
    const campaigns = BUILT_IN_STORY_CAMPAIGNS as readonly StoryCampaign[];
    const timeline = buildStoryTimeline({
        campaigns,
        dungeons: DUNGEON_REGISTRY,
        unlocked: snapshot => evaluateUnlocks(snapshot).dungeons,
        storyBossDungeons: new Set(['frosty-forest', 'mt-blaze', 'buried-relic']),
        effects: storyBeatEffects(),
        sittings: storySittings(),
        questBeats: storyQuestBeats(),
    });

    it('reaches every shipped beat', () => {
        expect(timeline.unreached).toEqual([]);
        const played = new Set(timeline.steps.flatMap(step => step.adds.beats));
        for (const campaign of campaigns) {
            for (const beat of campaign.beats) {
                // The dragon pick (doc 70 §7.2): the rival of a played dragon is never due.
                if (beat.excludes?.some(id => played.has(id))) continue;
                expect(played.has(beat.id), beat.id).toBe(true);
            }
            expect(played.has(campaign.completionBeat!), campaign.completionBeat).toBe(true);
        }
    });

    it('opens on the beach, closes Act 1 on Lugia and Act 2 at the old well, then its epilogue', () => {
        expect(stepId(timeline.steps[0])).toBe('beat:act1.awakening');
        expect(stepId(timeline.steps[1])).toBe('beat:act1.tutorial');
        const ids = timeline.steps.map(stepId);
        const lugia = ids.indexOf('beat:act1.lugia');
        expect(lugia).toBeGreaterThan(0);
        // Nothing of Act 2 comes before Act 1 is over.
        expect(ids.slice(0, lugia).some(id => id.includes('act2.'))).toBe(false);
        // Act 2 ends at the old well; only its epilogue (A2-5e) and Act 3 come after.
        const well = ids.indexOf('beat:act2.old-well');
        expect(well).toBeGreaterThan(lugia);
        // Clears on the way (Act 3's dungeons) are steps too; every BEAT after the well is the epilogue's or Act 3's.
        const beatsAfter = ids.slice(well + 1).filter(id => id.startsWith('beat:'));
        expect(beatsAfter.filter(id => !id.includes('act2.epilogue.') && !id.includes('act3.') && !id.includes('act4.') && !id.startsWith('beat:epilogue.'))).toEqual([]);
        expect(ids.slice(well + 1).length).toBeGreaterThan(0);
        // Act 3 opens on the square's stutter, after the Kecleon dinner, and ends at the map, then its epilogue.
        const skips = ids.indexOf('beat:act3.square-skips');
        expect(skips).toBeGreaterThan(ids.indexOf('beat:act2.epilogue.kecleon-dinner'));
        const map = ids.indexOf('beat:act3.map');
        expect(map).toBeGreaterThan(skips);
        expect(ids.slice(map + 1).filter(id => id.startsWith('beat:') && !id.includes('act3.epilogue.') && !id.includes('act2.epilogue.') && !id.includes('act4.') && !id.startsWith('beat:epilogue.'))).toEqual([]);
        // Act 4 opens on Two seats, after Charizard's letter and the charter, and ends on the return, then its epilogue.
        const twoSeats = ids.indexOf('beat:act4.two-seats');
        expect(twoSeats).toBeGreaterThan(ids.indexOf('beat:act3.epilogue.charter'));
        // The Return is a point of its own (report §8.3), and the act's last.
        const ret = ids.indexOf('beat:act4.return');
        expect(ret).toBeGreaterThan(twoSeats);
        expect(ids.slice(ret + 1).filter(id => id.startsWith('beat:') && !id.startsWith('beat:epilogue.'))).toEqual([]);
    });

    it('holds each step to its dependency chain: every beat and clear the chain names is in the state before it', () => {
        timeline.steps.forEach((step, index) => {
            if (step.kind !== 'beat') return;
            const before = stateBefore(timeline, index);
            const chain = beatChain(step.beat.id, campaigns, storyQuestBeats());
            expect(chain.requiresUnknown, step.beat.id).toEqual([]);
            for (const beat of chain.beats) expect(before.beats, `${step.beat.id} needs ${beat}`).toContain(beat);
            for (const clear of chain.clears) expect(before.clears, `${step.beat.id} needs ${clear}`).toContain(clear);
        });
    });

    it('makes each beat due in the state before it (its gate and its campaign gate pass, it is unplayed)', () => {
        timeline.steps.forEach((step, index) => {
            if (step.kind !== 'beat') return;
            const before = stateBefore(timeline, index);
            const clearedCounts = Object.fromEntries(before.clears.map(id => [id, 1]));
            const snapshot = { ...emptyGateSnapshot(), beats: new Set(before.beats), clearedCounts };
            const campaign = campaigns.find(c => c.id === step.campaignId)!;
            expect(isCampaignActive(campaign, snapshot), step.beat.id).toBe(true);
            expect(step.beat.requires ? evaluateGate(step.beat.requires, snapshot) : true, step.beat.id).toBe(true);
            expect(before.beats).not.toContain(step.beat.id);
        });
    });

    it('clears dungeons only in an order the unlock web allows', () => {
        timeline.steps.forEach((step, index) => {
            const dungeon = step.kind === 'beat' ? step.dungeonId : step.dungeonId;
            if (!dungeon) return;
            const before = stateBefore(timeline, index);
            const snapshot = {
                ...emptyGateSnapshot(),
                beats: new Set(before.beats),
                clearedCounts: Object.fromEntries(before.clears.map(id => [id, 1])),
            };
            expect(evaluateUnlocks(snapshot).dungeons.has(dungeon), dungeon).toBe(true);
        });
    });

    it('gives each sitting one point: Pecharunt with the unbinding and the farewell (R62); Three seats and the Return a point each', () => {
        const ids = timeline.steps.map(stepId);
        for (const folded of ['act4.unbinding', 'act4.farewell']) expect(ids).not.toContain(`beat:${folded}`);
        const pecharunt = ids.indexOf('beat:act4.pecharunt');
        const host = timeline.steps[pecharunt];
        expect(host.kind === 'beat' && host.alsoPlays).toEqual(['act4.unbinding', 'act4.farewell']);
        expect(host.adds.beats).toEqual(['act4.pecharunt', 'act4.unbinding', 'act4.farewell']);
        expect(host.adds.clears).toEqual(['silent-chasm']);
        const seats = timeline.steps[pecharunt + 1];
        expect(stepId(seats)).toBe('beat:act4.three-seats');
        expect(seats.kind === 'beat' && seats.alsoPlays).toBeFalsy();
        expect(seats.adds.beats).toEqual(['act4.three-seats']);
        // Story consistency report 2026-11-29, §8.3: the Return is found, jumped to and replayed by itself.
        const ret = timeline.steps[pecharunt + 2];
        expect(stepId(ret)).toBe('beat:act4.return');
        expect(ret.adds.beats).toEqual(['act4.return', 'act4.complete']);
        expect(stepId(timeline.steps[pecharunt + 3])).toBe('beat:epilogue.names');
    });

    it('never puts a beat on the line as its own point when a sitting already played it (no Play replays the point before)', () => {
        const sittings = storySittings();
        timeline.steps.forEach((step, index) => {
            if (step.kind !== 'beat' || index === 0) return;
            const before = timeline.steps[index - 1];
            if (before.kind !== 'beat') return;
            expect(sittings[before.beat.id] ?? [], `${stepId(before)} then ${stepId(step)}`).not.toContain(step.beat.id);
        });
    });

    it('plays only what the story needs: every dungeon on the line is a beat home, a gate clear or a story boss (R59)', () => {
        const homes = new Set<string>();
        const gates = new Set<string>();
        for (const campaign of campaigns) {
            for (const id of gateClears(campaign.gate)) gates.add(id);
            for (const id of gateClears(campaign.completionRequires)) gates.add(id);
            for (const beat of campaign.beats) {
                if (beat.home.kind === 'boss' || beat.home.kind === 'floor') homes.add(beat.home.dungeonId);
                for (const id of gateClears(beat.requires)) gates.add(id);
            }
        }
        const bosses = new Set(['frosty-forest', 'mt-blaze', 'buried-relic']);
        const cleared = timeline.steps.flatMap(step => step.adds.clears);
        for (const id of cleared) expect(homes.has(id) || gates.has(id) || bosses.has(id), id).toBe(true);
        // The gap the owner found (#5072 R59): 44 clears of dungeons 47 to 90 between Harrowfield and Apple Woods.
        const index = (id: string) => DUNGEON_REGISTRY.find(d => d.id === id)!.index;
        expect(cleared.filter(id => index(id) >= 47 && index(id) <= 90)).toEqual([]);
        const harrowfield = timeline.steps.findIndex(step => stepId(step) === 'beat:act4.harrowfield');
        expect(stepId(timeline.steps[harrowfield + 1])).toBe('beat:act4.calyrex');
    });

    it('walks no long dungeon at full depth: past Act 3, every dungeon on the line is a story descent', () => {
        const descents = new Set(STORY_DESCENTS.map(d => d.dungeonId));
        const late = timeline.steps.flatMap(step => step.adds.clears).filter(id => DUNGEON_REGISTRY.find(d => d.id === id)!.index > 46);
        expect(late.length).toBeGreaterThan(0);
        for (const id of late) expect(descents.has(id), id).toBe(true);
    });

    it('writes the scene-owned flags and deeds on the beats that own them', () => {
        const adds = (id: string) => timeline.steps.find(step => stepId(step) === `beat:${id}`)!.adds;
        expect(adds('act1.tutorial')).toMatchObject({ flags: ['tutorial-child-found'], grants: ['tutorial-plot'] });
        expect(adds('act1.alakazam-sighting').flags).toEqual(['team-alakazam-intro']);
        expect(adds('act1.bidoof').clears).toEqual(['tiny-woods']);
    });

    it("plays the camp welcome once, straight after the tutorial family's thanks, as the game does (owner playtest 2026-11-29)", () => {
        // The tutorial's tent records Persian's grant beat
        // (`HomeDeedsService.grantTutorialPlot`), and the plot plays the
        // welcome straight on from the thanks (`PlotScene.playHomeStory`).
        // The line used to list Persian's grant (point 7) and the welcome
        // (point 10) as points of their own, so Play said the welcome again.
        const ids = timeline.steps.map(stepId);
        expect(ids).not.toContain('beat:home.arrival');
        expect(ids).not.toContain('beat:square.plot');
        const tutorial = timeline.steps[ids.indexOf('beat:act1.tutorial')];
        expect(tutorial.kind === 'beat' && tutorial.alsoPlays).toEqual(['home.arrival']);
        expect(tutorial.adds.beats).toEqual(['act1.tutorial', 'square.plot', 'home.arrival']);
        // Every point after the tutorial is set up with the welcome already heard.
        for (let index = tutorial.index + 1; index < timeline.steps.length; index++) {
            expect(stateBefore(timeline, index).beats, stepId(timeline.steps[index])).toEqual(
                expect.arrayContaining(['square.plot', 'home.arrival']),
            );
        }
    });

    it("carries the Kecleon messages on Jirachi's day 2, so the brothers' dinner plays before Act 3's opener", () => {
        const day2 = timeline.steps.find(step => stepId(step) === `beat:${KECLEON_MESSAGES_OPENS}`)!;
        expect(day2.adds.beats).toContain(KECLEON_MESSAGES_BEAT);
        const ids = timeline.steps.map(stepId);
        const dinner = ids.indexOf('beat:act2.epilogue.kecleon-dinner');
        expect(dinner).toBeGreaterThan(ids.indexOf('beat:act2.old-well'));
        expect(ids.indexOf('beat:act3.square-skips')).toBeGreaterThan(dinner);
    });

    it('records every beat on exactly one point', () => {
        const seen = new Map<string, string>();
        for (const step of timeline.steps) {
            for (const id of step.adds.beats) {
                expect(seen.get(id), `${id} on ${stepId(step)}`).toBeUndefined();
                seen.set(id, stepId(step));
            }
        }
    });
});
