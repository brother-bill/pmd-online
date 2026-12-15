import { getRegion, placementFor } from '../../../../../../shared/config/regions/regions.config';
import type { StoryQuestDef } from '../../../../../story/config/story-quests';
import { act1GateLine } from '../../../../../story/config/act1-leads.config';
import type { GateRow, GateTranslate } from '../../dungeon-select-dialog/gate-rows';
import type { EntryInfo } from '../../dungeon-select-dialog/gate-info';
import { REGION_ICON_IDS, type RegionIconId } from '../../../../../../shared/components/region-icon/region-icon.types';
import { dungeonLevel, type DungeonDef } from '../../../../../../shared/config/dungeon-registry';
import { floorGenerationProfile } from '../../../../lib/dungeon-generator/floor-generation-profile';

/**
 * The Set Out Exploring gate's detail pane, resolved (doc 69 §4 [P], ticket
 * G2): every string translated, every chip decided. Pure, so the pane's
 * rules are specified here and the component only lays them out.
 *
 * Built from the same `EntryInfo` the old gate's info pane shows
 * (`gate-info.ts`), so the two gates state the same facts and rules.
 */

/** A chip on the banner. The word carries the meaning; colour only adds. */
export interface GateKicker {
    readonly key:
        | 'story'
        | 'cleared'
        | 'new'
        | 'trials'
        | 'raid'
        | 'raid-claimed'
        | 'region'
        | 'route'
        | 'locked'
        | 'event'
        | 'ongoing'
        | 'seeded';
    readonly text: string;
}

/**
 * Each kicker's decorative icon (#6365 item 2: "icon + word"). The word is
 * the meaning; the icon is `aria-hidden`. Keyed on the kicker, not carried
 * on it, so a kicker the dialog adds (an event's word) gets one too.
 */
const KICKER_GLYPH: Readonly<Record<GateKicker['key'], string>> = {
    story: '▤',
    cleared: '✓',
    new: '☆',
    trials: '⚔',
    raid: '♛',
    'raid-claimed': '✓',
    region: '◎',
    route: '⇢',
    locked: '⊘',
    event: '✦',
    ongoing: '◷',
    seeded: '☀',
};

export function kickerGlyph(key: GateKicker['key']): string {
    return KICKER_GLYPH[key];
}

/** One fact: a decorative glyph, the value, and what it is. */
export interface GateTile {
    readonly key: string;
    readonly glyph: string;
    readonly value: string;
    readonly label: string;
}

/** One flag chip, icon + text (doc 69 §4 [P] 4). */
export interface GateFlag {
    readonly key: 'recruit' | 'recruit-boss' | 'recruit-none' | 'monster-house' | 'story' | 'side-trip';
    readonly glyph: string;
    readonly text: string;
}

/**
 * Why the team would go to this place, or what changed in town once it went
 * (owner playtest 2026-11-29, `act1-leads.config.ts`). Act 1's places only.
 */
export interface GateLead {
    readonly kind: 'why' | 'after';
    /** "Why go" / "Since you went". */
    readonly heading: string;
    /** May hold line breaks (Team Alakazam's notes are haiku). */
    readonly text: string;
}

export interface GateDetail {
    readonly kind: 'dungeon' | 'pit' | 'raid' | 'seeded' | 'group' | 'locked';
    /** The banner's own icon where it is not a region's: a seeded run's (`daily` / `weekly`). */
    readonly iconId?: RegionIconId;
    readonly title: string;
    readonly subtitle: string;
    /** The region this place sits in, or null for the Pit and the Raid. */
    readonly regionId: string | null;
    /**
     * The dungeon's id, for a dungeon the player can enter: with `kind` and
     * `title` it is the place the pane's open sections belong to (they
     * reset when the place changes, not when the detail is recomputed).
     */
    readonly placeId?: string;
    readonly kickers: readonly GateKicker[];
    /**
     * The one at-a-glance line (#6365 item 2, doc 69 §4 [P] 3): the
     * recommended level, the floors, the level cap and recruiting, folded
     * into words ("Recommended: Lv 5+ · Floors: 3 + boss floor · No level
     * cap · Recruiting possible"). '' when the place has none.
     */
    readonly glance: string;
    /**
     * The facts the Local wildlife section opens with: who lives here and
     * who rules it (enemy levels, the boss, its forme, type and weakness).
     */
    readonly wildFacts: readonly GateTile[];
    /**
     * What the Rules section adds to the rules: Monster House, "the story
     * moves on", a side trip. Recruiting is on the at-a-glance line.
     */
    readonly flags: readonly GateFlag[];
    /** Sentences under the banner when there are no facts (a group, a shut door). */
    readonly lines: readonly string[];
    readonly rules: readonly string[];
    readonly storyQuests: readonly StoryQuestDef[];
    readonly partyCapNote: string | null;
    /** An Act 1 place's reason to go, or its consequence once cleared; absent elsewhere. */
    readonly lead?: GateLead;
    /**
     * The row folds: the pane ends on "Press [Enter] to show or hide …",
     * which the component draws with the device's own glyph (it needs the
     * live input device, so it is not one of `lines`).
     */
    readonly foldHint?: boolean;
}

