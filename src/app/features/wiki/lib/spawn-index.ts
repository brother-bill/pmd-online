/**
 * "Where Pokémon live" (owner 2026-12-02, a launch-day player asking where
 * Dreepy and Gabite are): who spawns in which dungeon, how common, on which
 * floors, whether it can join, and how to reach the place. Built from the
 * live tables, never a hand copy, and read twice: the wiki's finder
 * (`spawn-finder/`, the tables loaded on demand) and the static section page
 * (`scripts/site-pages/pages/wiki-sections/`), so both say the same thing.
 *
 * Every fact comes from the module the game decides it with:
 *  - the dungeons, their floors and order from `DUNGEON_REGISTRY`, and the
 *    door to each from its placement (`placementFor`), the same gate the
 *    dungeon list evaluates;
 *  - who spawns where from the generated spawn tables, through the Set Out
 *    gate's own tiering (`tierWildlife`): the same share, the same
 *    common / uncommon / rare / very rare words, and the same sprite filter
 *    `DungeonRunService.buildEnemyPool` applies (a species with no sprite
 *    never spawns, so it is not listed);
 *  - recruiting from `recruitment.ts` over `PMD_RECRUIT_DATA`, called the way
 *    `TurnEngine.tryWildRecruit` calls it;
 *  - evolution from `evolutionLine` (the Luminous Spring's edges);
 *  - the other ways in from the boss rows, the weekly raid schedule, the Pit's
 *    trial floors, the fishing pools and the partner list;
 *  - the regional forms (Linoone-Galar) from `regional-forms.ts`: each
 *    travels here from the Minecraft server, and may also spawn in a
 *    dungeon or be evolved into at its region's Spring
 *    (`regional-springs.ts`) or, from a form of its own region, at any
 *    Spring (its `family`); the travel line says "only" when nothing else
 *    brings one;
 *  - the Friend Area it lives in, its name and its price from
 *    `friend-area-home.ts` (`habitatOf`, the zone registry, `friendAreaPrice`);
 *  - its IQ group from `iq-groups.ts` (`iqGroupFor`).
 */
import { RAID_SCHEDULE } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../shared/config/balance.config';
import { DUNGEON_REGISTRY, type DungeonDef, type SpawnEntry } from '../../../shared/config/dungeon-registry';
import { PIT_BOSS_INTERVAL, PIT_NAME, pitSegmentDef } from '../../../shared/config/pit-config';
import { RANK_TIERS } from '../../../shared/config/rank.config';
import { REGIONS, placementFor } from '../../../shared/config/regions/regions.config';
import { ITEM_REGISTRY } from '../../../shared/config/item-registry';
import type { Gate } from '../../../shared/lib/progression-gate/gate';
import { canLiveWild, getPMDSpecies, pmdGenerations } from '../../../shared/lib/pokemon-data';
import { MAX_LEVEL } from '../../../shared/types/pokemon';
import type { FishTier } from '../../../shared/config/fishing/fishing.config';
import { PMD_RECRUIT_DATA } from '../../dungeon/lib/progression/pmd-recruit-data.generated';
import { bossRecruitChance, recruitBase, wildRecruitChance } from '../../dungeon/lib/progression/recruitment';
import { FAST_FRIEND_RECRUIT_BONUS } from '../../dungeon/lib/turn-system/iq-skills';
import { tierWildlife } from '../../dungeon/lib/wildlife/wildlife-tiers';
import { PARTNER_CANDIDATES } from '../../story/config/partner-registry';
import { evolutionLine } from './evolution-line';
import { friendAreaHome } from './friend-area-home';
import { wikiIqGroup, wikiSpeciesTotal } from './iq-groups';
import { REGION_JA, evolvesElsewhere, regionalForm, regionalFormNames } from './regional-forms';
import { percentText } from './spawn-words';
import { REGION_NAMES } from './region-names';
import { regionalEvolutions, springPlaceOf } from './regional-springs';
import type {
    DungeonSpawnRow, DungeonSpawns, FloorBand, OtherSource, RecruitInfo, SpawnIndex, SpawnIndexSources, SpeciesSpawns,
} from './spawn-types';

