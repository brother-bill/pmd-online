import { AMBIENCE_TRACKS } from '../../../../core/services/ambience/ambience-registry';
import { zoneMusic } from '../../../../core/scenes/district-kit/zone-descriptor';
import { DUNGEON_REGISTRY } from '../../../../shared/config/dungeon-registry';
import {
    BOSS_BATTLE_BGM,
    BOSS_CUTSCENE_BGM,
    BOSS_FIGHT_BGM,
    BOSS_INTRO_BGM,
    BOSS_OUTRO_BGM,
    CLUB_BGM,
    COLOSSEUM_BGM,
    DUNGEON_BGM,
    DUNGEON_SECTION_BGM,
    INTRO_BGM,
    MENU_BGM,
    MONSTER_HOUSE_BGM,
    PLOT_BGM,
    QUIZ_BGM,
    RESTAURANT_DAY_TRACKS,
    RESTAURANT_LOBBY_BGM,
    RESTAURANT_RADIO_TRACKS,
    RESTAURANT_RECORD_TRACKS,
    RESTAURANT_RESULTS_STING,
    RESTAURANT_RETIRED_RADIO_TRACKS,
    STORY_BGM,
    STORY_FLOOR_BGM,
    THEME_BGM,
    TITLE_BGM,
    bgmForDungeon,
} from '../../../../shared/config/music-registry';
import { CAMPS } from '../../../../shared/config/terrain-registry';
import { ZONE_REGISTRY } from '../../../../shared/config/zones/zone-registry';
import { ACT1_KEEPER_SCENES } from '../../../dungeon/scenes/keeper-scenes.act1';
import { ACT2_KEEPER_SCENES } from '../../../dungeon/scenes/keeper-scenes.act2';
import { ACT3_KEEPER_SCENES } from '../../../dungeon/scenes/keeper-scenes.act3';
import { ACT4_KEEPER_SCENES } from '../../../dungeon/scenes/keeper-scenes.act4';
import { RESTAURANT_FAVORITE_TRACKS, RESTAURANT_LOST_STING } from '../../../restaurant/scenes/radio/radio-track';
import { STORY_SCORE, STORY_SCORE_OWNER_FLAGGED } from '../../../story/config/story-score.config';
import type { StoryScore } from '../../../story/config/story-score.config';
import { NORTH_DESCRIPTOR } from '../../../town/scenes/district/guild-grounds-stations';
import { GUILD_HALL_DESCRIPTOR } from '../../../town/scenes/district/guild-hall-stations';
import { SOUTH_DESCRIPTOR } from '../../../town/scenes/district/landing-stations';
import { HUB_DESCRIPTOR } from '../../../town/scenes/hub-world/square-stations';
import { REGION_MAPS } from '../../../town/scenes/region/region-maps';
import { STORY_BEAT_DEV_INFO } from '../story-dev/story-dev-catalog';

/**
 * Where every track plays, for the Dev tools Music page (owner R19: "give
 * me the list of songs or somewhere I can view them all").
 *
 * Built from the tables the game itself plays from, never a copy: the
 * district descriptors' `bgm`, the base camps and the zones' music rule,
 * every dungeon through `bgmForDungeon` (with its `DUNGEON_BGM` reason) and its deeper
 * sections' own tracks (`DUNGEON_SECTION_BGM`), the story score's rows
 * (`story-score.config.ts`, R20), the Keeper scenes' `{ music }` cues, the
 * ambient beds, the café's radio lists and the screen and fight constants of
 * `music-registry.ts`. `music-usage.spec.ts` walks every track the registry
 * names and fails on one this index never lists.
 */

/** What kind of moment a use is; the page groups and labels by it. */
export type MusicUsageKind = 'place' | 'screen' | 'dungeon' | 'fight' | 'story' | 'keeper' | 'ambience' | 'cafe';

export const MUSIC_USAGE_KIND_LABELS: Readonly<Record<MusicUsageKind, string>> = {
    place: 'Place',
    screen: 'Screen',
    dungeon: 'Dungeon',
    fight: 'Fight',
    story: 'Story',
    keeper: 'Keeper scene',
    ambience: 'Ambient bed',
    cafe: 'Café radio',
};

