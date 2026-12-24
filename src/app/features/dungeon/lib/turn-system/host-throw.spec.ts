import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter; the shared factory stubs the package.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { mulberry32 } from '@singularity/pmd-contracts';
import { ItemUseHandler, thrownItemRestingAt, type HostThrowSettlement } from './item-use-handler';
import { resolvePartyThrow } from './party-strike-resolver';
import { applyCombatSheet, RemotePeerEntity } from './remote-peer-entity';
import { StatusEngine } from './status-engine';
import { toLogLine, type LogLine, type LogParams } from '../../../../shared/lib/log-line/log-line';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import type { GridPosition } from '../../../../shared/types/grid';
import type { DungeonTurnStore } from './dungeon-turn.store';
import { gameplayRng, randInt, seedGameplayRng } from '../../../../shared/lib/util/rng';
import { ITEM_THROW_LAUNCH_MS, itemThrowFlightMs } from '../item-throw-animation';
import { FloorHost, type HostThrowOutcome } from '../../../multiplayer/lib/floor-host';
import { applyEvent, initialFloorState, upsertPeer, type FloorSimState } from '../../../multiplayer/lib/floor-state';
import { parseFloorEvent, parseFloorIntent } from '../../../multiplayer/lib/parse';
import type { CombatSheet, FloorEventBody, FloorIntent } from '../../../multiplayer/lib/protocol';

/**
 * Doc 55 ticket 8, the engine and host half: a teammate's thrown item is
 * resolved ONCE, on the floor host, from the thrower's `CombatSheet`, on the
 * action's own RNG stream — and ordered as one `itemUsed` (`action: 'throw'`)
 * with its flight, its hits and their timing. The scene half (every screen
 * drawing that one outcome) is `features/dungeon/scenes/peer-throw.spec.ts`.
 */

const FLOOR_SEED = 4242;
const SEQ = 11;

/** A wild Pokémon standing on the host's board. */
function enemy(id: string, x: number, y: number, hp = 30): DungeonEntity {
    return {
        id,
        speciesName: 'Wingull',
        pokemonId: '0278',
        position: { x, y },
        direction: 'left',
        stats: {
            hp, maxHp: 30, atk: 10, def: 10, spAtk: 10, spDef: 10, speed: 10, level: 7,
            types: ['Water', 'Flying'],
            statStages: { atk: 10, def: 10, spAtk: 10, spDef: 10, speed: 10, accuracy: 10, evasion: 10 },
            travelSpeed: 1,
        },
        moves: ['Growl'],
        isPlayer: false,
        isAlly: false,
        isBoss: false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
    } as DungeonEntity;
}

/**
 * The floor host's engine, as far as a throw reads it: an open 20×10 floor,
 * the bodies on it, and a warp that draws its tile from the CURRENT stream
 * (as `TurnEngine.warpEntity` does) and announces the move the way the real
 * one does, through `this.onEnemyActed`.
 */
class HostBoard {
    readonly lines: LogLine[] = [];
    readonly announced = vi.fn();
    onEnemyActed?: (entity: DungeonEntity) => void = this.announced;
    constructor(readonly bodies: DungeonEntity[]) {}
    isWalkable(pos: GridPosition): boolean {
        return pos.x >= 0 && pos.x < 20 && pos.y >= 0 && pos.y < 10;
    }
    getEntityAt(pos: GridPosition): DungeonEntity | undefined {
        return this.bodies.find(b => b.position.x === pos.x && b.position.y === pos.y && b.stats.hp > 0);
    }
    getAllEnemies(): DungeonEntity[] {
        return this.bodies.filter(b => !b.isPlayer && !b.isAlly && b.stats.hp > 0);
    }
    addMessage(key: string | LogLine, params?: LogParams): void {
        this.lines.push(toLogLine(key, params));
    }
    warpEntity(entity: DungeonEntity): boolean {
        entity.position = { x: 10 + randInt(8), y: 1 + randInt(8) };
        this.onEnemyActed?.(entity);
        return true;
    }
    getEntitiesById(id: string): DungeonEntity | undefined {
        return this.bodies.find(b => b.id === id);
    }
}

