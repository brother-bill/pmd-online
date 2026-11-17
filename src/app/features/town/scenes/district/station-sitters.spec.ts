import { describe, expect, it } from 'vitest';
import NORTH_OBSTACLES from '../../../../../testing/fixtures/north-obstacles.json';
import { STATION_RADIUS, mapReach } from '../../../../../testing/station-reach';
import type { ObstacleFixture } from '../../../../../testing/station-reach';
import type { DistrictStationDef } from '../../../../core/scenes/district-kit/district-stations';
import { stationSitterPoint } from '../../../../core/scenes/district-kit/district-stations';
import { NORTH_DESCRIPTOR, NORTH_STATIONS } from './guild-grounds-stations';
import { YARD_OPENING_SEATS } from '../hub-world/yard-opening-cutscene';
import { getPMDSpriteInfo } from '../../../../shared/lib/pokemon-data';
import { BALANCE } from '../../../../shared/config/balance.config';

/**
 * Who is sitting at the Play Yard's tables, and where (doc 26 §2/§6).
 *
 * The yard shipped with three empty boards. Alakazam and Bidoof existed for
 * exactly one scene — the opening staged them itself, typed its own offsets
 * off the table points, and destroyed its whole cast on the way out — so the
 * one time a player saw the yard being played in was the one time they could
 * not join, and the notice board's promise that somebody is always here was
 * contradicted by the lawn the moment the camera handed back.
 *
 * The seats are station data now (`StationSitter`), the scene keeps somebody
 * in them, and the cutscene borrows them. That makes two things assertable
 * offline that a screenshot used to be the only witness to:
 *
 *  1. the derivation — a seat is its table's live point plus the row's own
 *     offset, so a table that moves on the painting takes its chair along;
 *  2. the agreement — the sitter a player walks up to afterwards is the one
 *     they just watched play, and neither the cutscene nor the rows can
 *     drift without this going red.
 */

const FIXTURE = NORTH_OBSTACLES as ObstacleFixture;

/** A marker off the map, by name — never typed, so re-picking one follows. */
function marker(name: string): { x: number; y: number } {
    const point = FIXTURE.stations?.find(station => station.name === name);
    if (!point) throw new Error(`north.json no longer has a '${name}' point`);
    return { x: point.x, y: point.y };
}

const REACH = mapReach(FIXTURE, marker(NORTH_DESCRIPTOR.spawns!['hub']));

/** The rows that draw a board — every one of them should seat somebody. */
const TABLES = NORTH_STATIONS.filter(station => station.table);

/** A table's seat, resolved over the map's own anchor. */
function seatOf(station: DistrictStationDef): { x: number; y: number; facing: string } {
    const seat = stationSitterPoint(station, marker(station.anchor));
    if (!seat) throw new Error(`station '${station.key}' seats nobody`);
    return seat;
}

describe('stationSitterPoint (the station → sitter derivation)', () => {
    const row: DistrictStationDef = {
        key: 'test-table',
        anchor: 'test-table',
        x: 0,
        y: 0,
        table: true,
        sitter: { npcId: '0065', npcName: 'Alakazam', dx: -24, dy: 8, facing: 'right' },
    };

    it('seats nobody at a station that declares no sitter', () => {
        const { sitter: _sitter, ...bare } = row;
        expect(stationSitterPoint(bare, { x: 100, y: 100 })).toBeNull();
    });

    it('offsets the LIVE point, not the row fallback', () => {
        // The whole reason the offsets live on the row: `north.json` ships
        // the table anchors, so the fallback `x`/`y` are only what a map that
        // lost its point falls back TO. A derivation that read them instead
        // would leave the chair behind the first time a table moved.
        expect(stationSitterPoint(row, { x: 592, y: 256 })).toEqual({
            x: 568,
            y: 264,
            facing: 'right',
        });
    });

    it('carries the facing through, so one place decides which way they look', () => {
        const facingUp = { ...row, sitter: { ...row.sitter!, facing: 'up' as const } };
        expect(stationSitterPoint(facingUp, { x: 0, y: 0 })?.facing).toBe('up');
    });
});