/** One place a track plays. */
export interface MusicUsage {
    readonly kind: MusicUsageKind;
    /** Where, in words: a map, a story point, a dungeon. */
    readonly where: string;
    /** How it plays there, or why it was chosen (a story row's reason). */
    readonly detail?: string;
    /** The story beat, for a story point's use. */
    readonly beat?: string;
}

/** One story point the owner flagged (R20) that plays a track. */
export interface MusicFlag {
    readonly beat: string;
    /** The point's chapter and title, or its beat id. */
    readonly where: string;
    /** The owner's words about it. */
    readonly note: string;
}

/** A story beat's name: its chapter and title from the story browser's catalog, else its id. */
export function beatLabel(beat: string): string {
    const info = STORY_BEAT_DEV_INFO[beat];
    return info ? `${info.chapter} · ${info.title}` : beat;
}

/** `PECHARUNT_FIRST` → `Pecharunt (first)`. */
function keeperLabel(name: string): string {
    const [who, ...rest] = name.split('_');
    const keeper = who.charAt(0) + who.slice(1).toLowerCase();
    return rest.length ? `${keeper} (${rest.join(' ').toLowerCase()})` : keeper;
}

/** Every `{ music: track }` direction anywhere in a Keeper scene, in order. */
function keeperCues(spec: unknown, out: string[] = []): string[] {
    if (Array.isArray(spec)) {
        for (const item of spec) keeperCues(item, out);
    } else if (spec !== null && typeof spec === 'object') {
        const music = (spec as { music?: unknown }).music;
        if (typeof music === 'string') out.push(music);
        for (const value of Object.values(spec)) if (value !== null && typeof value === 'object') keeperCues(value, out);
    }
    return out;
}

/** The tracks one story-score row plays, each with how. */
export function scoreRowTracks(score: StoryScore): { track: string; how: string }[] {
    const out: { track: string; how: string }[] = [];
    if (score.kind === 'track') out.push({ track: score.track, how: 'from the first line' });
    if (score.kind === 'scene') for (const track of score.plays) out.push({ track, how: 'the scene plays it' });
    if (score.ambience) {
        const bed = AMBIENCE_TRACKS.find(row => row.id === score.ambience);
        if (bed?.music) out.push({ track: bed.music, how: `the ambient bed (${bed.id})` });
    }
    if (score.cue) out.push({ track: score.cue, how: 'a cue mid-scene' });
    return out;
}

class UsageIndex {
    readonly byTrack = new Map<string, MusicUsage[]>();

    add(track: string, usage: MusicUsage): void {
        const list = this.byTrack.get(track) ?? [];
        if (!list.some(u => u.kind === usage.kind && u.where === usage.where && u.detail === usage.detail)) list.push(usage);
        this.byTrack.set(track, list);
    }
}

