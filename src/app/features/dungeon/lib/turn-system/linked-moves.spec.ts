import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed — from the ONE shared factory, which has
// real emitter semantics. Never re-inline a stub emitter here; see
// `src/testing/phaser.mock.ts` for why an inert one is dangerous.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TurnEngine } from './turn-engine';
import { EntityGrid } from './entity-grid';
import { CombatResolver } from './combat-resolver';
import { createEntityStats } from './entity-stats-factory';
import type { PPTracker } from './pp-tracker';
import type { EntityAction } from './entity-types';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { BALANCE } from '../../../../shared/config/balance.config';
import { LINK_BOX_ITEM_ID } from '../../../../shared/config/item-registry';
import { logText } from '../../../../../testing/log-text';

/**
 * Linked moves in the turn engine (doc 30 §1.6).
 *
 * The chain is driven through the engine's real player-attack path — the
 * same `executeAttackStrike` a single cast uses — so what these assert is
 * the behaviour a player gets: every move in the chain pays its own PP, in
 * order, on one turn; a caster who goes down mid-chain stops there; and the
 * accuracy tax rides the cast rather than being applied twice or forgotten.
 *
 * The grid is deliberately EMPTY. A chain firing into thin air still spends
 * exactly what a chain spends, and it keeps the test off the damage roll —
 * the combat golden already owns that, and a spec that fought a real enemy
 * here would be asserting the RNG stream by accident.
 */

interface Harness {
    engine: TurnEngine;
    adapter: ReturnType<typeof makeAdapter>;
    store: ReturnType<typeof makeStore>;
    pp: PPTracker;
    /** Run the private chain driver the player-attack branch calls. */
    cast(action: EntityAction): Promise<void>;
    /** Remaining PP for a slot. */
    ppOf(move: string): number;
}

/**
 * `linkBoxes` is the bag the Link Box tests spend from (owner 2026-09-22):
 * `removeFromInventory` really takes them, so "the second link costs a second
 * box" is asserted against a bag that can run out rather than a call count.
 */
function makeStore(linkBoxes = 0) {
    let boxes = linkBoxes;
    return {
        belly: () => 100,
        currentWeather: () => null,
        inventory: () => (boxes > 0 ? [{ itemKey: LINK_BOX_ITEM_ID, count: boxes }] : []),
        /** How many Link Boxes are left — the spec's window on the bag. */
        linkBoxesLeft: () => boxes,
        removeFromInventory: vi.fn((itemKey: string, count = 1) => {
            if (itemKey !== LINK_BOX_ITEM_ID) return 0;
            const taken = Math.min(boxes, count);
            boxes -= taken;
            return taken;
        }),
        addMessage: vi.fn(),
        syncEntities: vi.fn(),
        setEndReason: vi.fn(),
        endDungeon: vi.fn(),
        turnNumber: () => 1,
        addDamageTrace: vi.fn(),
        allyTacticFor: () => 'together',
    };
}

function makeAdapter(moves: string[]) {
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
        statuses: [] as { type: string; turnsLeft: number }[],
        /** Every cast this turn, in the order the engine fired them. */
        cast: [] as string[],
        /** Chain re-arms: what `beginChainedAttack` was asked to play. */
        rearmed: [] as string[],
        setConfusionRedirect: vi.fn(),
        // The engine's own down-handling stops the run, and stopping locks
        // the leader's input — that is the path a chain interrupted by a
        // faint actually takes, so the fake has to answer it.
        lockInput: vi.fn(),
        getAttackHitDelayMs: () => 0,
        beginChainedAttack(moveName: string) {
            this.rearmed.push(moveName);
        },
        executeAction(action: EntityAction) {
            if (action.moveName) this.cast.push(action.moveName);
            return Promise.resolve();
        },
        destroy: vi.fn(),
    };
}

/**
 * An open floor. `type: 1` is "not a wall", which is all the engine's
 * `isWalkable` asks — a chain fired across it reaches whatever is standing
 * there, and with no foes on the grid it simply reaches nothing.
 */
const OPEN_FLOOR = { getTileAt: () => ({ type: 1 }) };

