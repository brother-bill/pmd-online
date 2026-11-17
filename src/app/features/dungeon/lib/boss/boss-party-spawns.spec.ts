import { describe, expect, it } from 'vitest';
import { arenaSlotsAround, buildBossArena } from './boss-arena-builder';
import { assignArenaSlots } from '../../../multiplayer/lib/mp-spawn';
import { TerrainType } from '../../../../shared/lib/floor-generator';

/**
 * The boss fight's own spawn contract (doc 03 §1, doc 10 §2).
 *
 * The arena hands out ONE `playerSpawn`, and the intro cutscene walks the
 * LOCAL player to the middle of the room — which every client does for its
 * own player. So the fight used to open with the whole party claiming one
 * tile, the grid refusing the stack, and players being shoved across the
 * room. The fix is arithmetic, not arbitration: every client derives the
 * same formation from the arena and the party order, and places only itself.
 *
 * What these tests stand in for is `scripts/mp-two-clients.mjs`: two clients,
 * same arena, different self-id, and the tiles have to agree.
 */
describe('boss arena party spawns (two clients, one arena)', () => {
    const arena = buildBossArena(1);
    const isFloor = (x: number, y: number) =>
        arena.tiles[x]?.[y]?.terrain_flags.terrain_type === TerrainType.TERRAIN_NORMAL;
    const center = {
        x: arena.playerSpawn.x,
        y: Math.floor((arena.playerSpawn.y + arena.bossSpawns[0].y) / 2),
    };

    /** What one client computes, knowing the party only as a set of ids. */
    const formation = (ids: string[], anchor = arena.playerSpawn) =>
        assignArenaSlots(ids, arenaSlotsAround(arena, anchor), isFloor);

    it('both clients compute the same tiles, whatever order they learned the party in', () => {
        // Presence arrives in whatever order the mesh connects, so the two
        // clients rarely hold the roster the same way round.
        const host = formation(['peer-zoe', 'peer-abe']);
        const peer = formation(['peer-abe', 'peer-zoe']);
        expect(host.get('peer-abe')).toEqual(peer.get('peer-abe'));
        expect(host.get('peer-zoe')).toEqual(peer.get('peer-zoe'));
    });

    it('no two party members share a tile — arrival or cutscene formation', () => {
        const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
        for (const anchor of [arena.playerSpawn, center]) {
            const tiles = [...formation(ids, anchor).values()];
            expect(tiles).toHaveLength(ids.length);
            expect(new Set(tiles.map(p => `${p.x},${p.y}`)).size).toBe(ids.length);
            for (const pos of tiles) expect(isFloor(pos.x, pos.y), JSON.stringify(pos)).toBe(true);
        }
    });

    it('a player keeps its slot when the cutscene walks the party up the room', () => {
        // The cutscene formation is the arrival formation moved as a block:
        // everyone walks straight up their own column, so the hand-off from
        // the last frame of the cutscene to the first turn of the fight
        // moves nobody.
        const ids = ['a', 'b', 'c', 'd'];
        const arrival = formation(ids);
        const staged = formation(ids, center);
        for (const id of ids) {
            expect(staged.get(id)!.x).toBe(arrival.get(id)!.x);
            expect(arrival.get(id)!.y - staged.get(id)!.y).toBe(
                arena.playerSpawn.y - center.y,
            );
        }
    });

    it('solo play is untouched: one player, on playerSpawn, walking to the center', () => {
        const solo = formation(['self']);
        expect(solo.get('self')).toEqual(arena.playerSpawn);
        expect(formation(['self'], center).get('self')).toEqual(center);
    });

    it('a member joining the party does not move the ranks below it', () => {
        // Slots are party order, never join order — a late arrival takes the
        // next free slot instead of shuffling everyone who is already placed.
        const before = formation(['aaa', 'bbb']);
        const after = formation(['aaa', 'bbb', 'zzz']);
        expect(after.get('aaa')).toEqual(before.get('aaa'));
        expect(after.get('bbb')).toEqual(before.get('bbb'));
    });
});