/** The fixed scenes of `music-registry.ts` that no other table names, in words. */
const SCREEN_AND_FIGHT: readonly { track: string; usage: MusicUsage }[] = [
    { track: TITLE_BGM, usage: { kind: 'screen', where: 'Title screen', detail: 'loops under the title film' } },
    { track: INTRO_BGM, usage: { kind: 'screen', where: 'Intro film', detail: 'never loaded: the film carries its own audio' } },
    { track: MENU_BGM, usage: { kind: 'screen', where: 'Main menu' } },
    { track: QUIZ_BGM, usage: { kind: 'screen', where: 'Personality quiz' } },
    { track: PLOT_BGM, usage: { kind: 'place', where: 'Your house (inside), a west road with no camp track, and all of a home whose player chose it' } },
    { track: RESTAURANT_LOBBY_BGM, usage: { kind: 'place', where: "Spinda's Café", detail: 'the lobby, and planning while the radio is untouched' } },
    { track: CLUB_BGM, usage: { kind: 'place', where: "The Stadium's club floor", detail: 'and the rhythm run cut from it' } },
    { track: BOSS_BATTLE_BGM, usage: { kind: 'fight', where: 'A boss floor with no scripted scene' } },
    { track: MONSTER_HOUSE_BGM, usage: { kind: 'fight', where: 'A Monster House ambush', detail: 'until the house is cleared' } },
    { track: COLOSSEUM_BGM, usage: { kind: 'fight', where: "Marowak's Colosseum" } },
    { track: BOSS_CUTSCENE_BGM.depths, usage: { kind: 'fight', where: "A guardian's boss room", detail: 'the empty room and the confrontation after, for a boss without its own arrival track' } },
    { track: BOSS_CUTSCENE_BGM.fight, usage: { kind: 'fight', where: "A guardian's fight", detail: 'from the snap into the battle, for a boss without its own fight track' } },
    { track: BOSS_CUTSCENE_BGM.heartwarming, usage: { kind: 'fight', where: "Bidoof's reconciliation", detail: "and the life savings: the plain template's (a raid, the pit); every other boss has its own after-battle track" } },
    { track: STORY_BGM.duskBeach, usage: { kind: 'story', where: beatLabel('act1.awakening'), detail: 'the beach cold open (BeachIntroScene)', beat: 'act1.awakening' } },
    { track: STORY_BGM.endOfDay, usage: { kind: 'story', where: 'The evening theme', detail: "a scene's cue when its beat has no score row (A1-6's vignettes)" } },
    { track: STORY_BGM.guild, usage: { kind: 'story', where: beatLabel('act1.guild-induction'), detail: 'the guild interior', beat: 'act1.guild-induction' } },
    { track: STORY_BGM.teamCharm, usage: { kind: 'story', where: "Team Alakazam's sting", detail: 'whenever they walk in' } },
    { track: STORY_BGM.fartherAway, usage: { kind: 'story', where: beatLabel('act1.lugia'), detail: "Lugia's Refrain, grief's leitmotif from here on", beat: 'act1.lugia' } },
    { track: STORY_BGM.defyLegends, usage: { kind: 'fight', where: beatLabel('act1.lugia'), detail: 'the legendary fight', beat: 'act1.lugia' } },
    { track: RESTAURANT_RESULTS_STING, usage: { kind: 'cafe', where: "Spinda's Café: a won day's results", detail: 'played once' } },
    { track: RESTAURANT_LOST_STING, usage: { kind: 'cafe', where: "Spinda's Café: a lost day's results", detail: 'played once' } },
];

/** `marowak-dojo` → `Marowak Dojo`: a `DUNGEON_BGM` row that is not a registry dungeon. */
function dungeonRowLabel(id: string): string {
    return id
        .split('-')
        .map(word => word.charAt(0).toUpperCase() + word.slice(1))
        .join(' ');
}

/** How many zone names a zone use spells out before "and N more". */
const ZONE_NAMES_SHOWN = 6;

