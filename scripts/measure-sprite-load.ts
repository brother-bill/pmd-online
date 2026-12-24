/**
 * Sprite-load measurement (doc 02 §7 companion to sync-sprite-coverage).
 *
 * Replays exactly what `PokemonSpriteManager.queueAnimationFiles` would ask
 * the CDN for — manifest.json, the variant's AnimData.xml, and per animation
 * the Anim atlas (png + json), the Shadow atlas (png + json) and
 * Offsets-Data.json — then downloads each one and counts the bytes that
 * cross the wire. No estimates: every figure printed came off
 * assets.tahatime.com, brotli and all.
 *
 * It shares the real `animationsForMoves` and the real generated spawn
 * tables with the app, so the casts are the casts the game stages, not a
 * transcription of them that can drift.
 *
 * This is the offline twin of the in-app meter (sprite-load-meter.ts). The
 * meter measures a REAL scene entry in the browser; this measures a cast you
 * describe, which is how a before/after gets produced without standing up a
 * dev server. They count the same files, so their numbers are comparable.
 *
 * Run:
 *   pnpm run measure:sprite-load
 *   pnpm run measure:sprite-load -- --json
 *   pnpm run measure:sprite-load -- --rooms
 *   pnpm run measure:sprite-load -- --dungeon mt-blaze
 *   pnpm run measure:sprite-load -- --species 0025
 *   pnpm run measure:sprite-load -- --emit-fixture
 *
 * `--rooms` is the per-ROOM waterfall: what walking into each of the four
 * outdoor maps costs, species by species, with the standing cast measured
 * both ways (see `roomCasts`). `--emit-fixture` rewrites the two
 * src/testing/fixtures/sprite-0025-*.json files the offline spec
 * (sprite-load-meter.spec.ts) asserts against. Re-run it when the CDN art
 * for Pikachu changes.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { get as httpGet } from 'node:http';
import { get as httpsGet } from 'node:https';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { Dex } from '@pkmn/dex';
import { Generations } from '@pkmn/data';

import {
    ANIMATION_FALLBACKS,
    CUTSCENE_WALK_ANIMATIONS,
    DUNGEON_ACTOR_ANIMATIONS,
    HUB_NPC_ANIMATIONS,
    HUB_PLAYER_ANIMATIONS,
    HUB_STATION_ANIMATIONS,
    animationsForMoves,
} from '../src/app/shared/config/sprite-animation-sets.ts';
import { DUNGEON_SPAWN_TABLES } from '../src/app/features/dungeon/config/dungeon-spawn-tables.generated.ts';
import { BALANCE } from '../src/app/shared/config/balance.config.ts';
import { SQUARE_STATIONS } from '../src/app/features/town/scenes/hub-world/square-stations.ts';
import { NORTH_STATIONS } from '../src/app/features/town/scenes/district/guild-grounds-stations.ts';
import { SOUTH_STATIONS } from '../src/app/features/town/scenes/district/landing-stations.ts';
import type { DistrictStationDef } from '../src/app/core/scenes/district-kit/district-stations.ts';
import { getPMDSpriteInfo } from '../src/app/shared/lib/pokemon-data/pmd-species-adapter.ts';
import { assetBase } from './assets/asset-base.ts';
import { substituteVariantOf } from '../src/app/shared/lib/sprites/substitute-doll.ts';

const ASSET_BASE = assetBase();
const CONCURRENCY = 16;
const HERE = dirname(fileURLToPath(import.meta.url));

interface AnimationFiles {
    Anim?: { image: string; json: string };
    Shadow?: { image: string; json: string };
    offset_data?: string;
}
interface Manifest {
    id: string;
    name: string;
    default_variant: string;
    variants: Record<
        string,
        {
            animations: Record<string, { files: AnimationFiles }>;
            metadata: { path: string };
        }
    >;
}

const manifestCache = new Map<string, Promise<Manifest>>();
const sizeCache = new Map<string, Promise<number>>();

function fetchManifest(id: string): Promise<Manifest> {
    const cached = manifestCache.get(id);
    if (cached) return cached;
    const pending = fetch(`${ASSET_BASE}/sprites/${id}/manifest.json`).then(async res => {
        if (!res.ok) throw new Error(`manifest ${id}: HTTP ${res.status}`);
        const manifest = (await res.json()) as Manifest;
        // The Substitute is drawn as the doll, whatever default its manifest names.
        return { ...manifest, default_variant: substituteVariantOf(manifest) ?? manifest.default_variant };
    });
    manifestCache.set(id, pending);
    return pending;
}

/**
 * Bytes one URL actually costs ON THE WIRE.
 *
 * Not Content-Length: the CDN brotli-encodes the atlas JSON, and a HEAD
 * without an Accept-Encoding reports the *decoded* size — 44 KB for a
 * Double-Anim.json that is 840 bytes in flight, which would overstate a
 * sprite load roughly sevenfold. node:https is used rather than fetch
 * because it hands back the encoded body, so summing the chunks gives the
 * transferred size — the same quantity the in-app meter reads out of
 * PerformanceResourceTiming.transferSize.
 */