export type {
    DungeonSpawnRow, DungeonSpawns, FloorBand, FormRegion, OtherSource, RecruitInfo, RegionalForm, SpawnIndex,
    SpawnIndexSources, SpawnTables, SpeciesNameTables, SpeciesSpawns,
} from './spawn-types';

// ─── Words ───

export { REGION_NAMES } from './region-names';

export const FISH_TIER_WORDS: Readonly<Record<FishTier, string>> = {
    common: 'common',
    uncommon: 'uncommon',
    rare: 'rare',
    veryRare: 'very rare',
};

function listOr(items: readonly string[]): string {
    return items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} or ${items[items.length - 1]}`;
}

function listAnd(items: readonly string[]): string {
    return items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

const dungeonNameOf = (id: string): string => DUNGEON_REGISTRY.find(d => d.id === id)?.displayName ?? id;
const regionNameOf = (id: string): string => REGION_NAMES[id] ?? id;

/** A gate in words, as a clause: `clearing Tiny Woods`, `reaching Silver rank`. */
export function gateClause(gate: Gate): string {
    switch (gate.kind) {
        case 'beat': return 'a story event';
        case 'cleared': return (gate.times ?? 1) > 1
            ? `clearing ${dungeonNameOf(gate.dungeonId)} ${gate.times} times`
            : `clearing ${dungeonNameOf(gate.dungeonId)}`;
        case 'region': return `traveling to ${regionNameOf(gate.regionId)}`;
        case 'rank': return `reaching ${RANK_TIERS.find(t => t.tier === gate.tier)?.name ?? `tier ${gate.tier}`} rank`;
        case 'token': return `${gate.count} gang tokens`;
        case 'key': return 'a key item';
        case 'choice': return 'a story choice';
        case 'all':
        case 'any': {
            // Nested groups get brackets so "and" and "or" never blur; a
            // clause said twice (two story beats) reads once.
            const other = gate.kind === 'all' ? 'any' : 'all';
            const flat = (of: readonly Gate[]): Gate[] =>
                of.flatMap(child => (child.kind === gate.kind ? flat(child.of) : [child]));
            const parts = [...new Set(flat(gate.of).map(child => {
                const text = gateClause(child);
                return child.kind === other && child.of.length > 1 && /, | and | or /.test(text) ? `(${text})` : text;
            }))];
            if (parts.length === 0) return 'nothing';
            return gate.kind === 'all' ? listAnd(parts) : listOr(parts);
        }
    }
}

const isOpen = (gate: Gate): boolean => gate.kind === 'all' && gate.of.length === 0;

/**
 * How to reach a dungeon: its region, the door on the dungeon itself, and,
 * when that door is arriving in the region, the region's own travel gate.
 */
export function reachText(dungeonId: string): string {
    const placement = placementFor(dungeonId);
    if (!placement) return '';
    const region = REGIONS.find(r => r.id === placement.regionId);
    const where = `In ${regionNameOf(placement.regionId)}.`;
    const own = placement.gate;
    const regionTravel = region && !isOpen(region.travel) ? region.travel : null;
    const isRegionDoor = (gate: Gate) => gate.kind === 'region' && gate.regionId === placement.regionId;
    if (isOpen(own) || (isRegionDoor(own) && !regionTravel)) return `${where} Open from the start.`;
    if (isRegionDoor(own) && regionTravel) return `${where} Opens after ${gateClause(regionTravel)}.`;
    return `${where} Opens after ${gateClause(own)}.`;
}

// ─── Building ───

function mergeBands(bands: readonly FloorBand[]): FloorBand[] {
    const sorted = [...bands].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const out: [number, number][] = [];
    for (const [from, to] of sorted) {
        const last = out.at(-1);
        if (last && from <= last[1] + 1) last[1] = Math.max(last[1], to);
        else out.push([from, to]);
    }
    return out;
}

/** The pool builder's sprite filter: a species with no sprite never spawns. */
function spawnable(table: readonly SpawnEntry[]): SpawnEntry[] {
    return table.filter(entry => entry.weight > 0 && canLiveWild(entry.species));
}

function dungeonSpawns(def: DungeonDef, table: readonly SpawnEntry[]): DungeonSpawns {
    const entries = spawnable(table);
    const bands = new Map<string, FloorBand[] | null>();
    for (const entry of entries) {
        const clamped: FloorBand | null = entry.floors
            ? [Math.max(1, entry.floors[0]), Math.min(def.floors, entry.floors[1])]
            : null;
        const known = bands.get(entry.species);
        if (known === null) continue;
        if (!clamped) bands.set(entry.species, null);
        else if (clamped[0] <= clamped[1]) bands.set(entry.species, [...(known ?? []), clamped]);
    }
    const rows: DungeonSpawnRow[] = tierWildlife(entries, def.floors)
        .map(({ species, tier, share }) => {
            const own = bands.get(species);
            const merged = own ? mergeBands(own) : null;
            // A band set that covers every floor is every floor.
            const whole = merged?.length === 1 && merged[0][0] === 1 && merged[0][1] === def.floors;
            return { species, tier, share, bands: !merged || whole ? null : merged };
        })
        .sort((a, b) => b.share - a.share || a.species.localeCompare(b.species));
    const placement = placementFor(def.id);
    return {
        id: def.id,
        name: def.displayName,
        order: def.index,
        floors: def.floors,
        regionId: placement?.regionId ?? '',
        reach: reachText(def.id),
        boss: def.boss.species,
        rows,
    };
}

/** The best rank's recruit bonus. */
const BEST_RANK_RECRUIT_BONUS = Math.max(...RANK_TIERS.map(tier => tier.recruitBonus));

/** The best held recruit item (the leader holds one item, counted once). */
const BEST_HELD_RECRUIT_BONUS = Math.max(0, ...Object.values(ITEM_REGISTRY).map(item => item.held?.recruitBonus ?? 0));

export function recruitInfo(species: string): RecruitInfo {
    const info = getPMDSpecies(species);
    // TurnEngine.tryWildRecruit's own arguments: id, base stat total (300 for
    // a species the dex lacks), and whether it evolves from something.
    const id = info?.id ?? '';
    const bst = info ? Object.values(info.baseStats).reduce((sum, value) => sum + value, 0) : 300;
    const opts = { hasPrevo: info?.hasPrevo ?? false };
    const data = recruitBase(id, bst, PMD_RECRUIT_DATA, opts);
    const best = wildRecruitChance(id, bst, MAX_LEVEL, PMD_RECRUIT_DATA, opts, {
        rankBonus: BEST_RANK_RECRUIT_BONUS,
        itemBonus: BEST_HELD_RECRUIT_BONUS,
        iqBonus: FAST_FRIEND_RECRUIT_BONUS,
    });
    return {
        recruitable: best > 0,
        baseRate: data.baseRate,
        always: data.fixed === true,
        boostable: data.boostable,
        best,
    };
}

/**
 * Who guards the Pit's trials, and each one's first floor in one full lap of
 * the registry. In the order of the day (doc 106 §3.2) every guardian but a
 * pack can stand on any of them, so there is no floor to name.
 */
function pitTrialFloors(): Map<string, number | null> {
    const firstFloor = new Map<string, number | null>();
    if (BALANCE.pitOrder.enabled) {
        for (const { boss } of DUNGEON_REGISTRY) if ((boss.count ?? 1) <= 1) firstFloor.set(boss.species, null);
        return firstFloor;
    }
    for (let trial = 1; trial <= DUNGEON_REGISTRY.length; trial++) {
        const floor = trial * PIT_BOSS_INTERVAL;
        const species = pitSegmentDef(floor).boss.species;
        if (!firstFloor.has(species)) firstFloor.set(species, floor);
    }
    return firstFloor;
}

function otherSources(sources: SpawnIndexSources): Map<string, OtherSource[]> {
    const out = new Map<string, OtherSource[]>();
    const add = (species: string, source: OtherSource) => out.set(species, [...(out.get(species) ?? []), source]);
    for (const def of DUNGEON_REGISTRY) {
        add(def.boss.species, { kind: 'boss', dungeonId: def.id, group: (def.boss.count ?? 1) > 1 });
    }
    for (const species of new Set(RAID_SCHEDULE.map(week => week.boss))) add(species, { kind: 'raid' });
    for (const [species, floor] of pitTrialFloors()) add(species, { kind: 'pit', floor });
    for (const tier of Object.keys(sources.fishing) as FishTier[]) {
        for (const entry of sources.fishing[tier]) {
            add(entry.species, { kind: 'fishing', tier, opensAtLevel: entry.opensAtLevel });
        }
    }
    for (const species of PARTNER_CANDIDATES) add(species, { kind: 'partner' });
    for (const species of regionalFormNames()) add(species, { kind: 'travel', only: true });
    for (const evo of regionalEvolutions()) add(evo.to, { kind: 'spring', from: evo.from, regionId: evo.regionId });
    return out;
}

/**
 * `sources` with a regional form's travel source told whether it is the only
 * way in: true only when the form spawns nowhere (`spawns`), no Spring
 * evolves into it (`evolvedInto`: Vulpix-Alola into Ninetales-Alola) and
 * nothing else names it.
 */
function withTravelOnly(sources: readonly OtherSource[], spawns: boolean, evolvedInto: boolean): OtherSource[] {
    const only = !spawns && !evolvedInto && sources.every(source => source.kind === 'travel');
    return sources.map(source => (source.kind === 'travel' ? { kind: 'travel', only } : source));
}

/** Every species worth a row: the dex's base formes, the regional forms, and any forme a source names. */
function speciesNames(named: Iterable<string>): string[] {
    const names = new Set<string>();
    for (const species of pmdGenerations.get(9).species) {
        if (!species.forme && species.num > 0) names.add(species.name);
    }
    for (const name of regionalFormNames()) names.add(name);
    for (const name of named) if (getPMDSpecies(name)) names.add(name);
    return [...names];
}

export function buildSpawnIndex(sources: SpawnIndexSources): SpawnIndex {
    const dungeons = [...DUNGEON_REGISTRY]
        .sort((a, b) => a.index - b.index)
        .map(def => dungeonSpawns(def, sources.tables[def.id] ?? []));
    const foundIn = new Map<string, { dungeonId: string; row: DungeonSpawnRow }[]>();
    for (const dungeon of dungeons) {
        for (const row of dungeon.rows) {
            foundIn.set(row.species, [...(foundIn.get(row.species) ?? []), { dungeonId: dungeon.id, row }]);
        }
    }
    const other = otherSources(sources);
    const species: SpeciesSpawns[] = speciesNames([...foundIn.keys(), ...other.keys()]).map(name => {
        const family = evolutionLine(name);
        const evolvedInto = family?.steps.some(step => step.to === name) ?? false;
        const ways = withTravelOnly(other.get(name) ?? [], foundIn.has(name), evolvedInto);
        const info = getPMDSpecies(name);
        const dexNo = info?.num ?? 0;
        const recruit = recruitInfo(name);
        const regional = regionalForm(name);
        const es = sources.names.es[dexNo] ?? null;
        const ja = sources.names.ja[dexNo] ?? null;
        return {
            name,
            dexNo,
            types: info ? [...info.types] : [],
            // A regional form is named as each language names it: Linoone de Galar, マッスグマ（ガラルのすがた）.
            es: regional ? `${es ?? regional.base} de ${regional.region}` : es,
            ja: regional && ja ? `${ja}（${REGION_JA[regional.region]}のすがた）` : ja,
            foundIn: foundIn.get(name) ?? [],
            recruit,
            family,
            regional,
            evolvesElsewhere: evolvesElsewhere(name, family),
            other: ways,
            recruitLine: recruitText(recruit),
            otherLines: ways.map(otherSourceText),
            otherShort: ways.map(otherSourceShort),
            friendArea: friendAreaHome(name),
            iqGroup: wikiIqGroup(name),
            speciesTotal: wikiSpeciesTotal(name),
            starter: ways.some(source => source.kind === 'partner'),
        };
    });
    species.sort((a, b) => a.dexNo - b.dexNo || a.name.localeCompare(b.name));
    return {
        dungeons,
        species,
        dungeonById: new Map(dungeons.map(d => [d.id, d])),
        speciesByName: new Map(species.map(s => [s.name, s])),
    };
}

// ─── Reading it ───

/** `Always joins`, `8.2% base rate`, `Never joins`, `−10% base rate: needs bonuses first`. */
export function recruitText(recruit: RecruitInfo): string {
    if (recruit.always) return 'Always joins';
    if (!recruit.recruitable) return 'Cannot be recruited';
    if (!recruit.boostable) return `${percentText(recruit.baseRate)}, no bonus raises it`;
    if (recruit.baseRate <= 0) return `${percentText(recruit.baseRate)} base rate: joins only with bonuses (up to ${percentText(recruit.best)})`;
    return `${percentText(recruit.baseRate)} base rate (up to ${percentText(recruit.best)})`;
}

/** A regional form nothing else brings: the long words start with these. */
export const TRAVEL_ONLY_TEXT = 'Comes only from the Minecraft server.';
/** A regional form nothing else brings, in a Pokédex row's few words. */
export const TRAVEL_ONLY_SHORT = 'Travels here from Minecraft';

export function otherSourceText(source: OtherSource): string {
    switch (source.kind) {
        case 'boss': return source.group
            ? `Boss of ${dungeonNameOf(source.dungeonId)}, as a group: only a shiny one asks to join.`
            : `Boss of ${dungeonNameOf(source.dungeonId)}. Clear it, then beat the boss there again: ${percentText(bossRecruitChance())} chance it asks to join (up to ${percentText(bossRecruitChance({ rankBonus: BEST_RANK_RECRUIT_BONUS, itemBonus: BEST_HELD_RECRUIT_BONUS }))}).`;
        case 'raid': return 'A weekly raid legendary, always shiny. Everyone who cleared the raid takes one home, once per week each.';
        case 'pit': return source.floor === null
            ? 'Guards a trial of the Pit on some days.'
            : `A shiny prize of the ${PIT_NAME}: the trial on floor ${source.floor} and every lap after.`;
        case 'fishing': return source.opensAtLevel > 0
            ? `Caught at Whiscash Pond (${FISH_TIER_WORDS[source.tier]}), once your team has cleared a dungeon of level ${source.opensAtLevel} or higher.`
            : `Caught at Whiscash Pond (${FISH_TIER_WORDS[source.tier]}).`;
        case 'partner': return 'Offered as a partner after the personality quiz.';
        case 'travel': return source.only
            ? `${TRAVEL_ONLY_TEXT} One caught in this form there keeps it when it travels here.`
            : 'Also travels here from the Minecraft server: one caught in this form there keeps it.';
        case 'spring': return `Evolves from ${source.from} at the Luminous Spring at ${springPlaceOf(source.regionId)}, in ${regionNameOf(source.regionId)}.`;
    }
}

/** `Boss of Mt. Steel`, `Whiscash Pond (rare)`: a way in, in the few words a Pokédex row has room for. */
export function otherSourceShort(source: OtherSource): string {
    switch (source.kind) {
        case 'boss': return source.group
            ? `Boss of ${dungeonNameOf(source.dungeonId)}, in a group`
            : `Boss of ${dungeonNameOf(source.dungeonId)}`;
        case 'raid': return 'Weekly raid';
        case 'pit': return source.floor === null ? `${PIT_NAME}, some days` : `${PIT_NAME}, floor ${source.floor}`;
        case 'fishing': return `Whiscash Pond (${FISH_TIER_WORDS[source.tier]})`;
        case 'partner': return 'Partner choice';
        case 'travel': return source.only ? TRAVEL_ONLY_SHORT : 'Also travels here from Minecraft';
        case 'spring': return `Evolves at the ${springPlaceOf(source.regionId)} Spring`;
    }
}
