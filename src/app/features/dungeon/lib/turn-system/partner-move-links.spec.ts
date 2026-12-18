import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter; the shared factory stubs the package
// with real emitter semantics (see `src/testing/phaser.mock.ts`).
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TurnEngine } from './turn-engine';
import { EntityGrid } from './entity-grid';
import { CombatResolver } from './combat-resolver';
import { createEntityStats } from './entity-stats-factory';
import type { PPTracker } from './pp-tracker';
import type { DungeonEntity, EntityAction } from './entity-types';
import { BALANCE } from '../../../../shared/config/balance.config';
import { LINK_BOX_ITEM_ID } from '../../../../shared/config/item-registry';
import { logText } from '../../../../../testing/log-text';

/**
 * Move links on EVERY party member (owner, 2026-12-06, the dec7 review):
 * "a link belongs to each Pokémon's moveset and survives leader/partner
 * swaps; partners can hold and use links (the partner AI treats a linked
 * chain as one action)".
 *
 * Before, the engine held one flag list, the leader's (`playerMoveLinks`),
 * so a partner could not hold a link at all and a swap handed the leader's
 * chain to nobody. These drive the engine's real entry points: the menu's
 * toggle and reorder with a partner's id, the entity sync the HUD reads,
 * and the partner's attack on its turn (`performLinkedEntityAttack`, the
 * branch `processEntity` runs for an attack). The grid holds no foe, so a
 * chain fires into thin air and the specs stay off the damage roll.
 */

function makeStore(linkBoxes = 0, off: Record<string, string[]> = {}) {
    let boxes = linkBoxes;
    return {
        belly: () => 100,
        currentWeather: () => null,
        inventory: () => (boxes > 0 ? [{ itemKey: LINK_BOX_ITEM_ID, count: boxes }] : []),
        linkBoxesLeft: () => boxes,
        removeFromInventory: vi.fn((itemKey: string, count = 1) => {
            if (itemKey !== LINK_BOX_ITEM_ID) return 0;
            const taken = Math.min(boxes, count);
            boxes -= taken;
            return taken;
        }),
        isAllyMoveOff: (id: string, move: string) => off[id]?.includes(move) === true,
        addMessage: vi.fn(),
        setWeather: vi.fn(),
        syncEntities: vi.fn(),
        setEndReason: vi.fn(),
        endDungeon: vi.fn(),
        turnNumber: () => 1,
        addDamageTrace: vi.fn(),
        allyTacticFor: () => 'together',
    };
}

function makeLeader(moves: string[]) {
    return {
        id: 'player',
        speciesName: 'Pikachu',
        pokemonId: '0025',
        position: { x: 1, y: 1 },
        direction: 'down' as const,
        stats: createEntityStats('Pikachu', 20),
        moves,
        isPlayer: true,
        isAlly: false,
        statuses: [],
        setConfusionRedirect: vi.fn(),
        lockInput: vi.fn(),
        getAttackHitDelayMs: () => 0,
        beginChainedAttack: vi.fn(),
        executeAction: () => Promise.resolve(),
        destroy: vi.fn(),
    };
}

/** A party partner (roster id = entity id), recording every swing it plays. */
function makePartner(id: string, moves: string[], extra: Partial<DungeonEntity> = {}) {
    const cast: string[] = [];
    const partner = {
        id,
        speciesName: 'Bulbasaur',
        pokemonId: '0001',
        position: { x: 3, y: 3 },
        direction: 'down' as const,
        stats: createEntityStats('Bulbasaur', 20),
        moves,
        isPlayer: false,
        isAlly: true,
        statuses: [],
        cast,
        getAttackHitDelayMs: () => 0,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction(action: EntityAction) {
            if (action.moveName) cast.push(action.moveName);
            return Promise.resolve();
        },
        destroy: vi.fn(),
        ...extra,
    };
    return partner;
}

const OPEN_FLOOR = { getTileAt: () => ({ type: 1 }) };

