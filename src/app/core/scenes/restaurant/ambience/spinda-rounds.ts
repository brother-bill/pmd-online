import type Phaser from 'phaser';
import { BALANCE } from '../../../../shared/config/balance.config';
import type { CellKind } from '../../../../shared/config/restaurant/blueprints';
import { chance, randInt } from '../../../../features/dungeon/lib/rng';
import { stageDirection } from '../../../../features/dungeon/lib/cutscene/cutscene-stage';
import type { Direction8 } from '../../../../features/dungeon/lib/dungeon-player/pmd-animation-driver';
import type { MapPoint } from '../../../../features/town/scenes/district/district-map';
import { sortMonByFeet } from '../../../../features/town/scenes/district/district-plumbing';
import type { RestaurantLayout } from '../restaurant-map';
import { ROOM_CELL_PX, cellCentre, lobbyWalkable } from '../restaurant-map';

/**
 * Spinda pottering about her café while nobody is cooking (owner
 * 2026-11-06: "Spinda moves around behind the counter").
 *
 * She keeps a round: her post in the dining room, where the café's walk-up
 * has always stood, and the spots in the kitchen beside an appliance (a
 * stove, a board, a crate, the sink …), where she stops a few seconds facing
 * it as if she were working it. Between two stops she walks the lobby's own
 * floor (`lobbyWalkable`), never a seat and never the doorway.
 *
 * The walk-up goes WITH her: the scene moves the station's live point
 * (`DistrictScene.stationPoints`, which the prompt, the keeper swap and
 * `__pmdTestApi.districtStations()` all read) as she walks, so wherever she
 * is, walking up to her talks to her. And she holds still — and stays put —
 * while the walker is within `playerNearPx`, while a dialog or cutscene owns
 * the room, and through a service (`home()` stands her back at her post
 * first, since the machine knows nothing of her and a chef must not walk
 * through her).
 */

const S = BALANCE.restaurant.ambience.spinda;
/** A walk cut short by `held` picks up again this long after she is free. */
const HELD_RESUME_MS = 1000;

/** What she stops beside in the kitchen: appliances, never a counter or a table (those face the dining room too). */
const WORK_KINDS: ReadonlySet<CellKind> = new Set<CellKind>([
    'crate',
    'stove',
    'board',
    'sink',
    'press',
    'rack',
    'bin',
    'stoveSlot',
    'boardSlot',
]);

/** 4-neighbour order, as the machine's BFS: up, right, down, left. */
const ORTHO: readonly (readonly [number, number])[] = [[0, -1], [1, 0], [0, 1], [-1, 0]];

/** The cell a world point stands in. */
export function cellAt(layout: Pick<RestaurantLayout, 'w'>, point: MapPoint): number {
    return Math.floor(point.y / ROOM_CELL_PX) * layout.w + Math.floor(point.x / ROOM_CELL_PX);
}

/** Where Spinda may stand: lobby floor, off the seats (the customers') and out of the doorway. */
export function spindaWalkable(layout: RestaurantLayout, c: number): boolean {
    return c !== layout.door && layout.kinds[c] !== 'seat' && lobbyWalkable(layout, c);
}

/** The appliance beside a kitchen spot (first in neighbour order), or -1. */
function workBeside(layout: RestaurantLayout, c: number): number {
    const x = c % layout.w;
    const y = Math.floor(c / layout.w);
    for (const [dx, dy] of ORTHO) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= layout.w || ny >= layout.h) continue;
        if (WORK_KINDS.has(layout.kinds[ny * layout.w + nx])) return ny * layout.w + nx;
    }
    return -1;
}

/**
 * Shortest walk from `from` to `to` over Spinda's floor, excluding `from`;
 * null when there is none. Breadth-first in a fixed neighbour order.
 */
export function spindaRoute(layout: RestaurantLayout, from: number, to: number): number[] | null {
    const prev = new Map<number, number>([[from, -1]]);
    const queue = [from];
    for (let head = 0; head < queue.length; head++) {
        const at = queue[head];
        if (at === to) break;
        const x = at % layout.w;
        const y = Math.floor(at / layout.w);
        for (const [dx, dy] of ORTHO) {
            const nx = x + dx;
            const ny = y + dy;
            if (nx < 0 || ny < 0 || nx >= layout.w || ny >= layout.h) continue;
            const next = ny * layout.w + nx;
            if (prev.has(next) || !spindaWalkable(layout, next)) continue;
            prev.set(next, at);
            queue.push(next);
        }
    }
    if (!prev.has(to)) return null;
    const path: number[] = [];
    for (let at = to; at !== from; at = prev.get(at)!) path.push(at);
    return path.reverse();
}

/** One stop on her round: a cell, and the way she faces while she is there. */
export interface SpindaSpot {
    cell: number;
    facing: Direction8;
}

/**
 * Her round, post first: the post, then every chef-floor cell beside an
 * appliance that she can walk to from it, that stands a walk-up radius clear
 * of the arrival spawn (walking in never opens her prompt, as at her post)
 * and of the room's other two walk-ups (her prompt never competes with theirs).
 */
export function spindaSpots(layout: RestaurantLayout): SpindaSpot[] {
    const post = cellAt(layout, layout.anchors.spinda);
    const radius = BALANCE.walkUpPromptRadiusPx;
    const clear = (c: number) => {
        const at = cellCentre(layout.w, c);
        return [layout.spawn, layout.anchors['chef-table'], layout.anchors.records].every(
            p => Math.hypot(p.x - at.x, p.y - at.y) >= radius,
        );
    };
    const spots: SpindaSpot[] = [{ cell: post, facing: 'down' }];
    layout.kinds.forEach((kind, c) => {
        if (kind !== 'floor' || c === post || !spindaWalkable(layout, c) || !clear(c)) return;
        const work = workBeside(layout, c);
        if (work < 0 || spindaRoute(layout, post, c) === null) return;
        const from = cellCentre(layout.w, c);
        const to = cellCentre(layout.w, work);
        spots.push({ cell: c, facing: stageDirection(to.x - from.x, to.y - from.y) });
    });
    return spots;
}