describe('the Play Yard tables are occupied (doc 26 §2)', () => {
    it('seats somebody at every board', () => {
        // The bug this file exists for, stated as data: a table with no
        // sitter is a table a player only ever sees empty.
        expect(TABLES.length).toBe(3);
        for (const station of TABLES) {
            expect(station.sitter, `'${station.key}' has nobody at it`).toBeDefined();
        }
    });

    it('stages the opening cutscene on the seats the rows declare', () => {
        // The agreement that keeps the scene and the yard the same tableau.
        for (const [key, cast] of Object.entries(YARD_OPENING_SEATS)) {
            const station = NORTH_STATIONS.find(row => row.key === key);
            expect(station?.sitter?.npcName, `the opening stages ${cast.species} at ${key}`).toBe(
                cast.species,
            );
        }
    });

    it('casts a species nobody else on this map wears', () => {
        // The owner's 2026-09-20 duplicate report ("some duplicate pokemon
        // share dialog that doesn't make sense") is why the memory table is
        // Chatot and not Concentration's own Wobbuffet: Wobbuffet keeps the
        // quiz tent, on screen at the same time at zoom 3.
        const worn = NORTH_STATIONS.flatMap(station => [
            ...(station.npcName ? [station.npcName] : []),
            ...(station.sitter ? [station.sitter.npcName] : []),
        ]);
        expect(new Set(worn).size).toBe(worn.length);
    });

    it('names a species the CDN actually has a sprite for', () => {
        // A padded id typed by hand is one digit from the Substitute "?"
        // doll sitting at a chess board.
        for (const { sitter } of TABLES) {
            const info = getPMDSpriteInfo(sitter!.npcName);
            expect(info.hasSprite, sitter!.npcName).toBe(true);
            expect(info.spriteId, sitter!.npcName).toBe(sitter!.npcId);
        }
    });

    it('is scenery, not a keeper: no npcId, no prompt of its own, no swap', () => {
        // `npcId` means counter — the walk-up prompt's owner, the
        // forgotten-tint pass, a chatter cast, and the reach spec's rule that
        // a keeper on walkable ground MUST be swappable. A sitter declaring
        // one would hand the player a second prompt at the same table and let
        // them shove Alakazam out of his chair.
        for (const station of TABLES) {
            expect(station.npcId, station.key).toBeUndefined();
            expect(station.cast, station.key).toBeUndefined();
            expect(station.swappable ?? false, station.key).toBe(false);
        }
    });
});

describe('where the chairs are (over the shipped map)', () => {
    it('puts the sitter beside its own board, never on it', () => {
        for (const station of TABLES) {
            const table = marker(station.anchor);
            const seat = seatOf(station);
            const distance = Math.hypot(seat.x - table.x, seat.y - table.y);
            // Off the board (a body drawn on the anchor hides the table it is
            // playing at), and close enough to read as sat at THIS one.
            expect(distance, `${station.key} seat`).toBeGreaterThan(8);
            expect(distance, `${station.key} seat`).toBeLessThanOrEqual(32);
        }
    });

    it('keeps every chair nearest to the table it belongs to', () => {
        // A seat that drifted into a neighbouring station's walk-up radius
        // would put a body where another prompt is — the doc 32 §1 knot,
        // rebuilt one sitter at a time.
        for (const station of TABLES) {
            const seat = seatOf(station);
            const own = Math.hypot(seat.x - marker(station.anchor).x, seat.y - marker(station.anchor).y);
            for (const other of NORTH_STATIONS) {
                if (other.key === station.key) continue;
                const point = marker(other.anchor);
                const distance = Math.hypot(seat.x - point.x, seat.y - point.y);
                expect(distance, `${station.key}'s chair vs ${other.key}`).toBeGreaterThan(own);
            }
        }
    });

    it('sits them on ground, not inside the scenery', () => {
        // The sitters carry no collider — `station-reach.ts` says so in its
        // own header, and nothing here gives them one — so this is about how
        // it LOOKS: a chair inside the hedge is a Pokémon growing out of a
        // bush. `standable` is the map's real collider geometry.
        for (const station of TABLES) {
            const seat = seatOf(station);
            expect(REACH.standable(seat), `${station.key} seat (${seat.x},${seat.y})`).toBe(true);
        }
    });

    it('does not sit two of them in each other', () => {
        const seats = TABLES.map(seatOf);
        for (let i = 0; i < seats.length; i++) {
            for (let j = i + 1; j < seats.length; j++) {
                const distance = Math.hypot(seats[i].x - seats[j].x, seats[i].y - seats[j].y);
                expect(distance).toBeGreaterThanOrEqual(BALANCE.ambientNpcSpacingPx);
            }
        }
    });

    it('leaves every table approachable from every side', () => {
        // The reach spec's bar for the tables themselves, re-asserted from
        // the sitters' side: seating somebody may not cost an octant, and it
        // does not, because nothing here is solid.
        for (const station of TABLES) {
            const { octants, closest } = REACH.approach(marker(station.anchor));
            expect(octants.length, station.key).toBe(8);
            expect(closest, station.key).toBeLessThan(STATION_RADIUS);
        }
    });
});