function harness(opts: {
    leader?: string[];
    partner?: string[];
    partnerId?: string;
    boxes?: number;
    off?: Record<string, string[]>;
    extra?: Partial<DungeonEntity>;
} = {}) {
    const store = makeStore(opts.boxes ?? 0, opts.off);
    const grid = new EntityGrid();
    const leader = makeLeader(opts.leader ?? ['Ember', 'Thunder Shock', 'Growl']);
    const partner = makePartner(
        opts.partnerId ?? 'roster-bulba',
        opts.partner ?? ['Vine Whip', 'Tackle', 'Growl'],
        opts.extra,
    );
    const engine = new TurnEngine(store as never, grid, OPEN_FLOOR as never, leader as never, {} as never);
    grid.add(partner as never);
    const internals = engine as never as {
        ppTracker: PPTracker;
        running: boolean;
        performLinkedEntityAttack(entity: DungeonEntity, action: EntityAction): Promise<void>;
        snapshotEntities(): { id: string; moveSlots?: { name: string; linkedToNext?: boolean }[] }[];
    };
    internals.ppTracker.initEntity(leader.id, leader.moves);
    internals.ppTracker.initEntity(partner.id, partner.moves);
    internals.running = true;
    return {
        engine,
        store,
        leader,
        partner,
        attack: (action: EntityAction) => internals.performLinkedEntityAttack(partner as never, action),
        slotsOf: (id: string) => internals.snapshotEntities().find(entity => entity.id === id)!.moveSlots!,
    };
}

describe('a partner holds links of its own', () => {
    it('links its own moves, spending a Link Box like the leader does', () => {
        const h = harness({ boxes: 1 });
        expect(h.engine.toggleMoveLink(0, h.partner.id)).toEqual([true, false]);
        expect(h.store.linkBoxesLeft()).toBe(0);
        expect(h.engine.getMoveLinks(h.partner.id)).toEqual([true, false]);
        // The leader's chain is a different Pokémon's and did not move
        expect(h.engine.getMoveLinks()).toEqual([false, false]);
        const said = h.store.addMessage.mock.calls.map(call => logText(call[0], call[1])).join(' ');
        expect(said).toContain('Vine Whip');
    });

    it('is refused without a box, and breaking its link is free', () => {
        const h = harness({ boxes: 0 });
        expect(h.engine.toggleMoveLink(0, h.partner.id)).toEqual([false, false]);
        h.engine.setMoveLinks(h.partner.id, [false, true]);
        expect(h.engine.toggleMoveLink(1, h.partner.id)).toEqual([false, false]);
        expect(h.store.removeFromInventory).toHaveBeenCalledTimes(1);
    });

    it('hands the HUD the partner chain on its own move slots', () => {
        const h = harness();
        h.engine.setMoveLinks(h.partner.id, [false, true]);
        expect(h.slotsOf(h.partner.id).map(slot => slot.linkedToNext === true)).toEqual([false, true, false]);
        expect(h.slotsOf(h.leader.id).map(slot => slot.linkedToNext === true)).toEqual([false, false, false]);
    });

    it('reorders the partner moves, PP and links together, the chain as one block', () => {
        const h = harness({ partner: ['Vine Whip', 'Tackle', 'Growl'] });
        h.engine.setMoveLinks(h.partner.id, [true, false]);
        expect(h.engine.moveMoveSlot(2, -1, h.partner.id)).toBe(0);
        expect(h.partner.moves).toEqual(['Growl', 'Vine Whip', 'Tackle']);
        expect(h.engine.getMoveLinks(h.partner.id)).toEqual([false, true]);
        expect(h.leader.moves).toEqual(['Ember', 'Thunder Shock', 'Growl']);
    });

    it('links two partner moves that are not neighbors, the second brought under the first', () => {
        const h = harness({ partner: ['Vine Whip', 'Tackle', 'Growl'], boxes: 1 });
        expect(h.engine.linkMoves(0, 2, h.partner.id)).toEqual({ firstAt: 0, secondAt: 1 });
        expect(h.partner.moves).toEqual(['Vine Whip', 'Growl', 'Tackle']);
        expect(h.engine.getMoveLinks(h.partner.id)).toEqual([true, false]);
        expect(h.store.linkBoxesLeft()).toBe(0);
        // The leader's moves are another Pokémon's and did not move.
        expect(h.leader.moves).toEqual(['Ember', 'Thunder Shock', 'Growl']);
        expect(h.engine.linkMoves(0, 2, 'escort-client')).toBeNull();
    });

    it('normalizes stored links against the moveset on every read', () => {
        const h = harness({ partner: ['Vine Whip', 'Tackle'] });
        // Stale flags from a longer moveset trim to the one gap there is
        h.engine.setMoveLinks(h.partner.id, [true, true, true]);
        expect(h.engine.getMoveLinks(h.partner.id)).toEqual([true]);
    });

    it('holds nothing for a body that is not a party member', () => {
        const h = harness({ partnerId: 'escort-client' });
        expect(h.engine.toggleMoveLink(0, 'escort-client')).toEqual([]);
        expect(h.engine.moveMoveSlot(0, 1, 'escort-client')).toBeNull();
        expect(h.engine.toggleMoveLink(0, 'no-such-body')).toEqual([]);
        expect(h.store.removeFromInventory).not.toHaveBeenCalled();
    });
});