/** Where she goes next from `current` (an index into `spots`): home now and then, otherwise somewhere in the kitchen. */
export function nextSpot(spots: readonly SpindaSpot[], current: number, rng: () => number): number {
    if (spots.length < 2) return 0;
    if (current !== 0 && chance(S.homeChance, rng)) return 0;
    let next = 1 + randInt(spots.length - 1, rng);
    // Never "walk" to where she already stands.
    if (next === current) next = next + 1 < spots.length ? next + 1 : 1;
    return next;
}

/** The scene's half: her body, the station point the walk-up reads, and whether she must hold still. */
export interface SpindaHost {
    body(): {
        sprite: Phaser.GameObjects.Sprite;
        shadow: Phaser.GameObjects.Sprite;
        driver?: { playWalk(direction: Direction8): void; setIdle(direction: Direction8): void };
    } | null;
    /** Re-anchor the walk-up (`stationPoints`) to where she now stands. */
    moveStation(point: MapPoint): void;
    /** The walker is near, a dialog or cutscene owns the room, a keeper swap is under way … */
    held(): boolean;
}

export class SpindaRounds {
    private readonly spots: SpindaSpot[];
    /** The spot she is at, or walking to. */
    private spot = 0;
    /** Waypoints still to walk, world px, next first. */
    private legs: MapPoint[] = [];
    /** Ms left at the current stop. */
    private restMs: number;
    private facing: Direction8 = 'down';
    private walking = false;

    constructor(
        private readonly layout: RestaurantLayout,
        private readonly host: SpindaHost,
        private readonly rng: () => number,
    ) {
        this.spots = spindaSpots(layout);
        this.restMs = this.restFor(0);
    }

    /** Once a frame, `dtMs` since the last. */
    update(dtMs: number): void {
        const body = this.host.body();
        if (!body) return;
        if (this.host.held()) {
            if (this.legs.length > 0) {
                // Stopped mid-walk: she picks her way again from wherever
                // she ends up (a keeper swap may move her) once she is free.
                this.legs = [];
                this.restMs = HELD_RESUME_MS;
            }
            this.stand(body);
            return;
        }
        if (this.legs.length === 0) {
            this.restMs -= dtMs;
            if (this.restMs > 0) return;
            this.plan(body.sprite);
            if (this.legs.length === 0) return;
        }
        this.walk(body, (S.strollPxPerSecond * Math.min(dtMs, 100)) / 1000);
    }

    /** Back at her post at once, still: a service is starting, or ended with her somewhere odd. */
    home(): void {
        const body = this.host.body();
        const post = cellCentre(this.layout.w, this.spots[0].cell);
        this.legs = [];
        this.spot = 0;
        this.restMs = this.restFor(0);
        this.facing = 'down';
        if (!body) return;
        body.sprite.setPosition(post.x, post.y);
        body.shadow.setPosition(post.x, post.y);
        sortMonByFeet(body.sprite, body.shadow);
        this.walking = true;
        this.stand(body);
        this.host.moveStation(post);
    }

    /** The next stop, and the cells to it from wherever she stands (a keeper swap may have moved her). */
    private plan(sprite: { x: number; y: number }): void {
        const next = nextSpot(this.spots, this.spot, this.rng);
        const here = cellAt(this.layout, sprite);
        const from = spindaWalkable(this.layout, here) ? here : this.spots[this.spot].cell;
        const route = spindaRoute(this.layout, from, this.spots[next].cell);
        this.restMs = this.restFor(next);
        if (!route) return;
        this.spot = next;
        // Onto her own cell's centre first: a swap leaves her off the grid.
        this.legs = [from, ...route].map(c => cellCentre(this.layout.w, c));
    }

    private walk(body: NonNullable<ReturnType<SpindaHost['body']>>, budget: number): void {
        const { sprite, shadow } = body;
        let x = sprite.x;
        let y = sprite.y;
        while (budget > 0 && this.legs.length > 0) {
            const to = this.legs[0];
            const dx = to.x - x;
            const dy = to.y - y;
            const dist = Math.hypot(dx, dy);
            if (dist <= budget) {
                x = to.x;
                y = to.y;
                budget -= dist;
                this.legs.shift();
            } else {
                x += (dx / dist) * budget;
                y += (dy / dist) * budget;
                budget = 0;
            }
            if (dist > 0) {
                const facing = stageDirection(dx, dy);
                if (facing !== this.facing || !this.walking) body.driver?.playWalk(facing);
                this.facing = facing;
                this.walking = true;
            }
        }
        sprite.setPosition(x, y);
        shadow.setPosition(x, y);
        sortMonByFeet(sprite, shadow);
        this.host.moveStation({ x, y });
        if (this.legs.length === 0) {
            // Arrived: face the work (or the room, at her post) and stand.
            this.facing = this.spots[this.spot].facing;
            this.stand(body);
        }
    }

    private stand(body: NonNullable<ReturnType<SpindaHost['body']>>): void {
        if (!this.walking) return;
        this.walking = false;
        body.driver?.setIdle(this.facing);
    }

    private restFor(spot: number): number {
        const [lo, hi] = spot === 0 ? S.postSeconds : S.restSeconds;
        return (lo + (hi - lo) * this.rng()) * 1000;
    }
}