function fetchSize(url: string): Promise<number> {
    const cached = sizeCache.get(url);
    if (cached) return cached;
    const pending = new Promise<number>((resolve, reject) => {
        // A local tree (`pmd-assets serve`) is plain http.
        const get = url.startsWith('http:') ? httpGet : httpsGet;
        get(url, { headers: { 'accept-encoding': 'br, gzip' } }, res => {
            if (res.statusCode !== 200) {
                res.resume();
                reject(new Error(`${url}: HTTP ${res.statusCode}`));
                return;
            }
            let bytes = 0;
            res.on('data', (chunk: Buffer) => (bytes += chunk.length));
            res.on('end', () => resolve(bytes));
            res.on('error', reject);
        }).on('error', reject);
    });
    sizeCache.set(url, pending);
    return pending;
}

/**
 * The manifest names a set resolves to for one variant — the script's copy
 * of `PokemonSpriteManager.scopedNames`, substitution and all. A name the
 * variant does not have is replaced by the first `ANIMATION_FALLBACKS`
 * entry it does, which is the whole reason a one-name set can be measured:
 * without it `['Idle']` against an Idle-less dump would read as zero files.
 */
function scopedNames(
    variant: Manifest['variants'][string],
    animations: readonly string[] | undefined,
): Set<string> | undefined {
    if (!animations) return undefined;
    const wanted = new Set<string>();
    for (const name of animations) {
        if (variant.animations[name]) {
            wanted.add(name);
            continue;
        }
        const substitute = (ANIMATION_FALLBACKS[name] ?? []).find(
            alt => !!variant.animations[alt],
        );
        if (substitute) wanted.add(substitute);
    }
    return wanted;
}

/**
 * The relative URLs one manager queues for one variant, in the order
 * queueAnimationFiles queues them. `animations === undefined` is the full
 * load; a set narrows it to the names the variant actually has.
 */
export function plannedUrls(
    manifest: Manifest,
    variantId: string,
    animations: readonly string[] | undefined,
): string[] {
    const variant = manifest.variants[variantId];
    if (!variant) return [];
    const rel = `sprites/${manifest.id}/${variant.metadata.path}/`;
    const urls = [`${rel}AnimData.xml`];
    const wanted = scopedNames(variant, animations);

    for (const [name, anim] of Object.entries(variant.animations)) {
        if (wanted && !wanted.has(name)) continue;
        if (anim.files.Anim) urls.push(`${rel}${anim.files.Anim.image}`, `${rel}${anim.files.Anim.json}`);
        if (anim.files.Shadow)
            urls.push(`${rel}${anim.files.Shadow.image}`, `${rel}${anim.files.Shadow.json}`);
        if (anim.files.offset_data) urls.push(`${rel}${anim.files.offset_data}`);
    }
    return urls;
}