function store(keys: string[] = []) {
    const inventory = keys.map(itemKey => ({ itemKey, count: 1 }));
    return {
        inventory: () => inventory,
        downedTeammates: () => [],
        removeFromInventory: (key: string) => {
            const entry = inventory.find(i => i.itemKey === key);
            if (entry) entry.count -= 1;
        },
        addToInventory: (key: string) => {
            const entry = inventory.find(i => i.itemKey === key);
            if (entry) entry.count += 1;
            else inventory.push({ itemKey: key, count: 1 });
            return true;
        },
    } as unknown as DungeonTurnStore & { inventory(): { itemKey: string; count: number }[] };
}

/** The thrower's sheet, as `combatSheetOf` sends it. */
function sheet(extra: Partial<CombatSheet> = {}): CombatSheet {
    return { species: 'Groudon', level: 5, hp: 40, maxHp: 40, iqSkills: [], statuses: [], ...extra };
}

/**
 * One host-side resolution of a throw from (2,5) facing right at a Wingull
 * on (4,5): a fresh board each time, so two calls are two separate hosts.
 */
function resolveOnHost(
    itemKey: string, thrown: CombatSheet, seq = SEQ, hp = 30, prepare?: (target: DungeonEntity) => void,
) {
    const target = enemy('enemy-1', 4, 5, hp);
    prepare?.(target);
    const board = new HostBoard([target]);
    const handler = new ItemUseHandler(store(), undefined, new StatusEngine());
    const mirror = new RemotePeerEntity('thrower', 'Groudon', 5, { x: 2, y: 5 });
    applyCombatSheet(mirror, thrown);
    mirror.direction = 'right';
    const resolution = resolvePartyThrow(
        handler, board as unknown as TurnEngineContext, mirror, itemKey, { floorSeed: FLOOR_SEED, seq },
    );
    return { resolution, target, board };
}