function harness(moves: string[], links: boolean[], linkBoxes = 0): Harness {
    const store = makeStore(linkBoxes);
    const grid = new EntityGrid();
    const adapter = makeAdapter(moves);
    const engine = new TurnEngine(
        store as never,
        grid,
        OPEN_FLOOR as never,
        adapter as never,
        { getTileStateAt: () => undefined } as never,
    );
    engine.setMoveLinks(adapter.id, links);

    const internals = engine as never as {
        ppTracker: PPTracker;
        running: boolean;
        executeLinkedChain(action: EntityAction): Promise<void>;
    };
    // `runTurns` is what normally inits PP and arms the loop; this spec
    // drives one turn's attack branch rather than a whole floor.
    internals.ppTracker.initEntity(adapter.id, moves);
    internals.running = true;

    return {
        engine,
        adapter,
        store,
        pp: internals.ppTracker,
        cast: action => internals.executeLinkedChain(action),
        ppOf: move =>
            internals.ppTracker.getMoveSlotsForEntity('player')!.find(s => s.name === move)!
                .currentPp,
    };
}

/** PP a freshly-initialised slot starts on. */
function fullPp(h: Harness, move: string): number {
    return h.pp.getMoveSlotsForEntity('player')!.find(s => s.name === move)!.maxPp;
}

describe('a linked chain spends one turn and every move in it', () => {
    it('fires each move in slot order, re-arming the animation for each', async () => {
        const h = harness(['Ember', 'Thunder Shock', 'Growl'], [true, true]);
        await h.cast({ type: 'attack', moveName: 'Ember' });

        expect(h.adapter.cast).toEqual(['Ember', 'Thunder Shock', 'Growl']);
        // The first cast rides the animation the input prompt already
        // started; only the later ones re-arm one of their own.
        expect(h.adapter.rearmed).toEqual(['Thunder Shock', 'Growl']);
    });

    it('takes PP from every move in the chain, not just the head', async () => {
        const h = harness(['Ember', 'Thunder Shock', 'Growl'], [true, true]);
        const before = ['Ember', 'Thunder Shock', 'Growl'].map(m => fullPp(h, m));
        await h.cast({ type: 'attack', moveName: 'Ember' });

        expect(h.ppOf('Ember')).toBe(before[0] - 1);
        expect(h.ppOf('Thunder Shock')).toBe(before[1] - 1);
        expect(h.ppOf('Growl')).toBe(before[2] - 1);
    });

    it('leaves an unlinked moveset firing exactly one move', async () => {
        const h = harness(['Ember', 'Thunder Shock'], [false]);
        const thunderBefore = fullPp(h, 'Thunder Shock');
        await h.cast({ type: 'attack', moveName: 'Ember' });

        expect(h.adapter.cast).toEqual(['Ember']);
        expect(h.ppOf('Thunder Shock')).toBe(thunderBefore);
    });

    it('fires from the middle of a chain forward, never backward', async () => {
        const h = harness(['Ember', 'Thunder Shock', 'Growl'], [true, true]);
        const emberBefore = fullPp(h, 'Ember');
        await h.cast({ type: 'attack', moveName: 'Thunder Shock' });

        expect(h.adapter.cast).toEqual(['Thunder Shock', 'Growl']);
        expect(h.ppOf('Ember')).toBe(emberBefore);
    });

    it('announces the chain once, by name, before it fires', async () => {
        const h = harness(['Ember', 'Thunder Shock'], [true]);
        await h.cast({ type: 'attack', moveName: 'Ember' });

        const announced = h.store.addMessage.mock.calls
            .map(call => logText(call[0], call[1]))
            .filter(line => line.includes('linked'));
        expect(announced).toHaveLength(1);
        expect(announced[0]).toContain('Ember → Thunder Shock');
    });
});

/**
 * A linked move with no PP does not go off, and nothing says it did: no
 * swing, no place in the chain's line, no share of its tax or its belly. The
 * link itself stays, so the chain is whole again once the PP is back.
 */