describe('a partner fires its linked chain as one action', () => {
    it('casts the whole chain on its turn, each move taking the link accuracy tax', async () => {
        const h = harness();
        h.engine.setMoveLinks(h.partner.id, [true, true]);
        const seen: (number | undefined)[] = [];
        const spy = vi.spyOn(CombatResolver, 'strikes').mockImplementation(function* (_attacker, action) {
            seen.push(action.accuracyScale);
            yield () => [];
        });
        await h.attack({ type: 'attack', moveName: 'Vine Whip' });
        spy.mockRestore();

        expect(h.partner.cast).toEqual(['Vine Whip', 'Tackle', 'Growl']);
        expect(seen).toEqual(Array(3).fill(BALANCE.linkedMoveAccuracyScale));
        const said = h.store.addMessage.mock.calls.map(call => logText(call[0], call[1])).join(' ');
        expect(said).toContain('Vine Whip → Tackle → Growl');
    });

    it('fires from the chosen move forward, never backward', async () => {
        const h = harness();
        h.engine.setMoveLinks(h.partner.id, [true, true]);
        await h.attack({ type: 'attack', moveName: 'Tackle' });
        expect(h.partner.cast).toEqual(['Tackle', 'Growl']);
    });

    it('attacks exactly as before with no links: one move, no tax', async () => {
        const h = harness();
        const seen: (number | undefined)[] = [];
        const spy = vi.spyOn(CombatResolver, 'strikes').mockImplementation(function* (_attacker, action) {
            seen.push(action.accuracyScale);
            yield () => [];
        });
        await h.attack({ type: 'attack', moveName: 'Vine Whip' });
        spy.mockRestore();
        expect(h.partner.cast).toEqual(['Vine Whip']);
        expect(seen).toEqual([undefined]);
        expect(h.store.addMessage).not.toHaveBeenCalled();
    });

    it('skips a link the player switched off for it', async () => {
        const h = harness({ off: { 'roster-bulba': ['Tackle'] } });
        h.engine.setMoveLinks(h.partner.id, [true, true]);
        await h.attack({ type: 'attack', moveName: 'Vine Whip' });
        expect(h.partner.cast).toEqual(['Vine Whip', 'Growl']);
    });

    it('a Hail in the chain sets the weather once, when it is cast (#6988)', async () => {
        const h = harness({ partner: ['Tackle', 'Hail', 'Growl'] });
        h.engine.setMoveLinks(h.partner.id, [true, true]);
        const weatherAt: number[] = [];
        h.store.setWeather.mockImplementation(() => weatherAt.push(h.partner.cast.length));
        const spy = vi.spyOn(CombatResolver, 'strikes').mockImplementation(function* () {
            yield () => [];
        });
        await h.attack({ type: 'attack', moveName: 'Tackle' });
        spy.mockRestore();

        expect(h.partner.cast).toEqual(['Tackle', 'Hail', 'Growl']);
        expect(h.store.setWeather).toHaveBeenCalledExactlyOnceWith('hail', 10);
        // After the Hail link's swing, before Growl's.
        expect(weatherAt).toEqual([2]);
    });

    it('stops when the partner goes down mid-chain', async () => {
        const h = harness();
        h.engine.setMoveLinks(h.partner.id, [true, true]);
        const spy = vi.spyOn(CombatResolver, 'strikes').mockImplementation(function* () {
            h.partner.stats.hp = 0;
            yield () => [];
        });
        await h.attack({ type: 'attack', moveName: 'Vine Whip' });
        spy.mockRestore();
        expect(h.partner.cast).toEqual(['Vine Whip']);
    });

    it('never chains for a foe, whatever flags its id was given', async () => {
        const h = harness();
        const foe = makePartner('enemy-1', ['Vine Whip', 'Tackle'], { isAlly: false });
        h.engine.setMoveLinks(foe.id, [true]);
        const internals = h.engine as never as {
            performLinkedEntityAttack(entity: DungeonEntity, action: EntityAction): Promise<void>;
        };
        await internals.performLinkedEntityAttack(foe as never, { type: 'attack', moveName: 'Vine Whip' });
        expect(foe.cast).toEqual(['Vine Whip']);
    });
});