describe('host-resolved throws: the resolution (doc 55 ticket 8)', () => {
    it("takes the thrower's damage from its sheet, not from whoever resolves it", () => {
        const plain = resolveOnHost('blast_seed', sheet()).resolution;
        const pitcher = resolveOnHost('blast_seed', sheet({ iqSkills: ['Power Pitcher'] })).resolution;
        expect(plain.hits).toEqual([{ targetEnemyId: 'enemy-1', damage: 40, hpAfter: 0, fainted: true }]);
        // Power Pitcher rides the SHEET: 40 × 1.5. The same throw, the same
        // board — only what the thrower said about its body differs.
        expect(pitcher.hits[0]).toMatchObject({ targetEnemyId: 'enemy-1', damage: 60 });
        expect(plain.defeats).toEqual(['enemy-1']);
        expect(plain.log.map(line => line.key)).toEqual([
            'dungeon.log.item.threw',
            'dungeon.log.combat.took-damage-plain',
            'dungeon.log.combat.fainted',
        ]);
    });

    it("grows a Pierce Band holder's throw by the level and item on its sheet, the same on every host", () => {
        const holder = sheet({ level: 70, heldItem: 'pierce_band' });
        const once = resolveOnHost('golden_thorn', holder, SEQ, 100).resolution;
        expect(once.hits).toEqual([{ targetEnemyId: 'enemy-1', damage: 53, hpAfter: 47 }]);
        expect(resolveOnHost('golden_thorn', holder, SEQ, 100).resolution).toEqual(once);
        // A teammate without the band throws what it always threw.
        expect(resolveOnHost('golden_thorn', sheet({ level: 70 }), SEQ, 100).resolution.hits[0]!.damage).toBe(35);
    });

    it('leaves a survivor standing with the HP the host gave it, and the flight that reached it', () => {
        const { resolution, target } = resolveOnHost('gravelerock', sheet(), SEQ, 30);
        expect(resolution.hits).toEqual([{ targetEnemyId: 'enemy-1', damage: 10, hpAfter: 20 }]);
        expect(target.stats.hp).toBe(20);
        expect(resolution.defeats).toEqual([]);
        expect(resolution.flight).toEqual({
            from: { x: 2, y: 5 },
            to: { x: 4, y: 5 },
            pierce: false,
            impactMs: Math.round(itemThrowFlightMs({ x: 2, y: 5 }, { x: 4, y: 5 })),
        });
    });

    it("resolves a status throw on the action's own stream — identically on resend, gameplay RNG untouched", () => {
        seedGameplayRng(777);
        const once = resolveOnHost('sleep_seed', sheet());
        const again = resolveOnHost('sleep_seed', sheet());
        expect(once.resolution.hits[0]).toMatchObject({ targetEnemyId: 'enemy-1', damage: 0, status: ['sleep'] });
        expect(again.resolution).toEqual(once.resolution);
        expect(again.target.statuses).toEqual(once.target.statuses);
        expect(gameplayRng()).toBe(mulberry32(777)());
    });

    it('carries a warp as the hit’s displacement, and never announces it ahead of the throw', () => {
        const once = resolveOnHost('warp_seed', sheet());
        const again = resolveOnHost('warp_seed', sheet());
        const [hit] = once.resolution.hits;
        expect(hit.displacement?.from).toEqual({ x: 4, y: 5 });
        expect(hit.displacement?.to).toEqual(once.target.position);
        expect(hit.displacement?.to).not.toEqual({ x: 4, y: 5 });
        // One tile, whoever resolves it: it is the action's stream that drew it.
        expect(again.resolution.hits[0].displacement).toEqual(hit.displacement);
        // A different action draws on a different stream.
        const other = resolveOnHost('warp_seed', sheet(), SEQ + 1).resolution.hits[0];
        expect(other.displacement).toBeDefined();
        expect(once.board.announced).not.toHaveBeenCalled();
    });

    it('says which statuses a thrown cure took off the enemy', () => {
        const { resolution, target } = resolveOnHost('lum_berry', sheet(), SEQ, 30, body => {
            body.statuses = [{ type: 'sleep', turnsLeft: 3 }, { type: 'poison', turnsLeft: -1 }];
        });
        // …and the guard it left there (doc 07 §6).
        expect(target.statuses?.map(status => status.type)).toEqual(['lumGuard']);
        expect(resolution.hits).toEqual([{ targetEnemyId: 'enemy-1', damage: 0, status: ['lumGuard'], cured: ['sleep', 'poison'], hpAfter: 30 }]);
    });

    it('names only what a narrow cure took off, and nothing for a cure that found nothing', () => {
        const pecha = resolveOnHost('pecha_berry', sheet(), SEQ, 30, body => {
            body.statuses = [{ type: 'sleep', turnsLeft: 3 }, { type: 'poison', turnsLeft: -1 }];
        });
        expect(pecha.resolution.hits[0].cured).toEqual(['poison']);
        expect(pecha.target.statuses?.map(status => status.type)).toEqual(['sleep', 'poisonGuard']);
        const clean = resolveOnHost('lum_berry', sheet()).resolution.hits[0];
        expect('cured' in clean).toBe(false);
    });

    it('carries the level a thrown Doom Seed left the enemy at', () => {
        const { resolution, target } = resolveOnHost('doom_seed', sheet());
        expect(target.stats.level).toBe(6);
        expect(resolution.hits).toEqual([{ targetEnemyId: 'enemy-1', damage: 0, levelAfter: 6, hpAfter: 30 }]);
        expect(resolution.log.map(line => line.key)).toContain('dungeon.log.item.level-down');
        // A level that did not move sends nothing.
        const floor = resolveOnHost('doom_seed', sheet(), SEQ, 30, body => (body.stats.level = 1)).resolution;
        expect('levelAfter' in floor.hits[0]).toBe(false);
    });

    it('lands a throw that met nothing on the host’s board where it comes to rest, and hits nobody', () => {
        const board = new HostBoard([]);
        const handler = new ItemUseHandler(store(), undefined, new StatusEngine(), {
            getTileStateAt: () => undefined,
            setItemAt: vi.fn(),
        });
        const mirror = new RemotePeerEntity('thrower', 'Groudon', 5, { x: 2, y: 5 });
        mirror.direction = 'right';
        const resolution = resolvePartyThrow(
            handler, board as unknown as TurnEngineContext, mirror, 'gravelerock', { floorSeed: FLOOR_SEED, seq: SEQ },
        );
        expect(resolution.hits).toEqual([]);
        expect(resolution.flight.to).toEqual({ x: 7, y: 5 });
        // The host puts nothing down: the thrower does, from the outcome.
        expect(thrownItemRestingAt({ ...resolution })).toEqual({ x: 7, y: 5 });
    });

    it('skips a player-side body on the line — its owner’s, and the thrower reaches it', () => {
        const teammate = new RemotePeerEntity('mate', 'Pikachu', 5, { x: 3, y: 5 });
        const target = enemy('enemy-1', 5, 5);
        const board = new HostBoard([teammate, target]);
        const handler = new ItemUseHandler(store(), undefined, new StatusEngine());
        const mirror = new RemotePeerEntity('thrower', 'Groudon', 5, { x: 2, y: 5 });
        mirror.direction = 'right';
        const resolution = resolvePartyThrow(
            handler, board as unknown as TurnEngineContext, mirror, 'iron_thorn', { floorSeed: FLOOR_SEED, seq: SEQ },
        );
        expect(resolution.hits.map(hit => hit.targetEnemyId)).toEqual(['enemy-1']);
        expect(teammate.stats.hp).toBe(teammate.stats.maxHp);
    });
});

