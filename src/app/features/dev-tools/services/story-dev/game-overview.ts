/**
 * "What the game has to offer" (owner, 2026-10-26), counted from the
 * registries the game itself runs on, for the story browser's Overview tab.
 *
 * Every list here is a registry walked, never a copy: campaigns and beats,
 * the story line, the `story.*` pack, `STORY_QUESTS`, `DUNGEON_REGISTRY`,
 * the three maps' station tables, `TOWNSFOLK_ROWS`, the daily visitors, the
 * Play Yard personas, the RPS opponents, the dojo bouts, the map browser's
 * inventory and every gate in the unlock web. The two hand tables below
 * (`MINIGAME_STATIONS`, `GAME_MODES`) only NAME things; `game-overview.spec.ts`
 * holds each of their keys to the registry it names.
 *
 * Developer-only, so English inline. Pure over its input: the service hands
 * in the translator and the story line.
 */
import type { Gate, GateSnapshot } from '../../../../shared/lib/progression-gate/gate';
import { emptyGateSnapshot, evaluateGate } from '../../../../shared/lib/progression-gate/gate';
import type { StoryCampaign } from '../../../story/lib/campaign';
import { DUNGEON_REGISTRY } from '../../../../shared/config/dungeon-registry';
import { STORY_QUESTS, prerequisiteQuests } from '../../../story/config/story-quests';
import { REGIONS, THREADS, allPlacements } from '../../../../shared/config/regions/regions.config';
import { ZONE_ACCESS } from '../../../../shared/config/town/zone-access.config';
import { TOWNSFOLK_BY_SPECIES, TOWNSFOLK_ROWS } from '../../../../shared/config/town/townsfolk.config';
import { DAILY_VISITOR_PERSONAS, VISITOR_LINE_SUFFIXES } from '../../../../shared/config/town/daily-visitor';
import { RPS_OPPONENTS } from '../../../../shared/config/town/rps-opponents';
import { YARD_PERSONAS } from '../../../../shared/config/yard-personas';
import { DOJO_BOUTS } from '../../../../shared/config/dojo/dojo.config';
import { YARD_GAMES } from '../../../../shared/lib/minigames/yard-games';
import { PIT_NAME } from '../../../../shared/config/pit-config';
import { MAP_PREVIEW_ENTRIES, MAP_PREVIEW_GROUPS, MAP_PREVIEW_GROUP_LABEL_KEYS } from '../../../../shared/config/maps/map-preview-registry';
import type { MapPreviewSceneKey } from '../../../../shared/config/maps/map-preview-registry';
import { Scenes } from '../../../../shared/enums/scenes';
import { NORTH_STATIONS } from '../../../town/scenes/district/guild-grounds-stations';
import { SOUTH_STATIONS } from '../../../town/scenes/district/landing-stations';
import { SQUARE_STATIONS } from '../../../town/scenes/hub-world/square-stations';
import type { DistrictStationDef } from '../../../../core/scenes/district-kit/district-stations';
import { prettyId } from '../../lib/story-dev/story-dev-catalog';
import type { DialogGroup, StoryPointRow } from '../../lib/story-dev/story-dev-catalog';
import { gateBeats, unwrittenGateBeats, writtenBeatIds } from '../../../town/lib/story-stage/story-timeline';

/** What a row's button does. */
export type OverviewAction =
    | { kind: 'point'; index: number }
    | { kind: 'quest'; questId: string }
    | { kind: 'dungeon'; dungeonId: string }
    | { kind: 'station'; scene: MapPreviewSceneKey; key: string }
    | { kind: 'dialog'; lines: readonly string[] }
    | { kind: 'dialogs'; namespace: string }
    | { kind: 'map-browser' };

export interface OverviewRow {
    id: string;
    name: string;
    detail: string;
    action?: OverviewAction;
    /** The button's label; defaults by action kind. */
    actionLabel?: string;
}