/** One species a scene loads, with the animation set it is loaded under. */
interface CastMember {
    id: string;
    label: string;
    animations: readonly string[] | undefined;
    /** Extra palette variant loaded on top of the default (npcVariant stations). */
    extraVariant?: string;
}

/**
 * Files a whole cast pulls, deduped by URL the way Phaser's loader dedupes
 * by texture key: the same species requested twice (both Kecleon counters)
 * is downloaded once.
 */
async function measureCast(cast: CastMember[]): Promise<{ requests: number; bytes: number }> {
    const urls = new Set<string>();
    for (const member of cast) {
        const manifest = await fetchManifest(member.id);
        urls.add(`sprites/${member.id}/manifest.json`);
        const variants = [manifest.default_variant, ...(member.extraVariant ? [member.extraVariant] : [])];
        for (const variant of variants) {
            for (const url of plannedUrls(manifest, variant, member.animations)) urls.add(url);
        }
    }

    const list = [...urls];
    let bytes = 0;
    for (let i = 0; i < list.length; i += CONCURRENCY) {
        const sizes = await Promise.all(
            list.slice(i, i + CONCURRENCY).map(rel => fetchSize(`${ASSET_BASE}/${rel}`)),
        );
        bytes += sizes.reduce((a, b) => a + b, 0);
    }
    return { requests: list.length, bytes };
}

const kb = (bytes: number) => `${(bytes / 1024).toFixed(1)} KB`;

// ─────────────────────────────────────────────────────────────────────────
// The four outdoor rooms, species by species (`--rooms`).
//
// Every cast below is READ from the data the scenes read: the three station
// tables, and the map's own NPCs object layer for the townsfolk. Nothing
// here is a transcription of a scene file, so a keeper who moves districts
// moves in this table too.
// ─────────────────────────────────────────────────────────────────────────

/** One species' contribution to a room, as the meter would attribute it. */
interface RoomRow extends CastMember {
    requests: number;
    bytes: number;
}

interface RoomReport {
    requests: number;
    bytes: number;
    rows: RoomRow[];
}

/**
 * Measure a room cast, charging each file to the FIRST species that asks
 * for it — the same attribution `spriteLoadMeter` makes in the browser, so
 * the rows sum to the room total and a species listed twice (the three
 * Kecleon counters) costs what the second one really costs, which is
 * nothing but its own palette variant.
 */
async function measureRoom(cast: CastMember[]): Promise<RoomReport> {
    const seen = new Set<string>();
    const rows: RoomRow[] = [];

    for (const member of cast) {
        const manifest = await fetchManifest(member.id);
        const mine: string[] = [];
        const charge = (rel: string) => {
            if (seen.has(rel)) return;
            seen.add(rel);
            mine.push(rel);
        };

        charge(`sprites/${member.id}/manifest.json`);
        const variants = [
            manifest.default_variant,
            ...(member.extraVariant ? [member.extraVariant] : []),
        ];
        for (const variant of variants) {
            for (const url of plannedUrls(manifest, variant, member.animations)) charge(url);
        }

        let bytes = 0;
        for (let i = 0; i < mine.length; i += CONCURRENCY) {
            const sizes = await Promise.all(
                mine.slice(i, i + CONCURRENCY).map(rel => fetchSize(`${ASSET_BASE}/${rel}`)),
            );
            bytes += sizes.reduce((a, b) => a + b, 0);
        }
        rows.push({ ...member, requests: mine.length, bytes });
    }

    return {
        requests: seen.size,
        bytes: rows.reduce((total, row) => total + row.bytes, 0),
        rows,
    };
}

interface MapObject {
    name: string;
    x: number;
    y: number;
    props: Record<string, string | number>;
}