export interface GateDetailInput {
    readonly t: GateTranslate;
    readonly row: GateRow;
    /** The entry's info, for an enterable row (null for a group or a shut door). */
    readonly info: EntryInfo | null;
    /** A campaign beat is homed in this dungeon and not yet played. */
    readonly storyHere: boolean;
    /**
     * The Story tab's act when this place is one the act does NOT need
     * (`isRouteRequired` false), else null: a quest taken there is a side
     * story, and the pane says the act goes on without it.
     */
    readonly sideTripOfAct?: number | null;
    /** The raid's week is already claimed (the raid row's own band says so too). */
    readonly raidClaimed: boolean;
    /**
     * A shut place's name when the game has already named it (an event is on
     * it); null or unset keeps the heading "???", as its row does.
     */
    readonly shutName?: string | null;
}

/** Decorative tile glyphs, by `dungeon_select.info.label.*` key. */
const TILE_GLYPH: Readonly<Record<string, string>> = {
    recommended: '☆',
    enemies: '⚔',
    floors: '⇣',
    boss: '♛',
    boss_type: '◆',
    weak_to: '✚',
    entry_level: '⇧',
    cap: '⛨',
};

const FLAG_GLYPH: Readonly<Record<GateFlag['key'], string>> = {
    recruit: '♡',
    'recruit-boss': '♡',
    'recruit-none': '⊘',
    'monster-house': '⌂',
    story: '▤',
    'side-trip': '⇢',
};

function flag(t: GateTranslate, key: GateFlag['key'], act = 0): GateFlag {
    const text: Record<GateFlag['key'], string> = {
        recruit: t('set_out.detail.flag.recruit'),
        'recruit-boss': t('set_out.detail.flag.recruit_boss'),
        'recruit-none': t('set_out.detail.flag.recruit_none'),
        'monster-house': t('set_out.detail.flag.monster_house'),
        story: t('set_out.detail.flag.story'),
        'side-trip': t('set_out.detail.flag.side_trip', { n: act }),
    };
    return { key, glyph: FLAG_GLYPH[key], text: text[key] };
}

/**
 * Whether a dungeon's floors can hold a Monster House: the chance its own
 * floor profile hands the generator (`BALANCE.floorHazardsByDL`, then the
 * dungeon's `floorPropertyOverrides` row). The chip used to show on every
 * dungeon, Tiny Woods included, where the chance is 0 (Discord 2026-12-11).
 */
export function buildsMonsterHouses(def: DungeonDef): boolean {
    return floorGenerationProfile(dungeonLevel(def.index), def.id, def).floor.monster_house_chance > 0;
}

/**
 * The level cap on the at-a-glance line (doc 69 §4 [P] 2): the cap when one
 * applies, "possible" when only a teammate's first clear could bring it
 * (online), otherwise "No level cap". Always stated on a dungeon, so its
 * absence never has to be read as an answer.
 */
function capTile(t: GateTranslate, info: EntryInfo): GateTile {
    if (info.levelCap !== null) {
        return { key: 'cap', glyph: TILE_GLYPH['cap'], value: t('set_out.detail.tile.cap_value', { level: info.levelCap }), label: t('set_out.detail.tile.cap') };
    }
    if (info.possibleCap !== null) {
        return { key: 'cap', glyph: TILE_GLYPH['cap'], value: t('set_out.detail.tile.cap_value', { level: info.possibleCap }), label: t('set_out.detail.tile.cap_maybe') };
    }
    return { key: 'cap_none', glyph: TILE_GLYPH['cap'], value: t('set_out.detail.tile.cap_none'), label: t('set_out.detail.tile.cap_none_label') };
}