describe('a link with no PP is left out of the cast', () => {
    const CHAIN = ['Ember', 'Thunder Shock', 'Growl'];
    const lines = (h: Harness) => h.store.addMessage.mock.calls.map(call => logText(call[0], call[1]));
    const counted = (h: Harness) => (h.engine as never as { linkedChainCast: number }).linkedChainCast;
    /** Leave `left` PP on `move`. */
    const setPp = (h: Harness, move: string, left: number) => {
        while (h.ppOf(move) > left) h.pp.deductPP('player', move);
    };
    /** Cast with the resolver stubbed out, and hand back each strike's accuracy scale. */
    async function scalesOf(h: Harness, action: EntityAction): Promise<(number | undefined)[]> {
        const seen: (number | undefined)[] = [];
        const spy = vi.spyOn(CombatResolver, 'strikes').mockImplementation(function* (_attacker, strike) {
            seen.push(strike.accuracyScale);
            yield () => [];
        });
        await h.cast(action);
        spy.mockRestore();
        return seen;
    }

    afterEach(() => resetGameplayRng());

    it('skips a dry middle link: no swing, no line, and the moves after it still fire', async () => {
        const h = harness(CHAIN, [true, true]);
        h.pp.drainPP('player', 'Thunder Shock');
        const scales = await scalesOf(h, { type: 'attack', moveName: 'Ember' });

        expect(h.adapter.cast).toEqual(['Ember', 'Growl']);
        expect(h.adapter.rearmed).toEqual(['Growl']);
        expect(scales).toEqual(Array(2).fill(BALANCE.linkedMoveAccuracyScale));
        expect(lines(h).some(line => line.includes('Ember → Growl'))).toBe(true);
        expect(lines(h).join(' ')).not.toContain('Thunder Shock');
        expect(counted(h)).toBe(2);
        expect(h.ppOf('Thunder Shock')).toBe(0);
    });

    it('is an ordinary untaxed cast when no other link has PP', async () => {
        const h = harness(['Ember', 'Thunder Shock'], [true]);
        h.pp.drainPP('player', 'Thunder Shock');
        const scales = await scalesOf(h, { type: 'attack', moveName: 'Ember' });

        expect(h.adapter.cast).toEqual(['Ember']);
        expect(scales).toEqual([undefined]);
        expect(lines(h)).toEqual([]);
        expect(counted(h)).toBe(0);
    });

    it('keeps the link, so the chain is whole again once the PP is back', async () => {
        const h = harness(CHAIN, [true, true]);
        h.pp.drainPP('player', 'Thunder Shock');
        await h.cast({ type: 'attack', moveName: 'Ember' });
        expect(h.engine.getMoveLinks()).toEqual([true, true]);

        h.pp.restorePP('player', 'Thunder Shock', 1);
        h.adapter.cast.length = 0;
        await h.cast({ type: 'attack', moveName: 'Ember' });
        expect(h.adapter.cast).toEqual(CHAIN);
        expect(h.ppOf('Thunder Shock')).toBe(0);
    });

    it('refuses a dry first move and fires nothing behind it', async () => {
        const h = harness(CHAIN, [true, true]);
        h.pp.drainPP('player', 'Ember');
        const before = h.ppOf('Thunder Shock');
        const scales = await scalesOf(h, { type: 'attack', moveName: 'Ember' });

        expect(scales).toEqual([]);
        expect(h.adapter.rearmed).toEqual([]);
        expect(h.ppOf('Thunder Shock')).toBe(before);
        expect(lines(h)).toEqual([expect.stringContaining('Ember has no PP left')]);
    });

    it('casts every move whose last point this cast spends', async () => {
        const h = harness(CHAIN, [true, true]);
        for (const move of CHAIN) setPp(h, move, 1);
        const scales = await scalesOf(h, { type: 'attack', moveName: 'Ember' });

        expect(scales).toHaveLength(3);
        expect(h.adapter.cast).toEqual(CHAIN);
        expect(CHAIN.map(h.ppOf)).toEqual([0, 0, 0]);
    });

    it('PP Saver saves the point of a link that has one, and revives no dry link', async () => {
        const h = harness(CHAIN, [true, true]);
        h.adapter.stats.iqSkills = ['PP Saver'];
        setPp(h, 'Ember', 1);
        setPp(h, 'Growl', 1);
        h.pp.drainPP('player', 'Thunder Shock');
        setGameplayRng(() => 0);
        await scalesOf(h, { type: 'attack', moveName: 'Ember' });

        expect(h.adapter.cast).toEqual(['Ember', 'Growl']);
        expect(CHAIN.map(h.ppOf)).toEqual([1, 0, 1]);
    });

    it('Struggles once, not once a link, when every move is dry', async () => {
        const h = harness(CHAIN, [true, true]);
        for (const move of CHAIN) h.pp.drainPP('player', move);
        await h.cast({ type: 'attack', moveName: 'Ember' });

        expect(h.store.addMessage.mock.calls.map(call => call[0])).toEqual(['dungeon.log.move.struggle']);
        expect(h.adapter.rearmed).toEqual([]);
    });

    it('an Encored first move that spends its last point still fires its chain, with no Struggle', async () => {
        const h = harness(CHAIN, [true, true]);
        h.adapter.statuses.push({ type: 'encore', turnsLeft: 3, data: { moveName: 'Ember' } } as never);
        setPp(h, 'Ember', 1);
        const scales = await scalesOf(h, { type: 'attack', moveName: 'Ember' });

        expect(scales).toHaveLength(3);
        expect(h.store.addMessage.mock.calls.map(call => call[0])).not.toContain('dungeon.log.move.struggle');
    });

    it('an Encore that holds a dry move is one Struggle', async () => {
        const h = harness(CHAIN, [true, true]);
        h.adapter.statuses.push({ type: 'encore', turnsLeft: 3, data: { moveName: 'Ember' } } as never);
        h.pp.drainPP('player', 'Ember');
        const before = h.ppOf('Growl');
        await h.cast({ type: 'attack', moveName: 'Ember' });

        expect(h.store.addMessage.mock.calls.map(call => call[0])).toEqual(['dungeon.log.move.struggle']);
        expect(h.ppOf('Growl')).toBe(before);
    });

    it('a charged release goes off on 0 PP: its charge turn paid', async () => {
        const h = harness(['Solar Beam', 'Thunder Shock'], [true]);
        h.pp.drainPP('player', 'Solar Beam');
        const scales = await scalesOf(h, { type: 'attack', moveName: 'Solar Beam', chargedRelease: true });

        expect(scales).toEqual([undefined]);
        expect(h.adapter.cast).toEqual(['Solar Beam']);
    });
});