/** Objects on one Tiled object layer of a shipped map. */
function mapObjects(mapFile: string, layer: string): MapObject[] {
    const json = JSON.parse(
        readFileSync(join(HERE, '..', 'public', 'maps', mapFile), 'utf8'),
    ) as { layers?: { name: string; objects?: Record<string, unknown>[] }[] };
    const objects = json.layers?.find(l => l.name === layer)?.objects ?? [];
    return objects.map(object => ({
        name: String(object['name'] ?? ''),
        x: Number(object['x'] ?? 0),
        y: Number(object['y'] ?? 0),
        props: Object.fromEntries(
            ((object['properties'] ?? []) as { name: string; value: string | number }[]).map(
                p => [p.name, p.value],
            ),
        ),
    }));
}

/**
 * Townsfolk a painted map actually stages — `ambientNpcPlacements`' three
 * rules, spelled here because importing the real one drags the Phaser prop
 * pipeline into a node script. The rules are one `if` each and both scenes
 * pass the same options, so the risk is small and the alternative is
 * measuring a cast twice the size of the one the game builds.
 */
function ambientSpecies(mapFile: string, stations: readonly DistrictStationDef[]): string[] {
    const anchors = new Map(mapObjects(mapFile, 'Stations').map(o => [o.name, o]));
    const points = stations.map(station => {
        const anchor = anchors.get(station.anchor);
        return anchor ? { x: anchor.x, y: anchor.y } : { x: station.x, y: station.y };
    });

    const placed: MapObject[] = [];
    const species: string[] = [];
    for (const npc of mapObjects(mapFile, 'NPCs')) {
        const name = npc.props['species'];
        if (typeof name !== 'string' || !name) continue;
        if (!getPMDSpriteInfo(name).hasSprite) continue;
        // A townsfolk inside a keeper's own footprint would be drawn over
        // them — both scenes pass minStationDistance: 24.
        if (points.some(point => Math.hypot(point.x - npc.x, point.y - npc.y) < 24)) continue;
        if (
            placed.some(
                other =>
                    Math.max(Math.abs(other.x - npc.x), Math.abs(other.y - npc.y)) <
                    BALANCE.ambientNpcSpacingPx,
            )
        )
            continue;
        placed.push(npc);
        species.push(name);
    }
    return species;
}

/** The keepers a station table stages, in table order. */
function keeperCast(
    stations: readonly DistrictStationDef[],
    animations: readonly string[],
): CastMember[] {
    return stations
        .filter(station => !!station.npcId)
        .map(station => ({
            id: station.npcId!.padStart(4, '0'),
            label: `${station.npcName ?? station.key} (${station.key})`,
            animations,
            ...(station.npcVariant ? { extraVariant: station.npcVariant } : {}),
        }));
}

function townsfolkCast(
    mapFile: string,
    stations: readonly DistrictStationDef[],
    animations: readonly string[],
): CastMember[] {
    return ambientSpecies(mapFile, stations).map(species => {
        const info = getPMDSpriteInfo(species);
        return { id: info.spriteId, label: `${info.name} (townsfolk)`, animations };
    });
}

/**
 * Each room's cast under a given standing-NPC set, so BEFORE and AFTER are
 * the same function called twice. The walker is the same in both: it has
 * always been on its own role set and this change does not touch it.
 *
 * What is deliberately NOT here: the square's daily visitor (one more
 * standing keeper, a network round-trip behind the map, species rolled per
 * day) and peer ghosts (Idle+Walk, unchanged, and there may be none).
 * Both would make the table depend on the day it was run.
 */