describe('host-resolved throws: the host orders one outcome', () => {
    const throwIntent = (extra: Partial<Extract<FloorIntent, { kind: 'throwItem' }>> = {}) => ({
        kind: 'throwItem' as const,
        direction: 'right',
        itemKey: 'blast_seed',
        spd: 1,
        sheet: sheet(),
        hitDelayMs: ITEM_THROW_LAUNCH_MS,
        animMs: ITEM_THROW_LAUNCH_MS,
        ...extra,
    });
    const floor = () => upsertPeer(upsertPeer(initialFloorState(1, 'host'), 'host', { x: 0, y: 0 }, 0), 'thrower', { x: 2, y: 5 }, 0);
    const outcomeOf = (itemKey: string): HostThrowOutcome => {
        const { resolution } = resolveOnHost(itemKey, sheet());
        return { direction: 'right', at: { x: 2, y: 5 }, ...resolution };
    };

    it('is one itemUsed with its flight and timing, then the KO, and parses on every client', () => {
        const host = new FloorHost(1);
        const outcome = outcomeOf('blast_seed');
        const events = host.throwItem({ ...floor(), combat: 'host' }, 'thrower', SEQ, throwIntent(), () => outcome);
        const kinds = events.map(event => event.body.kind);
        expect(kinds.slice(0, 2)).toEqual(['itemUsed', 'enemyDefeated']);
        const used = events[0].body as Extract<FloorEventBody, { kind: 'itemUsed' }>;
        expect(used).toMatchObject({
            action: 'throw',
            peerId: 'thrower',
            seq: SEQ,
            direction: 'right',
            at: { x: 2, y: 5 },
            flight: outcome.flight,
            hits: outcome.hits,
            hitDelayMs: ITEM_THROW_LAUNCH_MS,
            impactMs: ITEM_THROW_LAUNCH_MS + outcome.flight.impactMs!,
        });
        for (const event of events) expect(parseFloorEvent(event)).not.toBeNull();
        // The intent the thrower sends parses back with its sheet.
        expect(parseFloorIntent(throwIntent())).toMatchObject({ kind: 'throwItem', sheet: sheet() });
    });

    it('orders a cure and a level drop on the hit, and every client parses them back', () => {
        for (const itemKey of ['lum_berry', 'doom_seed']) {
            const { resolution } = resolveOnHost(itemKey, sheet(), SEQ, 30, body => {
                body.statuses = [{ type: 'paralysis', turnsLeft: 4 }];
            });
            const events = new FloorHost(1).throwItem(
                { ...floor(), combat: 'host' }, 'thrower', SEQ, throwIntent({ itemKey }),
                () => ({ direction: 'right', at: { x: 2, y: 5 }, ...resolution }),
            );
            const used = parseFloorEvent(JSON.parse(JSON.stringify(events[0])))!.body;
            expect(used.kind).toBe('itemUsed');
            const [hit] = used.kind === 'itemUsed' ? used.hits ?? [] : [];
            expect(hit, itemKey).toEqual(
                itemKey === 'lum_berry'
                    ? { targetEnemyId: 'enemy-1', damage: 0, status: ['lumGuard'], cured: ['paralysis'], hpAfter: 30 }
                    : { targetEnemyId: 'enemy-1', damage: 0, levelAfter: 6, hpAfter: 30 },
            );
        }
    });

    it('refuses before resolving a thrower with no body on this floor', () => {
        const host = new FloorHost(1);
        const resolve = vi.fn(() => outcomeOf('blast_seed'));
        const missing = host.throwItem({ ...floor(), combat: 'host' }, 'stranger', SEQ, throwIntent(), resolve);
        expect(missing.map(event => event.body)).toEqual([
            { kind: 'strikeRefused', peerId: 'stranger', seq: SEQ, reason: 'sheet' },
        ]);
        expect(resolve).not.toHaveBeenCalled();
    });

    it('keeps an older peer’s sheet-less throw on the legacy flight', () => {
        const host = new FloorHost(1);
        const { sheet: _sheet, ...legacy } = throwIntent();
        const events = host.validate({ ...floor(), combat: 'host' }, 'thrower', legacy);
        expect(events.map(event => event.body.kind).slice(0, 2)).toEqual(['peerThrew', 'peerWaited']);
    });

    it('moves the shared copy of a warped enemy with its hit', () => {
        const host = new FloorHost(1);
        const outcome = outcomeOf('warp_seed');
        const start: FloorSimState = {
            ...floor(),
            combat: 'host',
            enemies: { 'enemy-1': { pos: { x: 4, y: 5 }, dir: 'left', hp: 30, species: 'Wingull', level: 7, shiny: false } },
        };
        let state = start;
        for (const event of host.throwItem(start, 'thrower', SEQ, throwIntent({ itemKey: 'warp_seed' }), () => outcome)) {
            state = applyEvent(state, event);
        }
        expect(state.enemies?.['enemy-1']?.pos).toEqual(outcome.hits[0].displacement?.to);
        expect(state.enemies?.['enemy-1']?.hp).toBe(outcome.hits[0].hpAfter);
    });
});