export interface OverviewSection {
    id: string;
    title: string;
    /** The headline number. */
    count: number;
    summary: string;
    rows: readonly OverviewRow[];
}

/** Station keys that are a minigame or a mode, by map, with a name (dev copy). */
export const MINIGAME_STATIONS: readonly { scene: MapPreviewSceneKey; key: string; name: string; detail: (n: MinigameCounts) => string }[] = [
    { scene: Scenes.DistrictNorth, key: 'yard-chess', name: 'Chess (Play Yard table)', detail: () => 'Two-seat board game vs a yard persona or a friend.' },
    { scene: Scenes.DistrictNorth, key: 'yard-gummi', name: 'Gummi Drop (Play Yard table)', detail: () => 'Connect-four style drop game.' },
    { scene: Scenes.DistrictNorth, key: 'yard-memory', name: 'Concentration (Play Yard table)', detail: () => 'Memory pairs with portraits.' },
    { scene: Scenes.DistrictNorth, key: 'rps', name: 'Rock-paper-scissors', detail: n => `${n.rpsOpponents} opponent(s) with tells.` },
    { scene: Scenes.DistrictNorth, key: 'casino', name: 'Casino (blackjack, coin toss, daily dig)', detail: () => 'Ticket games and the daily dig.' },
    { scene: Scenes.DistrictNorth, key: 'dojo', name: "Marowak's Dojo", detail: n => `${n.dojoBouts} belt bout(s) plus sparring.` },
    { scene: Scenes.DistrictNorth, key: 'stadium', name: 'Stadium club (rhythm game)', detail: () => 'The Dream Bar dance floor and its rhythm charts.' },
    { scene: Scenes.DistrictNorth, key: 'restaurant', name: "Spinda's Café (cooking shifts)", detail: () => 'Kitchen shifts against the clock.' },
    { scene: Scenes.DistrictNorth, key: 'quiz', name: 'Personality quiz (retake)', detail: () => "Wobbuffet's tent." },
    { scene: Scenes.DistrictSouth, key: 'pond', name: 'Whiscash Pond (fishing)', detail: () => 'The 3D lakeside fishing overlay.' },
];

export interface MinigameCounts {
    rpsOpponents: number;
    dojoBouts: number;
}

/** Ways to play that are not a station: named by hand, each pointing at the code that runs it. */
export const GAME_MODES: readonly { id: string; name: string; detail: string }[] = [
    { id: 'expedition', name: 'Expeditions', detail: `The main dungeon run: ${DUNGEON_REGISTRY.length} dungeons from the square's gate.` },
    { id: 'pit', name: PIT_NAME, detail: 'The endless pit run (DungeonRunService.startPitRun).' },
    { id: 'raid', name: 'Weekly raid', detail: 'One shared raid boss a week (raid-config.ts).' },
    { id: 'dojo', name: 'Dojo bouts and sparring', detail: 'Arena rulesets, belts, P2P sparring.' },
    { id: 'tutorial', name: 'Tutorial rescue', detail: 'The lost-child run after the beach plea.' },
    { id: 'rescue', name: 'Rescues (SOS)', detail: 'Fainted teams post an SOS; others claim and rescue it.' },
    { id: 'party', name: 'Parties (P2P co-op)', detail: 'Up to four players share a dungeon run.' },
    { id: 'zosma', name: 'Zosma (public town)', detail: 'The shared world relay; production build only.' },
    { id: 'home', name: 'Homes and visits', detail: 'Plot, house tiers, furniture, garden, visits.' },
];

export interface OverviewInput {
    campaigns: readonly StoryCampaign[];
    points: readonly StoryPointRow[];
    dialogs: readonly DialogGroup[];
    /** `TranslationService.instant`, string results only. */
    t: (key: string) => string;
}

function talkLines(row: unknown): readonly string[] | null {
    const response = (row as { response?: { kind?: string; lines?: readonly string[] } }).response;
    return response?.kind === 'talk' && response.lines ? response.lines : null;
}