function roomCasts(
    standing: readonly string[],
    walker: readonly string[],
): { room: string; cast: CastMember[] }[] {
    const leaderId = spriteIdOf(LEADER_SPECIES)!;
    const leader: CastMember = {
        id: leaderId,
        label: `${LEADER_SPECIES} (walker)`,
        animations: walker,
    };
    return [
        { room: 'the square', cast: [...keeperCast(SQUARE_STATIONS, standing), leader] },
        {
            room: 'Guild Grounds',
            cast: [
                ...keeperCast(NORTH_STATIONS, standing),
                ...townsfolkCast('north.json', NORTH_STATIONS, standing),
                leader,
            ],
        },
        {
            room: 'the Landing',
            cast: [
                ...keeperCast(SOUTH_STATIONS, standing),
                ...townsfolkCast('south.json', SOUTH_STATIONS, standing),
                leader,
            ],
        },
        // No keeper on the base since the owner moved the Wares counter to
        // Sudowoodo in the square (2026-10-13): the yard is the walker alone.
        { room: 'the West (plot yard)', cast: [leader] },
    ];
}

/** Print the per-room waterfall, before and after the standing-set change. */
async function reportRooms(asJson: boolean): Promise<void> {
    const leaderMoves = await levelMoveset(LEADER_SPECIES, FLOOR_LEVEL);
    const walker = animationsForMoves(leaderMoves, HUB_PLAYER_ANIMATIONS);

    const before = roomCasts(HUB_NPC_ANIMATIONS, walker);
    const after = roomCasts(HUB_STATION_ANIMATIONS, walker);

    const out: Record<string, unknown> = {};
    for (const [index, entry] of after.entries()) {
        const afterReport = await measureRoom(entry.cast);
        const beforeReport = await measureRoom(before[index].cast);

        if (asJson) {
            out[entry.room] = {
                before: { requests: beforeReport.requests, bytes: beforeReport.bytes },
                after: {
                    requests: afterReport.requests,
                    bytes: afterReport.bytes,
                    rows: afterReport.rows.map(row => ({
                        label: row.label,
                        id: row.id,
                        requests: row.requests,
                        bytes: row.bytes,
                    })),
                },
            };
            continue;
        }

        console.log(`\n${entry.room} — ${entry.cast.length} sprite loads`);
        for (const [i, row] of afterReport.rows.entries()) {
            const was = beforeReport.rows[i];
            console.log(
                `  ${row.label.padEnd(30)} ${String(was.requests).padStart(3)}→${String(row.requests).padEnd(3)} req  ` +
                    `${kb(was.bytes).padStart(8)} → ${kb(row.bytes).padStart(8)}`,
            );
        }
        console.log(
            `  ${'TOTAL'.padEnd(30)} ${String(beforeReport.requests).padStart(3)}→${String(afterReport.requests).padEnd(3)} req  ` +
                `${kb(beforeReport.bytes).padStart(8)} → ${kb(afterReport.bytes).padStart(8)}  ` +
                `(−${(100 - (100 * afterReport.bytes) / beforeReport.bytes).toFixed(0)}%)`,
        );
    }
    // Does a district need the square's eviction sweep of its own?
    //
    // The square is the ONLY way in or out of every district (each
    // descriptor's `exits` has exactly one entry, `to: Scenes.HubWorld`),
    // and `HubWorldScene.onLeaderResolved` sweeps on entry. So a town walk
    // cannot reach two districts without passing through the sweep between
    // them, and what a player ever holds is at most the square's cast plus
    // ONE district's — not the union below.
    const held = roomCasts(HUB_STATION_ANIMATIONS, walker);
    const everything = await measureRoom(held.flatMap(entry => entry.cast));
    const worstWalk = await measureRoom([
        ...held[0].cast, // the square, held across the sweep by nothing but…
        ...held[1].cast, // …the leader; the biggest district follows it
    ]);
    if (!asJson) {
        console.log(
            `\nall four rooms held at once: ${everything.requests} req / ${kb(everything.bytes)}` +
                `\nsquare + the biggest district (the real ceiling, sweep and all): ` +
                `${worstWalk.requests} req / ${kb(worstWalk.bytes)}`,
        );
    } else {
        out['all four rooms held at once'] = {
            requests: everything.requests,
            bytes: everything.bytes,
        };
        out['square + biggest district'] = {
            requests: worstWalk.requests,
            bytes: worstWalk.bytes,
        };
    }

    if (asJson) console.log(JSON.stringify(out, null, 2));
}