function factTiles(info: EntryInfo): GateTile[] {
    return info.facts.map(fact => ({
        key: fact.key,
        glyph: TILE_GLYPH[fact.key] ?? '•',
        value: fact.value,
        label: fact.label,
    }));
}

/** The facts the at-a-glance line states; every other fact opens Local wildlife. */
const GLANCE_FACTS: ReadonlySet<string> = new Set(['recommended', 'floors', 'entry_level']);

/**
 * A fact whose value already says what it is, stated without its label:
 * "Everyone enters at Lv 5", "No level cap".
 */
const SELF_SPOKEN: ReadonlySet<string> = new Set(['entry_level', 'cap_none']);

/**
 * The at-a-glance line: the line's facts as "Label: value", the level cap
 * (in words, "No level cap" when none applies) and the recruiting flag,
 * joined in the pack's own separator.
 */
function glanceLine(t: GateTranslate, tiles: readonly GateTile[], cap: GateTile | null, recruit: GateFlag): string {
    const part = (tile: GateTile) =>
        SELF_SPOKEN.has(tile.key) ? tile.value : t('set_out.detail.glance.part', { label: tile.label, value: tile.value });
    const parts = tiles.filter(tile => GLANCE_FACTS.has(tile.key)).map(part);
    if (cap) parts.push(part(cap));
    parts.push(recruit.text);
    return parts.reduce((a, b) => t('set_out.detail.glance.join', { a, b }));
}

/** The facts not on the at-a-glance line, for Local wildlife. */
function wildFacts(tiles: readonly GateTile[]): GateTile[] {
    return tiles.filter(tile => !GLANCE_FACTS.has(tile.key));
}

function regionName(t: GateTranslate, dungeonId: string): { id: string; name: string } | null {
    const regionId = placementFor(dungeonId)?.regionId;
    const region = regionId ? getRegion(regionId) : undefined;
    return region ? { id: region.id, name: t(`${region.keyBase}.name`) } : null;
}

const EMPTY = { glance: '', wildFacts: [], flags: [], lines: [], rules: [], storyQuests: [], partyCapNote: null } as const;