/** Every gate the unlock web and the zone table hold, with what each guards. */
export function allGates(): { owner: string; gate: Gate }[] {
    return [
        ...REGIONS.map(region => ({ owner: `region ${region.id}`, gate: region.travel })),
        ...THREADS.map(thread => ({ owner: `route ${thread.id}`, gate: thread.gate })),
        ...[...allPlacements()].map(([id, placement]) => ({ owner: `dungeon ${id}`, gate: placement.gate })),
        ...Object.entries(ZONE_ACCESS).map(([slug, gate]) => ({ owner: `zone ${slug}`, gate: gate as Gate })),
    ];
}

/**
 * The snapshot of a save that has done everything the game can do today:
 * every written beat, every dungeon cleared, top rank, every region arrived.
 * A gate that is still shut against it opens for nobody.
 */
export function everythingSnapshot(campaigns: readonly StoryCampaign[]): GateSnapshot {
    return {
        ...emptyGateSnapshot(),
        beats: writtenBeatIds(campaigns),
        clearedCounts: Object.fromEntries(DUNGEON_REGISTRY.map(d => [d.id, 1])),
        rankTier: 99,
        regions: new Set(REGIONS.map(region => region.id)),
    };
}

/** A prerequisite quest's title, or its id when no quest has it. */
function priorQuestTitle(questId: string, t: (key: string) => string): string {
    const prior = STORY_QUESTS.find(q => q.id === questId);
    return prior ? t(prior.titleKey) : questId;
}