// ─────────────────────────────────────────────────────────────────────────
// The casts. Hub = hub-world.scene.ts `stations` (npcId entries) + the local
// player. Dungeon floor = the leader, one ally, and BALANCE.maxEnemiesPerFloor
// distinct species off a mid-game spawn table.
// ─────────────────────────────────────────────────────────────────────────

/** Station NPCs, in hub-world.scene.ts order. The three Kecleon brothers
 *  share one species; the TM counter also loads palette variant 0001. */
const HUB_STATION_NPCS: { id: string; label: string; extraVariant?: string }[] = [
    { id: '0352', label: 'Kecleon (shop/megas)' },
    { id: '0352', label: 'Kecleon (TMs)', extraVariant: '0001' },
    { id: '0185', label: 'Sudowoodo (wares)' },
    { id: '0115', label: 'Kangaskhan' },
    { id: '0113', label: 'Chansey' },
    { id: '0053', label: 'Persian' },
    { id: '0202', label: 'Wobbuffet' },
    { id: '0446', label: 'Munchlax' },
    { id: '0490', label: 'Manaphy' },
    { id: '0181', label: 'Ampharos' },
    { id: '0279', label: 'Pelipper' },
    { id: '0105', label: 'Marowak' },
    { id: '0340', label: 'Whiscash' },
];

const gens = new Generations(Dex);
const GEN = gens.get(9);

/** Padded sprite id for a species name — `getPMDSpriteInfo`'s dex lookup. */
function spriteIdOf(species: string): string | undefined {
    const num = GEN.species.get(species)?.num;
    return num && num > 0 ? String(num).padStart(4, '0') : undefined;
}

/**
 * The level-up moveset a spawn carries, the way `getDefaultMoveset`
 * resolves it: the four most recently learned level-up moves at or below
 * the spawn level.
 *
 * The app's own walk (`levelUpLearnset` and `defaultMovesetFrom`: the
 * newest generation's level-up list, distinct moves, implemented ones only)
 * is not reachable from a node script (the app's deep modules use
 * extensionless imports), and this reads each move's first level-up source
 * from any generation instead. That matters less than it sounds: the only
 * thing the moveset decides here is whether a move NAMES an animation the
 * species has art for, which is a handful of single-word moves. Where the
 * two disagree the "after" number moves by at most five files per actor.
 */
async function levelMoveset(species: string, level: number): Promise<string[]> {
    const learnset = await GEN.learnsets.get(species);
    const moves: { name: string; learnLevel: number }[] = [];
    for (const [moveId, sources] of Object.entries(learnset?.learnset ?? {})) {
        for (const source of sources as string[]) {
            const match = source.match(/^\d+L(\d+)$/);
            if (!match) continue;
            const learnLevel = Number(match[1]);
            const move = GEN.moves.get(moveId);
            if (learnLevel <= level && move) moves.push({ name: move.name, learnLevel });
            break;
        }
    }
    moves.sort((a, b) => a.learnLevel - b.learnLevel);
    return moves.slice(-4).map(m => m.name);
}

const LEADER_SPECIES = 'Pikachu';
const ALLY_SPECIES = 'Bulbasaur';
/** Level band a mid-game floor spawns in (doc 02 §3: DL−2..DL+2). */
const FLOOR_LEVEL = 12;

/** Distinct species one floor can put on screen (BALANCE.maxEnemiesPerFloor). */
const MAX_ENEMIES_PER_FLOOR = 4;