describe('interruption', () => {
    it('stops the chain when the caster goes down mid-way', async () => {
        const h = harness(['Ember', 'Thunder Shock', 'Growl'], [true, true]);
        const thunderBefore = fullPp(h, 'Thunder Shock');
        const growlBefore = fullPp(h, 'Growl');
        // A linked Explosion, recoil, or a Counter: the first cast is what
        // kills the caster, and the engine's own down-handling stops the run.
        h.adapter.executeAction = function (action: EntityAction) {
            if (action.moveName) this.cast.push(action.moveName);
            this.stats.hp = 0;
            return Promise.resolve();
        };

        await h.cast({ type: 'attack', moveName: 'Ember' });

        expect(h.adapter.cast).toEqual(['Ember']);
        expect(h.ppOf('Thunder Shock')).toBe(thunderBefore);
        expect(h.ppOf('Growl')).toBe(growlBefore);
    });
});

/**
 * The chain's belly (#6317, Explorers of Sky): the moves that went off are
 * counted for the next personal tick to charge (`BALANCE.linkedChainBelly`,
 * whose charge `world-phase-scope.spec.ts` pins). A cast refused for PP, or
 * cut off by a faint, is not counted, so a chain cut short costs less.
 */
describe('the chain is counted for its belly', () => {
    const counted = (h: Harness) => (h.engine as never as { linkedChainCast: number }).linkedChainCast;

    it('counts every move of a whole chain', async () => {
        const h = harness(['Ember', 'Thunder Shock', 'Growl'], [true, true]);
        await h.cast({ type: 'attack', moveName: 'Ember' });
        expect(counted(h)).toBe(3);
    });

    it('counts only the casts that went off', async () => {
        const h = harness(['Ember', 'Thunder Shock', 'Growl'], [true, true]);
        h.pp.drainPP('player', 'Thunder Shock');
        await h.cast({ type: 'attack', moveName: 'Ember' });
        expect(counted(h)).toBe(2);
    });

    it('counts nothing for an unlinked cast', async () => {
        const h = harness(['Ember', 'Thunder Shock'], [false]);
        await h.cast({ type: 'attack', moveName: 'Ember' });
        expect(counted(h)).toBe(0);
    });
});

