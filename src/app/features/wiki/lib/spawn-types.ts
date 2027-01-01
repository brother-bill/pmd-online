/**
 * The shapes of the "Where Pokémon live" index (`spawn-index.ts` builds it,
 * `spawn-words.ts` reads it), in a file of their own so neither imports the
 * other for a type.
 */
import type { TypeName } from '@pkmn/data';
import type { SpawnEntry } from '../../../shared/config/dungeon-registry';
import type { RegionalFormOf } from '../../../shared/lib/pokemon-data';
import type { FishPoolEntry, FishTier } from '../../../shared/config/fishing/fishing.config';
import type { WildTier } from '../../dungeon/lib/wildlife/wildlife-tiers';
import type { EvolutionLine } from './evolution-line';
import type { FriendAreaHome } from './friend-area-home';

/** An inclusive range of a dungeon's regular floors, 1-based. */
export type FloorBand = readonly [number, number];

/** The generated tables, keyed by dungeon id (`DUNGEON_SPAWN_TABLES`). */
export type SpawnTables = Readonly<Record<string, readonly SpawnEntry[]>>;

/** One species in one dungeon. */
export interface DungeonSpawnRow {
    readonly species: string;
    /** The Set Out gate's word for how common it is there. */
    readonly tier: WildTier;
    /** Its mean share of the spawns per regular floor, 0..1 (the gate's number). */
    readonly share: number;
    /** The floors it spawns on, merged; null when it spawns on every floor. */
    readonly bands: readonly FloorBand[] | null;
}

export interface DungeonSpawns {
    readonly id: string;
    /** English (`displayName`, the en.json row of its name key). */
    readonly name: string;
    /** Its place in the quest, 1-based (`DungeonDef.index`). */
    readonly order: number;
    /** Regular floors before the boss floor. */
    readonly floors: number;
    readonly regionId: string;
    /** `In Hometown Wilds. Open from the start.`: the region and the door, in words. */
    readonly reach: string;
    readonly boss: string;
    /** Most common first. */
    readonly rows: readonly DungeonSpawnRow[];
}

/** How a wild one joins (`wildRecruitChance`). */
export interface RecruitInfo {
    /** True when some leader can recruit it: the best chance below is above 0. */
    readonly recruitable: boolean;
    /** `recruitBase`'s rate, signed: below 0 it needs bonuses first. */
    readonly baseRate: number;
    /** Always joins (`fixed`). */
    readonly always: boolean;
    /** False for a species whose rate no bonus raises. */
    readonly boostable: boolean;
    /** The best chance reachable: a level 100 leader, top rank, a Friend Bow and Fast Friend. */
    readonly best: number;
}

/** A species' other ways in, as the data knows them. */
export type OtherSource =
    | { readonly kind: 'boss'; readonly dungeonId: string; readonly group: boolean }
    | { readonly kind: 'raid' }
    /** A trial of the Pit: its first floor, or null while its dungeons come in another order every day (doc 106). */
    | { readonly kind: 'pit'; readonly floor: number | null }
    | { readonly kind: 'fishing'; readonly tier: FishTier; readonly opensAtLevel: number }
    | { readonly kind: 'partner' }
    /**
     * A regional form: it comes from another game, keeping its form
     * (`catalogueToCobblemon` is exact). `only` when the form has no other
     * way in, no dungeon and no other source, so the words say "only".
     */
    | { readonly kind: 'travel'; readonly only: boolean }
    /** A regional form: evolved into from `from` at the Luminous Spring in `regionId` (`regional-springs.ts`). */
    | { readonly kind: 'spring'; readonly from: string; readonly regionId: string };

/** The four regions with forms of their own, as the dex spells the forme (`regional-form.ts`). */
export type { FormRegion } from '../../../shared/lib/pokemon-data';

/** A regional form (`Linoone-Galar`): the region, its base species (`regionalFormOf`) and its names in words. */
export interface RegionalForm extends RegionalFormOf {
    /** As players say it: `Galarian Linoone`, `Paldean Tauros (Combat Breed)`. */
    readonly label: string;
}

export interface SpeciesSpawns {
    /** As the dex spells it (`Mr. Mime`). */
    readonly name: string;
    readonly dexNo: number;
    readonly types: readonly TypeName[];
    /** The Spanish name where it differs from the English, else null. */
    readonly es: string | null;
    /** The Japanese name, or null where the source has none. */
    readonly ja: string | null;
    /** Every dungeon it spawns in, in quest order. */
    readonly foundIn: readonly { readonly dungeonId: string; readonly row: DungeonSpawnRow }[];
    readonly recruit: RecruitInfo;
    /** Its family, when it evolves to or from anything. */
    readonly family: EvolutionLine | null;
    /** Set for a regional form (`Linoone-Galar`), null for every other Pokémon. */
    readonly regional: RegionalForm | null;
    /**
     * The regional forms the main series evolves it into and the Luminous
     * Spring does not (Vulpix-Alola into Ninetales-Alola), by name.
     */
    readonly evolvesElsewhere: readonly string[];
    readonly other: readonly OtherSource[];
    /** `recruitText(recruit)`, said once here so the finder needs no recruit data. */
    readonly recruitLine: string;
    /** `otherSourceText` of each of `other`. */
    readonly otherLines: readonly string[];
    /** `otherSourceShort` of each of `other`: the Pokédex's few words. */
    readonly otherShort: readonly string[];
    /** The Friend Area it lives in once recruited (`habitatOf`), with its name and price: the home it needs to join the party. */
    readonly friendArea: FriendAreaHome;
    /** Its IQ group, 'A' to 'J' (`wikiIqGroup`). */
    readonly iqGroup: string;
    /** Its base stats added up, null while nothing in the game reads it (`wikiSpeciesTotal`). */
    readonly speciesTotal: number | null;
    /** True when the partner list offers it, the one place the index says it can be a starter (always housed). */
    readonly starter: boolean;
}

/** The two non-English name tables (`species-names.generated.ts`), by dex number. */
export interface SpeciesNameTables {
    readonly es: Readonly<Record<number, string>>;
    readonly ja: Readonly<Record<number, string>>;
}

export interface SpawnIndexSources {
    readonly tables: SpawnTables;
    readonly names: SpeciesNameTables;
    /** The fishing pools by tier (`FISHING_POOLS`). */
    readonly fishing: Readonly<Record<FishTier, readonly FishPoolEntry[]>>;
}

export interface SpawnIndex {
    /** Every registry dungeon, in quest order. */
    readonly dungeons: readonly DungeonSpawns[];
    /** Every species the game knows, by dex number then name. */
    readonly species: readonly SpeciesSpawns[];
    readonly dungeonById: ReadonlyMap<string, DungeonSpawns>;
    readonly speciesByName: ReadonlyMap<string, SpeciesSpawns>;
}