function buildIndex(): UsageIndex {
    const index = new UsageIndex();

    // Places: the town's district descriptors, the region maps, the camps, the zones.
    index.add(HUB_DESCRIPTOR.bgm, { kind: 'place', where: 'Pokémon Square', detail: 'the town square' });
    if (HUB_DESCRIPTOR.nightBgm) {
        index.add(HUB_DESCRIPTOR.nightBgm, { kind: 'place', where: 'Pokémon Square at night', detail: "the lighting clock's night phase, in place of the square's own track" });
    }
    index.add(NORTH_DESCRIPTOR.bgm, { kind: 'place', where: 'Guild Grounds', detail: "the town's north district" });
    index.add(SOUTH_DESCRIPTOR.bgm, { kind: 'place', where: 'The Landing', detail: "the town's south district" });
    index.add(GUILD_HALL_DESCRIPTOR.bgm, { kind: 'place', where: 'Guild hall', detail: 'inside the guild' });
    for (const region of REGION_MAPS) {
        const where = `Region map: ${region.descriptor.key.replace(/Scene$/, '')}`;
        index.add(region.descriptor.bgm, { kind: 'place', where, detail: region.regionId });
        // Evensong's tower at dusk (doc 71 A4-7c), and its night.
        if (region.descriptor.duskBgm) {
            index.add(region.descriptor.duskBgm, { kind: 'place', where: `${where} at dusk`, detail: "the lighting clock's dusk phase, in place of the map's own track" });
        }
        if (region.descriptor.nightBgm) {
            index.add(region.descriptor.nightBgm, { kind: 'place', where: `${where} at night`, detail: "the lighting clock's night phase, in place of the map's own track" });
        }
    }
    for (const camp of CAMPS) {
        index.add(camp.descriptor.bgm, { kind: 'place', where: `Base camp: ${camp.id}`, detail: 'the west road on this ground' });
    }
    const campNights = new Map<string, string[]>();
    for (const camp of CAMPS) {
        if (camp.descriptor.nightBgm) campNights.set(camp.descriptor.nightBgm, [...(campNights.get(camp.descriptor.nightBgm) ?? []), camp.id]);
    }
    for (const [track, ids] of campNights) {
        const grounds = ids.length === CAMPS.length ? 'every ground' : ids.join(', ');
        index.add(track, { kind: 'place', where: 'Base camp at night', detail: `${grounds}, in place of the camp's day song` });
    }
    const zones = new Map<string, string[]>();
    for (const zone of ZONE_REGISTRY) {
        const track = zoneMusic(zone);
        zones.set(track, [...(zones.get(track) ?? []), zone.name ?? zone.slug]);
    }
    for (const [track, names] of zones) {
        const shown = names.slice(0, ZONE_NAMES_SHOWN).join(', ');
        const more = names.length > ZONE_NAMES_SHOWN ? `, and ${names.length - ZONE_NAMES_SHOWN} more` : '';
        index.add(track, { kind: 'place', where: `Friend Areas and home grounds (${names.length} zones)`, detail: `${shown}${more}` });
    }

    // Dungeons: each one's regular floors, through the game's own rule, with
    // the reason its `DUNGEON_BGM` row gives.
    const dungeonTracks = new Set<string>();
    for (const def of DUNGEON_REGISTRY) {
        const track = bgmForDungeon(def);
        dungeonTracks.add(track);
        const why = DUNGEON_BGM[def.id]?.why;
        const detail = why ? `its regular floors: ${why}` : `its regular floors (no row: the "${def.themeTags[0]}" fallback)`;
        index.add(track, { kind: 'dungeon', where: def.displayName, detail });
        // A deeper section with its own theme (#7034), from the floor it starts on.
        for (const section of def.tilesetSections ?? []) {
            const row = DUNGEON_SECTION_BGM[section.tileset];
            if (!row) continue;
            dungeonTracks.add(row.track);
            index.add(row.track, { kind: 'dungeon', where: def.displayName, detail: `B${section.fromFloor}F down (${section.tileset}): ${row.why}` });
        }
    }
    const registryIds = new Set(DUNGEON_REGISTRY.map(def => def.id));
    for (const [id, row] of Object.entries(DUNGEON_BGM)) {
        if (!registryIds.has(id)) index.add(row.track, { kind: 'dungeon', where: dungeonRowLabel(id), detail: row.why });
    }
    for (const [tag, track] of Object.entries(THEME_BGM)) {
        if (!dungeonTracks.has(track)) {
            index.add(track, { kind: 'dungeon', where: `Theme tag "${tag}"`, detail: 'the fallback for a dungeon with no row: none today' });
        }
    }

    // The story score (R20), row by row.
    for (const [beat, score] of Object.entries(STORY_SCORE)) {
        for (const { track, how } of scoreRowTracks(score)) {
            index.add(track, { kind: 'story', where: beatLabel(beat), detail: `${how}: ${score.why}`, beat });
        }
    }

    // Each boss's own arrival, fight and after-battle tracks, with the reason.
    const bossTables = [
        [BOSS_INTRO_BGM, 'arrival', 'from the walk-in to the fight'],
        [BOSS_FIGHT_BGM, 'fight', 'from the snap into the battle'],
        [BOSS_OUTRO_BGM, 'after the battle', 'its post-battle scene'],
    ] as const;
    for (const [table, what, how] of bossTables) {
        for (const row of Object.values(table)) {
            // An arrival row with `firstLine` comes in as the Keeper speaks (ticket #5223).
            const when = row.firstLine ? 'from the first line to the fight' : how;
            index.add(row.track, { kind: 'keeper', where: `Boss ${what}: ${row.boss}`, detail: `${when}: ${row.why}` });
        }
    }

    // Story scenes said on a dungeon floor with a track of their own (ticket #5223).
    for (const [beat, row] of Object.entries(STORY_FLOOR_BGM)) {
        index.add(row.track, { kind: 'story', where: beatLabel(beat), detail: `on the floor, from the first line: ${row.why}`, beat });
    }

    // Keeper scenes: their `{ music }` cues.
    const acts: readonly [number, Readonly<Record<string, unknown>>][] = [
        [1, ACT1_KEEPER_SCENES],
        [2, ACT2_KEEPER_SCENES],
        [3, ACT3_KEEPER_SCENES],
        [4, ACT4_KEEPER_SCENES],
    ];
    for (const [act, scenes] of acts) {
        for (const [name, spec] of Object.entries(scenes)) {
            for (const track of keeperCues(spec)) {
                index.add(track, { kind: 'keeper', where: `Act ${act}: ${keeperLabel(name)}`, detail: `crossfades in mid-scene (${name})` });
            }
            // A Keeper who lets the team by without a fight plays the pass's own track.
            if ((spec as { pass?: unknown }).pass === true) {
                index.add(BOSS_CUTSCENE_BGM.pass, { kind: 'keeper', where: `Act ${act}: ${keeperLabel(name)}`, detail: `no fight: from the outro on (${name})` });
            }
        }
    }

    // Ambient beds: the place's music while its bed is up.
    for (const bed of AMBIENCE_TRACKS) {
        if (bed.music) index.add(bed.music, { kind: 'ambience', where: `Ambient bed: ${bed.id}`, detail: `${bed.kind} ambience, in place of the place's own track` });
    }

    // The café's radio.
    RESTAURANT_DAY_TRACKS.forEach((track, i) => index.add(track, { kind: 'cafe', where: `Day ${i + 1}'s song`, detail: "a run's day plays its row" }));
    for (const track of RESTAURANT_RADIO_TRACKS) index.add(track, { kind: 'cafe', where: "The radio's shelf", detail: 'on every run playlist' });
    for (const track of RESTAURANT_FAVORITE_TRACKS) index.add(track, { kind: 'cafe', where: "The head chef's favorites", detail: 'an owner favorite, on every run playlist' });
    for (const track of RESTAURANT_RECORD_TRACKS) index.add(track, { kind: 'cafe', where: 'An earned record', detail: 'joins the playlist once earned' });
    for (const track of RESTAURANT_RETIRED_RADIO_TRACKS) index.add(track, { kind: 'cafe', where: 'The old radio shelf', detail: 'only on runs saved before 2026-11-26' });

    for (const { track, usage } of SCREEN_AND_FIGHT) index.add(track, usage);
    return index;
}

let built: UsageIndex | null = null;

/** Track id → every place it plays, in the order above. Built once, on first read. */
export function musicUsage(): ReadonlyMap<string, readonly MusicUsage[]> {
    built ??= buildIndex();
    return built.byTrack;
}

/** Track id → the owner's R20 flags on the story points that play it. */
export function musicFlags(): ReadonlyMap<string, readonly MusicFlag[]> {
    const flags = new Map<string, MusicFlag[]>();
    for (const [beat, note] of Object.entries(STORY_SCORE_OWNER_FLAGGED)) {
        const score = STORY_SCORE[beat];
        if (!score) continue;
        for (const { track } of scoreRowTracks(score)) {
            const list = flags.get(track) ?? [];
            if (!list.some(flag => flag.beat === beat)) list.push({ beat, where: beatLabel(beat), note });
            flags.set(track, list);
        }
    }
    return flags;
}