describe('the accuracy tax', () => {
    it('rides every cast in a chain of two or more', async () => {
        const h = harness(['Ember', 'Thunder Shock'], [true]);
        const seen: (number | undefined)[] = [];
        const spy = vi
            .spyOn(CombatResolver, 'strikes')
            .mockImplementation(function* (_attacker, action) {
                seen.push(action.accuracyScale);
                yield () => [];
            });

        await h.cast({ type: 'attack', moveName: 'Ember' });
        spy.mockRestore();

        expect(seen).toEqual([
            BALANCE.linkedMoveAccuracyScale,
            BALANCE.linkedMoveAccuracyScale,
        ]);
    });

    it('is absent on an ordinary single cast', async () => {
        const h = harness(['Ember', 'Thunder Shock'], [false]);
        const seen: (number | undefined)[] = [];
        const spy = vi
            .spyOn(CombatResolver, 'strikes')
            .mockImplementation(function* (_attacker, action) {
                seen.push(action.accuracyScale);
                yield () => [];
            });

        await h.cast({ type: 'attack', moveName: 'Ember' });
        spy.mockRestore();

        expect(seen).toEqual([undefined]);
    });
});

describe('the accuracy tax, as the resolver applies it', () => {
    /**
     * A lone target for the roll to be made against. Built by hand rather
     * than through the spawner: this is about one accuracy check, and a real
     * spawn would draw from the seeded stream before the check got there.
     */
    function target(id = 'enemy-1') {
        const stats = createEntityStats('Rattata', 20);
        return {
            id,
            speciesName: 'Rattata',
            pokemonId: '0019',
            position: { x: 1, y: 2 },
            direction: 'up' as const,
            stats,
            moves: ['Tackle'],
            isPlayer: false,
            isAlly: false,
            statuses: [],
            destroy: vi.fn(),
        };
    }

    /** The engine's own context, with a foe standing in front of the leader. */
    function board(draw: number) {
        const h = harness(['Thunder Shock'], []);
        const foe = target();
        (h.engine as never as { entityGrid: EntityGrid }).entityGrid.add(foe as never);
        h.engine.setEnemies([foe as never]);
        setGameplayRng(() => draw);
        return { h, foe };
    }

    afterEach(() => resetGameplayRng());

    it('turns a hit into a miss exactly where the scale bites', () => {
        // Thunder Shock is a 100-accuracy move: unscaled its hit chance is
        // 1.0 and a 0.95 draw lands, scaled to 0.9 the same draw misses.
        // One draw, two answers — that IS the tax, with no statistics.
        const unscaled = board(0.95);
        const landed = CombatResolver.resolve(
            unscaled.h.adapter as never,
            { type: 'attack', moveName: 'Thunder Shock' },
            unscaled.h.engine as never,
        );
        expect(landed.some(result => result.hit)).toBe(true);

        const scaled = board(0.95);
        const missed = CombatResolver.resolve(
            scaled.h.adapter as never,
            {
                type: 'attack',
                moveName: 'Thunder Shock',
                accuracyScale: BALANCE.linkedMoveAccuracyScale,
            },
            scaled.h.engine as never,
        );
        expect(missed.some(result => result.hit)).toBe(false);
    });

    it('leaves a PMD sure-hit move sure', () => {
        // Aerial Ace is accuracy 0 in PMD terms ("never misses"), and
        // 0 × 0.9 is still 0 — linking it must not make it missable.
        const { h } = board(0.999);
        h.adapter.moves = ['Aerial Ace'];
        const results = CombatResolver.resolve(
            h.adapter as never,
            {
                type: 'attack',
                moveName: 'Aerial Ace',
                accuracyScale: BALANCE.linkedMoveAccuracyScale,
            },
            h.engine as never,
        );
        expect(results.some(result => result.hit)).toBe(true);
    });
});

describe('what never chains', () => {
    it('leaves the regular attack alone — it is not a move', async () => {
        const h = harness(['Ember', 'Thunder Shock'], [true]);
        const emberBefore = fullPp(h, 'Ember');
        await h.cast({ type: 'attack' });

        expect(h.adapter.cast).toEqual([]);
        expect(h.ppOf('Ember')).toBe(emberBefore);
    });

    it('leaves a charged release alone — its turn was already spent', async () => {
        const h = harness(['Ember', 'Thunder Shock'], [true]);
        const thunderBefore = fullPp(h, 'Thunder Shock');
        await h.cast({ type: 'attack', moveName: 'Ember', chargedRelease: true });

        expect(h.adapter.cast).toEqual(['Ember']);
        expect(h.ppOf('Thunder Shock')).toBe(thunderBefore);
    });
});

