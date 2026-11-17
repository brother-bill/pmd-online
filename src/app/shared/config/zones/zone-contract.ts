import type { ZoneKind, ZoneManifestEntry } from './zone-manifest';

export type ZoneSource = 'rescue-team' | 'explorers';
export type ZoneTag =
    | 'beach' | 'camp' | 'forest' | 'cave' | 'plains' | 'arena'
    | 'badlands' | 'pond' | 'volcano' | 'ruins' | 'desert' | 'lake'
    | 'river' | 'mountain' | 'swamp' | 'ice' | 'island' | 'sea' | 'sky'
    | 'day' | 'evening' | 'night' | 'intro-candidate';

/** Native-size frames extracted by the art pipeline; Reduce motion uses frame 0. */
export interface ZoneSheetFrames {
    readonly sheet: string;
    readonly frameW: number;
    readonly frameH: number;
    readonly count: number;
    readonly fps: number;
}

/** Bounded native-pixel pages; each numbered frame has its original export delay. */
export interface ZonePagedFrames {
    readonly frameW: number;
    readonly frameH: number;
    readonly count: number;
    readonly pages: readonly {
        readonly image: string;
        readonly atlas: string;
        readonly width: number;
        readonly height: number;
    }[];
    readonly locations: readonly { readonly page: number; readonly x: number; readonly y: number }[];
    /** Exact source delays, including fractional milliseconds in APNGs. Never averaged. */
    readonly durationsMs: readonly number[];
}

/** Legacy constant-fps sheets remain valid; paged exports have no synthetic fps. */
export type ZoneFrames = ZoneSheetFrames | ZonePagedFrames;

/** Every original download, even when encodings or titles share one export. */
export interface ZoneSourceAlias {
    readonly filename: string;
    readonly sourceId: string;
    readonly sha256: string;
    readonly albumUrl: string;
    readonly pageUrl?: string;
}

/** Source-independent identity and art for a zone; slugs also become home terrain ids. */
export interface ZoneRegistryEntry {
    readonly slug: string;
    readonly source: ZoneSource;
    /** Original source file/capture id; null when the import did not record one. */
    readonly sourceId: string | null;
    readonly sourceAliases?: readonly ZoneSourceAlias[];
    /** Shared by variants of the same place. */
    readonly placeId: string;
    readonly tags: readonly ZoneTag[];
    /** Still CDN key; also the Reduce-motion frame 0 for an animated variant. */
    readonly image: string;
    readonly frames?: ZoneFrames;
    /** Only named rows may appear in player-facing lists. */
    readonly nameKey?: string;
    /** Catalogue metadata retained for provenance, not player-facing copy. */
    readonly name?: string;
    readonly group?: string;
    readonly kind?: ZoneKind;
}

/** World maps, pickers and the Register share this presentation gate. */
export function isPresentable(row: ZoneRegistryEntry): row is ZoneRegistryEntry & { readonly nameKey: string } {
    return typeof row.nameKey === 'string' && row.nameKey.trim().length > 0;
}


/** Source and tags used by both runtime metadata validation and the generator. */
export const ZONE_SOURCES: readonly ZoneSource[] = ['rescue-team', 'explorers'];
export const ZONE_TAGS: readonly ZoneTag[] = [
    'beach', 'camp', 'forest', 'cave', 'plains', 'arena', 'badlands', 'pond',
    'volcano', 'ruins', 'desert', 'lake', 'river', 'mountain', 'swamp', 'ice',
    'island', 'sea', 'sky', 'day', 'evening', 'night', 'intro-candidate',
];

const REGION_TAGS: Readonly<Record<string, ZoneTag>> = {
    Plains: 'plains', 'South Plains': 'plains', Badlands: 'badlands', Ponds: 'pond',
    'Eastern Ponds': 'pond', 'Western Forest': 'forest', Jungle: 'forest',
    'Eastern Forest': 'forest', Volcanoes: 'volcano', Relics: 'ruins', Desert: 'desert',
    'Eastern Lakes': 'lake', 'Northern Lakes': 'lake', River: 'river',
    'Mountain Range': 'mountain', Marsh: 'swamp', Caves: 'cave', Ruins: 'ruins',
    Beach: 'beach', Glacier: 'ice', 'Northern Isles': 'island', 'Southern Isles': 'island',
    'Western Isles': 'island', 'Southwest Isles': 'island', 'Southern Sea': 'sea',
    'Northern Sea': 'sea', Sky: 'sky', 'Boss arenas': 'arena',
};

/** Lift the legacy capture manifest without inventing provenance or presentation names. */
export function registryEntryFor(row: ZoneManifestEntry): ZoneRegistryEntry {
    return {
        slug: row.slug,
        source: row.sourceGame ?? 'rescue-team',
        sourceId: row.sourceId ?? row.source,
        ...(row.sourceAliases ? { sourceAliases: row.sourceAliases } : {}),
        placeId: row.placeId ?? (row.slug === 'seafloor-cave-glowing' ? 'seafloor-cave' : row.slug),
        tags: row.tags ?? (REGION_TAGS[row.group] ? [REGION_TAGS[row.group]] : []),
        image: row.image,
        name: row.name,
        group: row.group,
        kind: row.kind,
        ...(row.frames ? { frames: row.frames } : {}),
        ...(row.nameKey !== undefined ? { nameKey: row.nameKey } : {}),
    };
}
