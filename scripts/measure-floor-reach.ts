/**
 * Seed sweep: what of a floor can be walked to from the stairs on foot.
 *
 * Builds each floor as `DungeonScene.buildDungeon` does (layout, items, bonus
 * Wonder Tile, stall, sealed stairs) for a registry dungeon and counts the
 * floors whose spawn, party spawn ring, partners' tiles, sealed stairs,
 * hidden stairs or floor items a grounded walker cannot reach the stairs
 * from. Two walks: `foot` is the generator's own (cardinal steps), `step` the
 * game's (diagonals too, never past a wall corner).
 *
 *   node -e "const r=require('node:module').createRequire(require.resolve('@angular/build/package.json')); r('esbuild').buildSync({entryPoints:['scripts/measure-floor-reach.ts'],bundle:true,platform:'node',outfile:'/tmp/pmd-floor-reach.cjs',alias:{'@singularity/http-contract':process.cwd()+'/libs/kit/http-contract/src/index.ts'}});"
 *   node /tmp/pmd-floor-reach.cjs <dungeon id | all> <first floor> <last floor> <seeds> [first seed]
 */
import {
    DungeonGenerator,
    floorHasHiddenStairs,
} from '../src/app/features/dungeon/lib/dungeon-generator/dungeon-generator.ts';
import {
    groundRegion,
    isGroundTile,
    stairsGroundRegion,
} from '../src/app/features/dungeon/lib/dungeon-generator/floor-reachability.ts';
import { DungeonStateManager } from '../src/app/features/dungeon/lib/dungeon-state.ts';
import { layBonusWonderTile, layShopWares, sealedStairsSite } from '../src/app/features/dungeon/lib/floor-dressing.ts';
import { secondaryTerrainFor } from '../src/app/features/dungeon/config/secondary-terrain.config.ts';
import { assignSpawnTiles } from '../src/app/features/multiplayer/lib/mp-spawn.ts';
import { BALANCE } from '../src/app/shared/config/balance.config.ts';
import { DUNGEON_REGISTRY, dungeonLevel, tilesetForFloor } from '../src/app/shared/config/dungeon-registry.ts';
import type { DungeonDef } from '../src/app/shared/config/dungeon-registry.ts';
import { trapBandForDl, trapBlocksWayOut, trapPoolForBand } from '../src/app/shared/config/trap-table.ts';
import { floorHasSealedStairs } from '../src/app/shared/lib/dungeon-detour/dungeon-detour.ts';
import type { Tile } from '../src/app/shared/lib/floor-generator/index.ts';
import { ALLY_SPAWN_OFFSETS } from '../src/app/shared/lib/grid/grid-util.ts';
import { floorLootKey } from '../src/app/shared/lib/items/floor-loot-pool.ts';
import { floorSeedFrom, gameplaySeedForFloor, seedGameplayRng } from '../src/app/shared/lib/util/rng.ts';

interface At {
    x: number;
    y: number;
}

/** Everywhere the game's own steps lead from `from`: eight ways, a diagonal never past a wall. */
function stepRegion(tiles: Tile[][], from: At): Set<string> {
    const wall = (x: number, y: number) => (tiles[x]?.[y]?.terrain_flags.terrain_type ?? 0) === 0;
    const seen = new Set([`${from.x},${from.y}`]);
    const queue = [from];
    for (const at of queue) {
        for (const { x: dx, y: dy } of ALLY_SPAWN_OFFSETS) {
            const x = at.x + dx;
            const y = at.y + dy;
            if (seen.has(`${x},${y}`) || !isGroundTile(tiles, x, y)) continue;
            if (dx !== 0 && dy !== 0 && (wall(x, at.y) || wall(at.x, y))) continue;
            seen.add(`${x},${y}`);
            queue.push({ x, y });
        }
    }
    return seen;
}

const COUNTS = [
    'floors', 'wet', 'retried', 'carved',
    'spawnOffFoot', 'ringOffFoot', 'ringOffStep', 'ring2OffStep', 'ringStacked', 'allyOffFoot', 'allyOffStep',
    'sealed', 'sealedOffFoot', 'hidden', 'hiddenOffStep', 'hiddenInWater',
    'items', 'itemsOffStep', 'floorsItemOff',
    'islandFloors', 'islandTiles',
] as const;
type Row = Record<(typeof COUNTS)[number], number>;

