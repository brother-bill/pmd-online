import EN from '../../../../../../public/i18n/en.json';
import { BUILT_IN_STORY_CAMPAIGNS } from '../../../story/lib/campaigns';
import { DUNGEON_REGISTRY } from '../../../../shared/config/dungeon-registry';
import { evaluateUnlocks } from '../../../story/lib/progression/unlock';
import { evaluateGate } from '../../../../shared/lib/progression-gate/gate';
import { NORTH_STATIONS } from '../../../town/scenes/district/guild-grounds-stations';
import { SOUTH_STATIONS } from '../../../town/scenes/district/landing-stations';
import { STORY_QUESTS } from '../../../story/config/story-quests';
import { MAP_PREVIEW_ENTRIES } from '../../../../shared/config/maps/map-preview-registry';
import { Scenes } from '../../../../shared/enums/scenes';
import { buildDialogCatalog, storyBeatEffects, storyPointRows, storyQuestBeats } from '../../lib/story-dev/story-dev-catalog';
import { buildStoryTimeline } from '../../../town/lib/story-stage/story-timeline';
import { GAME_MODES, MINIGAME_STATIONS, allGates, buildGameOverview, everythingSnapshot } from './game-overview';
import type { OverviewSection } from './game-overview';

function lookup(key: string): string {
    let node: unknown = EN;
    for (const part of key.split('.')) {
        node = (node as Record<string, unknown> | undefined)?.[part];
    }
    return typeof node === 'string' ? node : key;
}

function overview(): OverviewSection[] {
    const campaigns = BUILT_IN_STORY_CAMPAIGNS;
    const timeline = buildStoryTimeline({
        campaigns,
        dungeons: DUNGEON_REGISTRY,
        unlocked: snapshot => evaluateUnlocks(snapshot).dungeons,
        storyBossDungeons: new Set(['tiny-woods', 'frosty-forest', 'mt-blaze', 'western-cave', 'buried-relic', 'surrounded-sea']),
        effects: storyBeatEffects(),
        questBeats: storyQuestBeats(),
    });
    return buildGameOverview({
        campaigns,
        points: storyPointRows(timeline.steps, DUNGEON_REGISTRY, id => id),
        dialogs: buildDialogCatalog((EN as Record<string, unknown>)['story']),
        t: lookup,
    });
}

const section = (sections: OverviewSection[], id: string) => {
    const found = sections.find(s => s.id === id);
    if (!found) throw new Error(`no section ${id}`);
    return found;
};

describe('buildGameOverview', () => {
    const sections = overview();

    it('counts what the registries hold, not a hand list', () => {
        expect(section(sections, 'acts').count).toBe(BUILT_IN_STORY_CAMPAIGNS.length);
        // A rival pair (Act 3's dragons, each `excludes` the other) plays one of
        // the two on the line. A one-way `excludes` (the Kecleon dinner, dropped
        // once Act 3's opener played without it) still plays on the line.
        const beats = BUILT_IN_STORY_CAMPAIGNS.flatMap(c => c.beats);
        const rivalPairs = beats.filter(b =>
            b.excludes?.some(id => beats.find(other => other.id === id)?.excludes?.includes(b.id)),
        ).length / 2;
        // A beat another scene records beside its own is no chapter of its
        // own: the tutorial's tent records Persian's grant (`square.plot`).
        const recordedBeside = new Set(Object.values(storyBeatEffects()).flatMap(effect => effect.beats ?? [])).size;
        expect(recordedBeside).toBe(1);
        // A campaign beat a board quest's claim records (A3-4b, the shell's
        // `setsBeat`, #6490) plays no scene: the line claims it on the way.
        const claimedOnTheWay = STORY_QUESTS.filter(q => q.setsBeat && beats.some(b => b.id === q.setsBeat)).length;
        expect(claimedOnTheWay).toBe(1);
        expect(section(sections, 'chapters').count).toBe(
            BUILT_IN_STORY_CAMPAIGNS.reduce((n, c) => n + c.beats.length, 0) - rivalPairs - recordedBeside - claimedOnTheWay,
        );
        expect(section(sections, 'dungeons').count).toBe(DUNGEON_REGISTRY.length);
        expect(section(sections, 'quests').count).toBe(STORY_QUESTS.length);
        expect(section(sections, 'maps').count).toBe(MAP_PREVIEW_ENTRIES.length);
        expect(section(sections, 'dialogs').count).toBeGreaterThan(100);
    });

    it('names the acts the gates wait on but nobody wrote', () => {
        const ids = section(sections, 'acts').rows.map(row => row.id);
        expect(ids).not.toContain('unwritten:act2.clash');
        // Act 3's campaign declares the road north now (A3-7a, planned); the cipher's beat is still nobody's.
        expect(ids).not.toContain('unwritten:act3.the-road-north');
        expect(ids).toContain('unwritten:cipher.scholars-hired');
    });

    it('resolves campaign names through the pack', () => {
        for (const row of section(sections, 'acts').rows.filter(r => r.id.startsWith('act:'))) {
            expect(row.name).not.toMatch(/^story\./);
        }
    });

    it('offers a playable action for every cutscene, dungeon and minigame', () => {
        for (const id of ['cutscenes', 'dungeons', 'minigames']) {
            for (const row of section(sections, id).rows) expect(row.action, row.id).toBeDefined();
        }
    });

    it('lists only stations the maps really have', () => {
        const keys = (scene: string) =>
            new Set((scene === Scenes.DistrictNorth ? NORTH_STATIONS : SOUTH_STATIONS).map(def => def.key as string));
        for (const row of MINIGAME_STATIONS) expect(keys(row.scene).has(row.key), `${row.scene}:${row.key}`).toBe(true);
    });

    it('gives every NPC dialog line an English row', () => {
        for (const row of section(sections, 'npcs').rows) {
            if (row.action?.kind !== 'dialog') continue;
            for (const key of row.action.lines) expect(lookup(key), key).not.toBe(key);
        }
    });

    it('reports a door as shut only when the everything-save cannot open it', () => {
        const everything = everythingSnapshot(BUILT_IN_STORY_CAMPAIGNS);
        const shut = new Set(section(sections, 'shut').rows.map(row => row.name));
        for (const { owner, gate } of allGates()) expect(shut.has(owner)).toBe(!evaluateGate(gate, everything));
        // Act 2's zones open with the Clash; Act 3's with the road north, which
        // Act 3's campaign declares (planned until part 2 builds A3-7a).
        expect(shut.has('zone legendary-island')).toBe(false);
        expect(shut.has('zone final-island')).toBe(false);
    });

    it('keeps the modes table unique', () => {
        expect(new Set(GAME_MODES.map(mode => mode.id)).size).toBe(GAME_MODES.length);
    });
});