export function gateDetail(input: GateDetailInput): GateDetail {
    const { t, row, info } = input;
    if (row.kind === 'region' || row.kind === 'route') {
        return {
            ...EMPTY,
            kind: 'group',
            title: row.label,
            subtitle: row.band,
            regionId: row.kind === 'region' ? row.groupId : null,
            kickers: [{ key: row.kind, text: t(row.kind === 'region' ? 'set_out.detail.kicker.region' : 'set_out.detail.kicker.route') }],
            lines: [row.blurb, row.level],
            foldHint: true,
        };
    }
    if (row.kind === 'dungeon') {
        if (!row.unlocked || !info) {
            return {
                ...EMPTY,
                kind: 'locked',
                title: input.shutName ?? '???',
                subtitle: '',
                regionId: regionName(t, row.def.id)?.id ?? null,
                kickers: [{ key: 'locked', text: t('set_out.detail.kicker.locked') }],
                lines: [t('set_out.detail.locked_line', { reason: row.lockLabel })],
            };
        }
        const region = regionName(t, row.def.id);
        const kickers: GateKicker[] = [];
        if (input.storyHere) kickers.push({ key: 'story', text: t('set_out.detail.kicker.story') });
        kickers.push(
            row.cleared
                ? { key: 'cleared', text: t('set_out.detail.kicker.cleared') }
                : { key: 'new', text: t('set_out.detail.kicker.new') },
        );
        const flags = buildsMonsterHouses(row.def) ? [flag(t, 'monster-house')] : [];
        if (input.storyHere) flags.push(flag(t, 'story'));
        if (input.sideTripOfAct) flags.push(flag(t, 'side-trip', input.sideTripOfAct));
        const leadLine = act1GateLine(row.def.id, row.cleared);
        const tiles = factTiles(info);
        return {
            ...(leadLine ? { lead: { kind: leadLine.kind, heading: leadLine.kind === 'why' ? t('set_out.detail.lead.why') : t('set_out.detail.lead.after'), text: t(leadLine.key) } } : {}),
            kind: 'dungeon',
            title: info.title,
            subtitle: region ? t('set_out.detail.subtitle', { region: region.name, band: info.band }) : info.band,
            regionId: region?.id ?? null,
            placeId: row.def.id,
            kickers,
            glance: glanceLine(t, tiles, capTile(t, info), flag(t, 'recruit')),
            wildFacts: wildFacts(tiles),
            flags,
            lines: [],
            rules: info.rules,
            storyQuests: info.storyQuests,
            partyCapNote: info.partyCapNote,
        };
    }
    if (!info) {
        // A special row always has its info; this is the type's exhaustiveness.
        return { ...EMPTY, kind: 'locked', title: row.label, subtitle: '', regionId: null, kickers: [] };
    }
    const common = {
        lines: [] as string[],
        rules: info.rules,
        storyQuests: info.storyQuests,
        partyCapNote: info.partyCapNote,
    };
    if (row.kind === 'daily' || row.kind === 'weekly') {
        // A seeded run (doc 87 §4.4, SR-3): floors and the level everyone
        // enters at on the at-a-glance line; where the attempt stands and
        // the time left are its event panel's. No wildlife facts: its
        // floors wear twenty dungeons' skins, so no one table is its own.
        return {
            ...common,
            kind: 'seeded',
            iconId: row.kind,
            title: info.title,
            subtitle: row.blurb,
            regionId: null,
            kickers: [{ key: 'seeded', text: t('set_out.detail.kicker.seeded') }],
            glance: glanceLine(t, factTiles(info), null, flag(t, 'recruit-none')),
            wildFacts: [],
            flags: [],
        };
    }
    if (row.kind === 'pit') {
        return {
            ...common,
            kind: 'pit',
            title: info.title,
            subtitle: info.band,
            regionId: null,
            kickers: [{ key: 'trials', text: t('set_out.detail.kicker.trials') }],
            glance: glanceLine(t, factTiles(info), null, flag(t, 'recruit-none')),
            wildFacts: wildFacts(factTiles(info)),
            flags: [],
        };
    }
    return {
        ...common,
        kind: 'raid',
        title: info.title,
        subtitle: info.band,
        regionId: null,
        kickers: [
            { key: 'raid', text: t('set_out.detail.kicker.raid') },
            ...(input.raidClaimed ? [{ key: 'raid-claimed' as const, text: t('set_out.detail.kicker.raid_claimed') }] : []),
        ],
        glance: glanceLine(t, factTiles(info), null, flag(t, 'recruit-boss')),
        wildFacts: wildFacts(factTiles(info)),
        flags: [],
    };
}

/** The campaign slice `dungeonBeatHomes` reads. */
export interface GateCampaignBeats {
    readonly beats: readonly { readonly id: string; readonly home: { readonly kind: string; readonly dungeonId?: string } }[];
}

/**
 * Dungeon id → the campaign beats homed there (a boss floor or a numbered
 * floor, doc 35 §2). The pane's "The story moves on when you clear it" flag
 * and its Story kicker show while any of these is unplayed.
 */
export function dungeonBeatHomes(campaigns: readonly GateCampaignBeats[]): ReadonlyMap<string, readonly string[]> {
    const out = new Map<string, string[]>();
    for (const campaign of campaigns) {
        for (const beat of campaign.beats) {
            const home = beat.home;
            if ((home.kind !== 'boss' && home.kind !== 'floor') || !home.dungeonId) continue;
            const list = out.get(home.dungeonId) ?? [];
            list.push(beat.id);
            out.set(home.dungeonId, list);
        }
    }
    return out;
}

/**
 * The banner's icon (doc 69 §8.2): the Pit, the Raid and the seeded runs
 * have their own, a dungeon or region shows its region's, and anything else
 * shows none.
 */
export function gateDetailIcon(detail: Pick<GateDetail, 'kind' | 'regionId' | 'iconId'>): RegionIconId | null {
    if (detail.kind === 'pit' || detail.kind === 'raid') return detail.kind;
    if (detail.iconId) return detail.iconId;
    const id = detail.regionId as RegionIconId | null;
    return id && REGION_ICON_IDS.includes(id) ? id : null;
}