function sweep(def: DungeonDef, floor: number, runSeed: number, row: Row, examples: string[]): void {
    const dl = dungeonLevel(def.index);
    const floorSeed = floorSeedFrom(runSeed, floor);
    const state = new DungeonStateManager();
    state.setTrapSalt(floorSeed, trapPoolForBand(trapBandForDl(dl, BALANCE.trapBandMidDl, BALANCE.trapBandLateDl)));
    const hiddenStairs = floorHasHiddenStairs(floorSeed);
    const generated = DungeonGenerator.generateReachableFloor({
        storeAllSteps: false,
        seed: floorSeed,
        hiddenStairs,
        dungeonLevel: dl,
        floorProfileId: def.id,
        floorNumber: floor,
        dungeon: def,
        trapBlocksWay: (x, y) => trapBlocksWayOut(state.trapTypeAt(x, y)),
    });
    const step = generated.result.generationSteps.at(-1)!;
    const tiles = step.dungeon_data.list_tiles;
    const info = step.dungeon_generation_info;
    const spawn = { x: info.player_spawn_x, y: info.player_spawn_y };
    const stairs = { x: info.stairs_spawn_x, y: info.stairs_spawn_y };
    const hiddenAt = { x: info.hidden_stairs_spawn_x, y: info.hidden_stairs_spawn_y };
    seedGameplayRng(gameplaySeedForFloor(floorSeed));
    state.setMoneyLevel(dl, floor);
    state.processGenerationResult(
        tiles,
        floorLootKey({ themeTags: def.themeTags, dungeonId: def.id, dungeonLevel: dl, floor }),
        hiddenStairs && hiddenAt.x >= 0 ? hiddenAt : undefined,
    );
    layBonusWonderTile(tiles, state, floorSeed, spawn);
    layShopWares(state, floorSeed, dl, def.id);

    const ground = (x: number, y: number) => isGroundTile(tiles, x, y);
    const foot = groundRegion(tiles.length, ground, [stairs]);
    const walk = stepRegion(tiles, stairs);
    const walks = (at: At) => walk.has(`${at.x},${at.y}`);
    const note = (what: string, at?: At) => {
        if (examples.length < 40) examples.push(`${what} ${def.id} F${floor} seed ${runSeed}${at ? ` at ${at.x},${at.y}` : ''}`);
    };

    row.floors++;
    if (generated.attempts > 1) row.retried++;
    if (generated.carved) row.carved++;
    if (tiles.some(column => column.some(tile => tile.terrain_flags.terrain_type >= 2))) row.wet++;
    if (!foot.has(spawn.x, spawn.y)) { row.spawnOffFoot++; note('spawn', spawn); }

    const ids = Array.from({ length: BALANCE.partyMaxPlayers }, (_, rank) => `p${rank}`);
    const ring = [...assignSpawnTiles(ids, spawn, ground).values()];
    if (ring.some(at => !foot.has(at.x, at.y))) row.ringOffFoot++;
    if (new Set(ring.map(at => `${at.x},${at.y}`)).size < ring.length) row.ringStacked++;
    const offRing = ring.findIndex(at => !walks(at));
    if (offRing >= 0) { row.ringOffStep++; note(`ring rank ${offRing}`, ring[offRing]); }
    if (!walks(ring[1])) row.ring2OffStep++;
    const partners = ALLY_SPAWN_OFFSETS
        .map(off => ({ x: spawn.x + off.x, y: spawn.y + off.y }))
        .filter(at => ground(at.x, at.y))
        .slice(0, 3);
    if (partners.some(at => !foot.has(at.x, at.y))) row.allyOffFoot++;
    const offPartner = partners.find(at => !walks(at));
    if (offPartner) { row.allyOffStep++; note('partner', offPartner); }

    if (floorHasSealedStairs(floorSeed)) {
        const at = sealedStairsSite(tiles, state, floorSeed);
        if (at) {
            row.sealed++;
            if (!foot.has(at.x, at.y)) { row.sealedOffFoot++; note('sealed', at); }
        }
    }
    if (hiddenStairs && hiddenAt.x >= 0) {
        row.hidden++;
        if (!ground(hiddenAt.x, hiddenAt.y)) row.hiddenInWater++;
        if (!walks(hiddenAt)) { row.hiddenOffStep++; note('hidden', hiddenAt); }
    }
    const items = state.getItemLocations();
    const off = items.filter(at => !walks(at));
    row.items += items.length;
    row.itemsOffStep += off.length;
    if (off.length > 0) row.floorsItemOff++;

    let island = 0;
    const region = stairsGroundRegion(tiles.length, ground, state.getStairLocations());
    for (let x = 0; x < tiles.length; x++) {
        for (let y = 0; y < tiles[x].length; y++) if (ground(x, y) && !walks({ x, y }) && region) island++;
    }
    row.islandTiles += island;
    if (island > 0) row.islandFloors++;
}

const [which = 'deep-boulder-quarry', first = '1', last = '20', seeds = '100', from = '0'] = process.argv.slice(2);
const defs = DUNGEON_REGISTRY.filter(def => which === 'all' || which.split(',').includes(def.id));
const totals = new Map<string, Row>();
const examples: string[] = [];
for (const def of defs) {
    for (let floor = Number(first); floor <= Math.min(Number(last), def.floors); floor++) {
        const kind = which === 'all' ? secondaryTerrainFor(tilesetForFloor(def, floor)) : def.id;
        const row = totals.get(kind) ?? (Object.fromEntries(COUNTS.map(key => [key, 0])) as Row);
        totals.set(kind, row);
        for (let n = Number(from); n < Number(from) + Number(seeds); n++) {
            sweep(def, floor, floorSeedFrom(0x1f2e3d, n), row, examples);
        }
    }
}
console.log(JSON.stringify({ dungeons: defs.length, totals: Object.fromEntries(totals), examples }, null, 1));