describe('the HUD is told', () => {
    it('publishes the chain on the leader’s move slots', () => {
        const h = harness(['Ember', 'Thunder Shock', 'Growl'], [true, false]);
        const snapshot = (
            h.engine as never as {
                snapshotEntities(): { isPlayer: boolean; moveSlots?: { linkedToNext?: boolean }[] }[];
            }
        ).snapshotEntities();
        const slots = snapshot.find(entity => entity.isPlayer)!.moveSlots!;

        expect(slots.map(slot => slot.linkedToNext === true)).toEqual([true, false, false]);
    });

    it('re-normalises through toggleMoveLink rather than trusting the ask', () => {
        const h = harness(['Ember', 'Thunder Shock', 'Growl'], [true, true]);
        // Slot 2 is the last move: there is no gap after it to link.
        expect(h.engine.toggleMoveLink(2)).toEqual([true, true]);
        expect(h.engine.toggleMoveLink(0)).toEqual([false, true]);
        // Neither of those is a LINK, so neither reached the bag — one was
        // refused and the other broke a chain.
        expect(h.store.removeFromInventory).not.toHaveBeenCalled();
    });
});

/**
 * The Link Box (owner, 2026-09-22): "shouldn't it need a Link Box or some
 * one-time-use item to link moves together?"
 *
 * The unit of payment is the LINK OPERATION — one gap turned on, one box — so
 * these assert against a bag that really empties, and against the two things
 * that must stay free: breaking a chain, and asking for a chain the cap
 * refuses.
 */
describe('linking in a dungeon spends a Link Box', () => {
    it('takes one box per gap chained', () => {
        const h = harness(['Ember', 'Thunder Shock', 'Growl'], [false, false], 2);
        expect(h.engine.toggleMoveLink(0)).toEqual([true, false]);
        expect(h.store.removeFromInventory).toHaveBeenCalledWith(LINK_BOX_ITEM_ID, 1);
        expect(h.store.linkBoxesLeft()).toBe(1);

        // A three-move chain is TWO gaps, so it is two boxes — not one, and
        // not one per move.
        expect(h.engine.toggleMoveLink(1)).toEqual([true, true]);
        expect(h.store.linkBoxesLeft()).toBe(0);
    });

    it('says what it spent, as a key the log can re-translate', () => {
        const h = harness(['Ember', 'Thunder Shock'], [false], 1);
        h.engine.toggleMoveLink(0);
        const said = h.store.addMessage.mock.calls.map(call => logText(call[0], call[1]));
        expect(said.join(' ')).toContain('Link Box');
        expect(said.join(' ')).toContain('Ember');
    });

    it('refuses the link — and changes nothing — with no box in the bag', () => {
        const h = harness(['Ember', 'Thunder Shock'], [false], 0);
        expect(h.engine.toggleMoveLink(0)).toEqual([false]);
        expect(h.engine.getMoveLinks()).toEqual([false]);
        expect(h.store.syncEntities).not.toHaveBeenCalled();
        const said = h.store.addMessage.mock.calls.map(call => logText(call[0], call[1]));
        expect(said.join(' ')).toContain('need a Link Box');
    });

    it('breaks a chain for free, boxes or no boxes', () => {
        const h = harness(['Ember', 'Thunder Shock'], [true], 0);
        expect(h.engine.toggleMoveLink(0)).toEqual([false]);
        expect(h.store.removeFromInventory).not.toHaveBeenCalled();
    });

    it('spends nothing on a link it refuses', () => {
        // Slot 2 is the last of three moves: there is no gap 2, so
        // `toggleMoveLink` hands back the same flags and the box stays.
        const h = harness(['Ember', 'Thunder Shock', 'Growl'], [true, true], 1);
        expect(h.engine.toggleMoveLink(2)).toEqual([true, true]);
        expect(h.store.removeFromInventory).not.toHaveBeenCalled();
        expect(h.store.linkBoxesLeft()).toBe(1);
    });

    it('links freely again when the owner turns the requirement off', () => {
        const flags = BALANCE as unknown as { linkBoxRequiredInDungeon: boolean };
        const original = flags.linkBoxRequiredInDungeon;
        flags.linkBoxRequiredInDungeon = false;
        try {
            const h = harness(['Ember', 'Thunder Shock'], [false], 0);
            expect(h.engine.toggleMoveLink(0)).toEqual([true]);
            expect(h.store.removeFromInventory).not.toHaveBeenCalled();
        } finally {
            flags.linkBoxRequiredInDungeon = original;
        }
    });
});