export function buildGameOverview(input: OverviewInput): OverviewSection[] {
    const { campaigns, points, dialogs, t } = input;
    const written = writtenBeatIds(campaigns);
    const gates = allGates();

    // Acts: the campaigns, and every act a gate names that nobody writes.
    const unwrittenActs = unwrittenGateBeats(gates, campaigns);
    const actRows: OverviewRow[] = [
        ...campaigns.map(campaign => ({
            id: `act:${campaign.id}`,
            name: t(campaign.nameKey),
            detail: `${campaign.beats.length} chapters (${campaign.beats.filter(b => b.required !== false).length} required)` +
                (campaign.gate ? '; opens after the guild induction' : '; open from a new save'),
        })),
        ...[...unwrittenActs.entries()].map(([beat, owners]) => ({
            id: `unwritten:${beat}`,
            name: `${prettyId(beat.split('.')[0])} (not written)`,
            detail: `Only the gate beat '${beat}' exists; it guards ${owners.length}: ${owners.join(', ')}.`,
        })),
    ];

    const chapterRows: OverviewRow[] = points
        .filter(point => point.kind === 'beat')
        .map(point => ({
            id: point.id,
            name: `${point.chapter} ${point.title}`,
            detail: point.note,
            action: { kind: 'point', index: point.index },
        }));

    const cutsceneRows: OverviewRow[] = points
        .filter(point => point.cutscene)
        .map(point => ({
            id: point.id,
            name: `${point.chapter} ${point.title}`,
            detail: point.note,
            action: { kind: 'point', index: point.index },
            actionLabel: 'Play',
        }));

    const dialogCount = dialogs.reduce((sum, group) => sum + group.dialogs.length, 0);
    const lineCount = dialogs.reduce((sum, group) => sum + group.lineCount, 0);
    const dialogRows: OverviewRow[] = dialogs.map(group => ({
        id: `dialogs:${group.namespace.id}`,
        name: group.namespace.label,
        detail: `${group.dialogs.length} dialogs, ${group.lineCount} lines`,
        action: { kind: 'dialogs', namespace: group.namespace.id },
        actionLabel: 'Browse',
    }));

    const questRows: OverviewRow[] = STORY_QUESTS.map(quest => ({
        id: `quest:${quest.id}`,
        name: t(quest.titleKey),
        detail: `${quest.mission.type} in ${quest.mission.dungeonId}` +
            (prerequisiteQuests(quest.requires).length > 0
                ? `, after ${prerequisiteQuests(quest.requires).map(id => `"${priorQuestTitle(id, t)}"`).join(', ')}`
                : '') +
            (quest.requires.rankTier ? `, rank ${quest.requires.rankTier}+` : '') +
            (quest.requires.dungeonCleared ? `, after clearing ${quest.requires.dungeonCleared}` : '') +
            (quest.requires.beat ? `, after beat ${quest.requires.beat}` : '') +
            (quest.requires.notBeat ? `, never after beat ${quest.requires.notBeat}` : '') +
            (quest.requires.flag ? `, after flag ${quest.requires.flag}` : '') +
            (quest.setsBeat ? `; claiming records beat ${quest.setsBeat}` : ''),
        action: { kind: 'quest', questId: quest.id },
        actionLabel: 'Start now',
    }));

    const dungeonRows: OverviewRow[] = DUNGEON_REGISTRY.map(dungeon => ({
        id: `dungeon:${dungeon.id}`,
        name: `${dungeon.index}. ${dungeon.displayName}`,
        detail: `${dungeon.floors} floors, boss ${dungeon.boss.species}${dungeon.boss.count ? ` ×${dungeon.boss.count}` : ''}`,
        action: { kind: 'dungeon', dungeonId: dungeon.id },
        actionLabel: 'Play',
    }));

    // NPCs who say something.
    const stationName = (def: DistrictStationDef) => (def.labelKey ? t(def.labelKey) : def.label ?? def.key);
    const npcRows: OverviewRow[] = [
        ...Object.entries(TOWNSFOLK_ROWS).flatMap(([key, row]) => {
            const lines = talkLines(row);
            if (!lines) return [];
            const [map, name] = key.split(':');
            return [{
                id: `npc:${key}`,
                name: prettyId(name),
                detail: `${map === 'north' ? 'Guild Grounds' : 'The Landing'} townsfolk, ${lines.length} line(s)`,
                action: { kind: 'dialog' as const, lines },
                actionLabel: 'Hear',
            }];
        }),
        ...Object.entries(TOWNSFOLK_BY_SPECIES).flatMap(([species, row]) => {
            const lines = talkLines(row);
            return lines
                ? [{ id: `npc:species:${species}`, name: prettyId(species), detail: `Any ${species} in town, ${lines.length} line(s)`, action: { kind: 'dialog' as const, lines }, actionLabel: 'Hear' }]
                : [];
        }),
        ...DAILY_VISITOR_PERSONAS.map(persona => ({
            id: `npc:visitor:${persona.species}`,
            name: `${persona.species} (daily visitor)`,
            detail: 'Stands in the square on its day',
            action: { kind: 'dialog' as const, lines: VISITOR_LINE_SUFFIXES.map(suffix => `${persona.keyBase}.${suffix}`) },
            actionLabel: 'Hear',
        })),
        ...YARD_PERSONAS.map(persona => ({
            id: `npc:yard:${persona.id}`,
            name: `${persona.species} (Play Yard)`,
            detail: 'Sits at the yard tables',
        })),
        ...RPS_OPPONENTS.map(opponent => ({
            id: `npc:rps:${opponent.id}`,
            name: `${opponent.species} (rock-paper-scissors)`,
            detail: 'The Guild Grounds RPS station',
            action: { kind: 'station' as const, scene: Scenes.DistrictNorth as MapPreviewSceneKey, key: 'rps' },
            actionLabel: 'Go there',
        })),
        ...SQUARE_STATIONS.filter(def => def.npcId).map(def => ({
            id: `npc:square:${def.key}`,
            name: stationName(def),
            detail: 'Square station keeper',
            action: { kind: 'station' as const, scene: Scenes.HubWorld as MapPreviewSceneKey, key: def.key },
            actionLabel: 'Go there',
        })),
        ...NORTH_STATIONS.filter(def => def.npcId).map(def => ({
            id: `npc:north:${def.key}`,
            name: stationName(def),
            detail: 'Guild Grounds station keeper',
            action: { kind: 'station' as const, scene: Scenes.DistrictNorth as MapPreviewSceneKey, key: def.key },
            actionLabel: 'Go there',
        })),
        ...SOUTH_STATIONS.filter(def => def.npcId).map(def => ({
            id: `npc:south:${def.key}`,
            name: stationName(def),
            detail: 'Landing station keeper',
            action: { kind: 'station' as const, scene: Scenes.DistrictSouth as MapPreviewSceneKey, key: def.key },
            actionLabel: 'Go there',
        })),
    ];

    const counts: MinigameCounts = { rpsOpponents: RPS_OPPONENTS.length, dojoBouts: DOJO_BOUTS.length };
    const minigameRows: OverviewRow[] = MINIGAME_STATIONS.map(row => ({
        id: `minigame:${row.key}`,
        name: row.name,
        detail: row.detail(counts),
        action: { kind: 'station', scene: row.scene, key: row.key },
        actionLabel: 'Play',
    }));
    const modeRows: OverviewRow[] = GAME_MODES.map(mode => ({ id: `mode:${mode.id}`, name: mode.name, detail: mode.detail }));

    const mapRows: OverviewRow[] = MAP_PREVIEW_GROUPS.map(group => ({
        id: `maps:${group}`,
        name: t(MAP_PREVIEW_GROUP_LABEL_KEYS[group]),
        detail: `${MAP_PREVIEW_ENTRIES.filter(entry => entry.group === group).length} map(s)`,
        action: { kind: 'map-browser' },
        actionLabel: 'Map browser',
    }));

    const everything = everythingSnapshot(campaigns);
    const shutRows: OverviewRow[] = gates
        .filter(({ gate }) => !evaluateGate(gate, everything))
        .map(({ owner, gate }) => ({
            id: `shut:${owner}`,
            name: owner,
            detail: `Shut even after every written beat and every clear: needs ${gateBeats(gate).filter(b => !written.has(b)).join(', ') || 'a token or key no save can hold yet'}.`,
        }));

    return [
        { id: 'acts', title: 'Acts', count: campaigns.length, summary: `${campaigns.length} written, ${unwrittenActs.size} named by gates but not written`, rows: actRows },
        { id: 'chapters', title: 'Chapters (story beats)', count: chapterRows.length, summary: 'Each beat of each act, in play order', rows: chapterRows },
        { id: 'cutscenes', title: 'Cutscenes', count: cutsceneRows.length, summary: `${cutsceneRows.length} story scenes on the line (beats and story bosses)`, rows: cutsceneRows },
        { id: 'dialogs', title: 'Dialogs', count: dialogCount, summary: `${dialogCount} dialogs, ${lineCount} lines of story text`, rows: dialogRows },
        { id: 'quests', title: 'Story quests', count: questRows.length, summary: 'Board questlines with their chains', rows: questRows },
        { id: 'dungeons', title: 'Dungeons', count: dungeonRows.length, summary: `${dungeonRows.length} dungeons, each with a boss`, rows: dungeonRows },
        { id: 'npcs', title: 'NPCs with dialog', count: npcRows.length, summary: 'Townsfolk, visitors, yard and RPS regulars, station keepers', rows: npcRows },
        { id: 'minigames', title: 'Minigames', count: minigameRows.length, summary: `${Object.keys(YARD_GAMES).length} yard tables, RPS, casino, dojo, rhythm, café, fishing, quiz`, rows: minigameRows },
        { id: 'modes', title: 'Modes', count: modeRows.length, summary: 'Ways to play beyond the story', rows: modeRows },
        { id: 'maps', title: 'Maps', count: MAP_PREVIEW_ENTRIES.length, summary: 'Every non-dungeon map, in the map browser', rows: mapRows },
        { id: 'shut', title: 'Doors nothing opens yet', count: shutRows.length, summary: 'Gates no current save can pass', rows: shutRows },
    ];
}