describe('host-resolved throws: the thrower’s own half', () => {
    function thrower(keys = ['blast_seed']) {
        const bag = store(keys);
        const target = enemy('enemy-1', 4, 5);
        const board = new HostBoard([target]);
        const handler = new ItemUseHandler(bag, undefined, new StatusEngine());
        const me = { ...enemy('player', 2, 5), isPlayer: true, direction: 'right' as const, speciesName: 'Groudon' };
        return { bag, target, board, handler, me };
    }

    it('spends the item at decision, rolls nothing, and waits for the host’s outcome', async () => {
        const { bag, target, board, handler, me } = thrower();
        let settle!: (settled: HostThrowSettlement) => void;
        const send = vi.fn(() => {
            expect(bag.inventory()[0].count).toBe(0);
            return { settled: new Promise<HostThrowSettlement>(resolve => (settle = resolve)) };
        });
        handler.partyItemsEnabled = () => true;
        handler.sendThrow = send;
        const done = handler.throwItem('blast_seed', me, board as unknown as TurnEngineContext);
        await Promise.resolve();
        expect(send).toHaveBeenCalledWith(expect.objectContaining({
            itemKey: 'blast_seed', direction: 'right', hitDelayMs: ITEM_THROW_LAUNCH_MS,
        }));
        expect(target.stats.hp).toBe(30);
        settle('drawn');
        expect(await done).toBe(true);
        expect(board.lines).toEqual([]);
        expect(bag.inventory()[0].count).toBe(0);
    });

    it('gets the item back when the host refuses, and says so once; not when the host goes quiet', async () => {
        for (const [answer, left, lines] of [
            ['refused', 1, ['dungeon.log.party.throw-lost', 'dungeon.log.mp.refunded']],
            ['lost', 0, ['dungeon.log.party.throw-lost']],
        ] as const) {
            const { bag, board, handler, me } = thrower();
            handler.partyItemsEnabled = () => true;
            handler.sendThrow = () => ({ settled: Promise.resolve(answer) });
            await handler.throwItem('blast_seed', me, board as unknown as TurnEngineContext);
            expect(bag.inventory()[0].count, answer).toBe(left);
            expect(board.lines.map(line => line.key), answer).toEqual(lines);
        }
    });

    it('a throw that could not be sent comes back the same way (#6482)', async () => {
        const { bag, board, handler, me } = thrower();
        handler.partyItemsEnabled = () => true;
        handler.sendThrow = () => null;
        await handler.throwItem('blast_seed', me, board as unknown as TurnEngineContext);
        expect(bag.inventory()[0].count).toBe(1);
        expect(board.lines.map(line => line.key)).toEqual([
            'dungeon.log.party.throw-lost',
            'dungeon.log.mp.refunded',
        ]);
        expect(board.lines[1].params).toEqual({ item: 'Blast Seed' });
    });

    it('a refused throw a full bag cannot take back says it is lost, and adds nothing', async () => {
        for (const send of [() => ({ settled: Promise.resolve<HostThrowSettlement>('refused') }), () => null]) {
            const { bag, board, handler, me } = thrower();
            const added = vi.fn(() => false);
            Object.assign(bag, { addToInventory: added });
            handler.partyItemsEnabled = () => true;
            handler.sendThrow = send;
            await handler.throwItem('blast_seed', me, board as unknown as TurnEngineContext);
            expect(added).toHaveBeenCalledOnce();
            expect(bag.inventory()[0].count).toBe(0);
            expect(board.lines.map(line => line.key)).toEqual([
                'dungeon.log.party.throw-lost',
                'dungeon.log.mp.refund-full',
            ]);
        }
    });

    it('a confused throw sends the host the direction it really flew', async () => {
        // Facing left, at nothing; the roll turns it right, at the Wingull.
        const { board, handler, me } = thrower();
        const facingAway: DungeonEntity = { ...me, direction: 'left' };
        const send = vi.fn(() => ({ settled: Promise.resolve<HostThrowSettlement>('drawn') }));
        handler.partyItemsEnabled = () => true;
        handler.sendThrow = send;
        const context = Object.assign(board, { confusedThrowDirection: () => 'right' as const });
        await handler.throwItem('blast_seed', facingAway, context as unknown as TurnEngineContext);
        expect(send).toHaveBeenCalledWith(expect.objectContaining({ itemKey: 'blast_seed', direction: 'right' }));
    });

    it("the host resolves an immobilized teammate's throw like anyone's", () => {
        const free = resolveOnHost('blast_seed', sheet()).resolution;
        const held = resolveOnHost('blast_seed', sheet({ statuses: ['immobilized'] })).resolution;
        expect(held.hits).toEqual(free.hits);
        expect(held.hits).toHaveLength(1);
    });

    it('throws locally, as it always has, under an older host', async () => {
        const { target, board, handler, me } = thrower();
        handler.partyItemsEnabled = () => false;
        handler.sendThrow = vi.fn();
        await handler.throwItem('blast_seed', me, board as unknown as TurnEngineContext & { defeatEntity(): Promise<void> });
        expect(handler.sendThrow).not.toHaveBeenCalled();
        expect(target.stats.hp).toBe(0);
    });
});