/**
 * Reordering (owner, 2026-12-04): the leader's moveset, its PP and its links
 * move together, a chain as one block, and the HUD hears it in the same
 * sync. Free: no Link Box, no turn.
 */
describe('moveMoveSlot reorders the leader\'s moves', () => {
    it('moves PP with its move and the chain as one block', async () => {
        const h = harness(['Ember', 'Thunder Shock', 'Growl', 'Tackle'], [true, false, false], 0);
        // Spend the chain once so its PP is told apart from a full slot.
        await h.cast({ type: 'attack', moveName: 'Ember' });
        const ember = h.ppOf('Ember');
        const shock = h.ppOf('Thunder Shock');
        const tackle = h.ppOf('Tackle');
        expect(ember).toBe(fullPp(h, 'Ember') - 1);
        h.store.syncEntities.mockClear();

        // Tackle steps up past Growl, then jumps the Ember + Thunder Shock chain.
        expect(h.engine.moveMoveSlot(3, -1)).toBe(2);
        expect(h.engine.moveMoveSlot(2, -1)).toBe(0);
        expect(h.adapter.moves).toEqual(['Tackle', 'Ember', 'Thunder Shock', 'Growl']);
        expect(h.engine.getMoveLinks()).toEqual([false, true, false]);
        expect(h.ppOf('Ember')).toBe(ember);
        expect(h.ppOf('Tackle')).toBe(tackle);
        expect(h.pp.snapshotPp('player')).toEqual([tackle, ember, shock, fullPp(h, 'Growl')]);
        expect(h.store.syncEntities).toHaveBeenCalledTimes(2);
        expect(h.store.removeFromInventory).not.toHaveBeenCalled();
    });

    it('hands the HUD the new order, links annotated on the new slots', () => {
        const h = harness(['Ember', 'Thunder Shock', 'Growl'], [false, true], 0);
        h.engine.moveMoveSlot(0, 1);
        const snapshot = (
            h.engine as never as {
                snapshotEntities(): { isPlayer: boolean; moveSlots?: { name: string; linkedToNext?: boolean }[] }[];
            }
        ).snapshotEntities();
        const slots = snapshot.find(entity => entity.isPlayer)!.moveSlots!;
        expect(slots.map(slot => slot.name)).toEqual(['Thunder Shock', 'Growl', 'Ember']);
        expect(slots.map(slot => slot.linkedToNext === true)).toEqual([true, false, false]);
    });

    it('fires the chain from its new slots after the move', async () => {
        const h = harness(['Ember', 'Growl', 'Thunder Shock'], [false, true], 0);
        h.engine.moveMoveSlot(2, -1);
        expect(h.adapter.moves).toEqual(['Growl', 'Thunder Shock', 'Ember']);
        await h.cast({ type: 'attack', moveName: 'Growl' });
        expect(h.adapter.cast).toEqual(['Growl', 'Thunder Shock']);
    });

    it('refuses a step off the end and changes nothing', () => {
        const h = harness(['Ember', 'Thunder Shock'], [false], 0);
        expect(h.engine.moveMoveSlot(0, -1)).toBeNull();
        expect(h.engine.moveMoveSlot(1, 1)).toBeNull();
        expect(h.adapter.moves).toEqual(['Ember', 'Thunder Shock']);
        expect(h.store.syncEntities).not.toHaveBeenCalled();
    });
});

/**
 * Linking ANY two moves (Discord feedback 2026-12-04, owner 2026-12-10): the
 * second move comes to sit under the first, its PP with it, and the join
 * costs one Link Box like any link. A full moveset links end to end.
 */