/**
 * What a floor of `dungeonId` costs in sprites.
 *
 * Two overlapping groups, because the scene loads two overlapping things:
 *
 * - The WHOLE spawn table, warmed by `TurnEngine.prewarmSpawnPool` so a
 *   reinforcement's first appearance is not a CDN fetch inside the turn
 *   loop. This is the big one — twenty species, not the four that spawn.
 * - The four that DO spawn, under their own move-derived sets. Almost
 *   every file is one the prewarm already asked for; the difference is
 *   whatever a move names (`animationsForMoves`), which is usually nothing.
 */
async function floorCast(dungeonId: string): Promise<CastMember[]> {
    const table = DUNGEON_SPAWN_TABLES[dungeonId];
    if (!table) throw new Error(`no spawn table for ${dungeonId}`);

    const prewarm: CastMember[] = [];
    const spawned: CastMember[] = [];
    for (const entry of table) {
        const id = spriteIdOf(entry.species);
        if (!id) continue;
        prewarm.push({ id, label: entry.species, animations: DUNGEON_ACTOR_ANIMATIONS });
        if (spawned.length < MAX_ENEMIES_PER_FLOOR) {
            const moves = await levelMoveset(entry.species, entry.level ?? FLOOR_LEVEL);
            spawned.push({
                id,
                label: `${entry.species} (spawned)`,
                animations: animationsForMoves(moves),
            });
        }
    }
    return [...prewarm, ...spawned];
}

async function main(): Promise<void> {
    const argv = process.argv.slice(2);
    const asJson = argv.includes('--json');
    const speciesArg = argv[argv.indexOf('--species') + 1];

    if (argv.includes('--emit-fixture')) return emitFixture();

    if (argv.includes('--rooms')) return reportRooms(asJson);

    if (argv.includes('--species') && speciesArg) {
        const manifest = await fetchManifest(speciesArg.padStart(4, '0'));
        const sets: [string, readonly string[] | undefined][] = [
            ['full manifest', undefined],
            ['hub standing', HUB_STATION_ANIMATIONS],
            ['hub NPC', HUB_NPC_ANIMATIONS],
            ['cutscene walk', CUTSCENE_WALK_ANIMATIONS],
            ['hub player', HUB_PLAYER_ANIMATIONS],
            ['dungeon actor', DUNGEON_ACTOR_ANIMATIONS],
        ];
        console.log(`${manifest.name} (${manifest.id}), variant ${manifest.default_variant}`);
        for (const [label, animations] of sets) {
            const { requests, bytes } = await measureCast([
                { id: manifest.id, label, animations },
            ]);
            console.log(`  ${label.padEnd(16)} ${String(requests).padStart(4)} requests  ${kb(bytes)}`);
        }
        return;
    }

    const dungeonId = argv[argv.indexOf('--dungeon') + 1];
    const dungeon = argv.includes('--dungeon') && dungeonId ? dungeonId : 'mt-thunder';

    const leaderId = spriteIdOf(LEADER_SPECIES)!;
    const allyId = spriteIdOf(ALLY_SPECIES)!;
    const leaderMoves = await levelMoveset(LEADER_SPECIES, FLOOR_LEVEL);
    const allyMoves = await levelMoveset(ALLY_SPECIES, FLOOR_LEVEL);
    const enemies = await floorCast(dungeon);

    /** Strip every animation set from a cast — the pre-narrowing load. */
    const full = (cast: CastMember[]): CastMember[] =>
        cast.map(member => ({ ...member, animations: undefined }));

    const hubAfter: CastMember[] = [
        ...HUB_STATION_NPCS.map(npc => ({ ...npc, animations: HUB_NPC_ANIMATIONS })),
        {
            id: leaderId,
            label: `${LEADER_SPECIES} (walker)`,
            animations: animationsForMoves(leaderMoves, HUB_PLAYER_ANIMATIONS),
        },
    ];

    const floorAfter: CastMember[] = [
        {
            id: leaderId,
            label: `${LEADER_SPECIES} (leader)`,
            animations: animationsForMoves(leaderMoves),
        },
        { id: allyId, label: `${ALLY_SPECIES} (ally)`, animations: animationsForMoves(allyMoves) },
        ...enemies,
    ];

    const pool = new Set(enemies.map(e => e.id));
    console.log(
        `hub cast: ${HUB_STATION_NPCS.length} station NPCs + the leader\n` +
            `floor cast (${dungeon}): ${pool.size} pool species prewarmed, ` +
            `${MAX_ENEMIES_PER_FLOOR} of them spawned, + leader + ally\n`,
    );

    // The hub has TWO befores worth stating. The station counters were
    // already narrowed when the animation-set loader landed, so measuring
    // this change against a nothing-is-narrowed hub would take credit for
    // work that was already done.
    const hubBefore: CastMember[] = hubAfter.map(member =>
        member.label.includes('walker') ? { ...member, animations: undefined } : member,
    );

    const scenes: [string, CastMember[]][] = [
        ['hub entry — full manifest for everyone (the original baseline)', full(hubAfter)],
        ['hub entry — BEFORE this change (stations narrowed already, walker full)', hubBefore],
        ['hub entry — AFTER (walker on its role set too)', hubAfter],
        ['dungeon floor entry — BEFORE (full manifest for every actor)', full(floorAfter)],
        ['dungeon floor entry — AFTER (move-derived set per actor)', floorAfter],
    ];

    const results: Record<string, { requests: number; bytes: number }> = {};
    for (const [label, cast] of scenes) {
        results[label] = await measureCast(cast);
    }

    if (asJson) {
        console.log(JSON.stringify(results, null, 2));
        return;
    }
    for (const [label, { requests, bytes }] of Object.entries(results)) {
        console.log(`${label}\n  ${requests} requests / ${kb(bytes)}`);
    }
}