describe('linkMoves joins two moves that are not neighbors', () => {
    const FOUR = ['Ember', 'Thunder Shock', 'Growl', 'Tackle'];

    it('links slot 1 with slot 4, moving slot 4 up and spending one box', async () => {
        const h = harness([...FOUR], [false, false, false], 1);
        await h.cast({ type: 'attack', moveName: 'Tackle' });
        const tackle = h.ppOf('Tackle');
        h.adapter.cast.length = 0;

        expect(h.engine.linkMoves(0, 3)).toEqual({ firstAt: 0, secondAt: 1 });
        expect(h.adapter.moves).toEqual(['Ember', 'Tackle', 'Thunder Shock', 'Growl']);
        expect(h.engine.getMoveLinks()).toEqual([true, false, false]);
        expect(h.ppOf('Tackle')).toBe(tackle);
        expect(h.store.linkBoxesLeft()).toBe(0);
        expect(h.store.syncEntities).toHaveBeenCalledTimes(1);
        // It says where Tackle went, and what the box did.
        const said = h.store.addMessage.mock.calls.map(call => logText(call[0], call[1])).join(' ');
        expect(said).toContain('Tackle moved to slot 2');
        expect(said).toContain('Link Box');

        await h.cast({ type: 'attack', moveName: 'Ember' });
        expect(h.adapter.cast).toEqual(['Ember', 'Tackle']);
    });

    it('fires a FOUR-move chain on one turn, built for three boxes', async () => {
        expect(BALANCE.maxLinkedMoves).toBe(4);
        const h = harness([...FOUR], [false, false, false], 5);
        expect(h.engine.linkMoves(3, 0)).not.toBeNull();
        expect(h.adapter.moves).toEqual(['Thunder Shock', 'Growl', 'Tackle', 'Ember']);
        expect(h.engine.linkMoves(1, 2)).not.toBeNull();
        expect(h.engine.linkMoves(0, 1)).not.toBeNull();
        expect(h.adapter.moves).toEqual(['Thunder Shock', 'Growl', 'Tackle', 'Ember']);
        expect(h.engine.getMoveLinks()).toEqual([true, true, true]);
        // Cost = chain length - 1.
        expect(h.store.linkBoxesLeft()).toBe(5 - (FOUR.length - 1));

        const before = h.adapter.moves.map(move => h.ppOf(move));
        await h.cast({ type: 'attack', moveName: 'Thunder Shock' });
        expect(h.adapter.cast).toEqual(['Thunder Shock', 'Growl', 'Tackle', 'Ember']);
        expect(h.adapter.moves.map(move => h.ppOf(move))).toEqual(before.map(pp => pp - 1));
    });

    it('refuses with no box and changes nothing, not even the order', () => {
        const h = harness([...FOUR], [false, false, false], 0);
        expect(h.engine.linkMoves(0, 3)).toBeNull();
        expect(h.adapter.moves).toEqual(FOUR);
        expect(h.engine.getMoveLinks()).toEqual([false, false, false]);
        expect(h.store.syncEntities).not.toHaveBeenCalled();
        const said = h.store.addMessage.mock.calls.map(call => logText(call[0], call[1])).join(' ');
        expect(said).toContain('need a Link Box');
    });

    it('spends nothing on a pair it refuses: one move twice, or one chain', () => {
        const h = harness([...FOUR], [true, false, false], 2);
        expect(h.engine.linkMoves(2, 2)).toBeNull();
        expect(h.engine.linkMoves(1, 0)).toBeNull();
        expect(h.store.removeFromInventory).not.toHaveBeenCalled();
        expect(h.adapter.moves).toEqual(FOUR);
    });

    it('links neighbors in place, and says nothing about moving', () => {
        const h = harness([...FOUR], [false, false, false], 1);
        expect(h.engine.linkMoves(1, 2)).toEqual({ firstAt: 1, secondAt: 2 });
        expect(h.adapter.moves).toEqual(FOUR);
        expect(h.engine.getMoveLinks()).toEqual([false, true, false]);
        const keys = h.store.addMessage.mock.calls.map(call => call[0]);
        expect(keys).not.toContain('dungeon.log.move.link-moved');
    });

    it('links freely when the owner turns the box off', () => {
        const flags = BALANCE as unknown as { linkBoxRequiredInDungeon: boolean };
        const original = flags.linkBoxRequiredInDungeon;
        flags.linkBoxRequiredInDungeon = false;
        try {
            const h = harness([...FOUR], [false, false, false], 0);
            expect(h.engine.linkMoves(0, 3)).not.toBeNull();
            expect(h.store.removeFromInventory).not.toHaveBeenCalled();
            expect(h.engine.getMoveLinks()).toEqual([true, false, false]);
        } finally {
            flags.linkBoxRequiredInDungeon = original;
        }
    });
});