/**
 * Freeze Pikachu's real manifest and per-file wire sizes so the unit suite
 * can drive the real PokemonSpriteManager and assert a MEASURED number
 * without touching the network.
 *
 * Two files, because they answer two halves of one question: the manifest
 * says which files a given animation set queues, the size table says what
 * each one costs. The manifest is trimmed to the default variant and to
 * the `files` block the manager actually reads — the full one is 207 KB of
 * frame geometry no spec looks at.
 */
async function emitFixture(): Promise<void> {
    const manifest = await fetchManifest('0025');
    const variantId = manifest.default_variant;
    const variant = manifest.variants[variantId];

    const trimmed = {
        id: manifest.id,
        name: manifest.name,
        default_variant: variantId,
        variants: {
            [variantId]: {
                metadata: variant.metadata,
                animations: Object.fromEntries(
                    Object.entries(variant.animations).map(([name, anim]) => [
                        name,
                        { files: anim.files },
                    ]),
                ),
            },
        },
    };

    const urls = [
        `sprites/0025/manifest.json`,
        ...plannedUrls(manifest, variantId, undefined),
    ];
    const sizes: Record<string, number> = {};
    for (let i = 0; i < urls.length; i += CONCURRENCY) {
        const chunk = urls.slice(i, i + CONCURRENCY);
        const measured = await Promise.all(chunk.map(rel => fetchSize(`${ASSET_BASE}/${rel}`)));
        chunk.forEach((rel, j) => (sizes[rel] = measured[j]));
    }

    const dir = join(HERE, '..', 'src', 'testing', 'fixtures');
    writeFileSync(join(dir, 'sprite-0025.manifest.json'), `${JSON.stringify(trimmed, null, 4)}\n`);
    writeFileSync(join(dir, 'sprite-0025-sizes.json'), `${JSON.stringify(sizes, null, 4)}\n`);
    console.log(
        `wrote ${Object.keys(trimmed.variants[variantId].animations).length} animations and ` +
            `${Object.keys(sizes).length} file sizes to ${dir}`,
    );
}

await main();
