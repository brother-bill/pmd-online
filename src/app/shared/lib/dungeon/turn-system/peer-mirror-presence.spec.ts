import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed — from the ONE shared factory, which has
// real emitter semantics. Never re-inline a stub emitter here; see
// `src/testing/phaser.mock.ts` for why an inert one is dangerous.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { describe, expect, it } from 'vitest';
import { RemotePeerEntity, applyPeerPresenceToMirror } from './remote-peer-entity';
import { createEntityStats } from './entity-stats-factory';
import { EntityGrid } from './entity-grid';
import { PlayerEntityAdapter } from './player-entity-adapter';
import { TrapEffectHandler } from './trap-effect-handler';
import { TrapType } from './tile-interaction-handler';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import { areHostile, isEnemy } from './entity-queries';
import { pushLog } from '../../../../../testing/log-text';

/**
 * The host's enemy AI swings at a teammate's MIRROR, so the mirror has to be
 * the teammate as they really are. It used to be a species-at-join-level
 * clone with only its HP refreshed — every enemy hit on a teammate was
 * computed as though their vitamins, held band, IQ boosts, mega forme and
 * post-join levels didn't exist.
 */
describe('peer mirror ← presence (doc 10 §2.1)', () => {
    const mirrorAt = (level = 5) =>
        new RemotePeerEntity('bbb-peer', 'Pikachu', level, { x: 3, y: 3 });

    it('takes the owner-reported combat stats over the level estimate', () => {
        const mirror = mirrorAt(5);
        const estimated = { ...mirror.stats };

        applyPeerPresenceToMirror(mirror, {
            hp: 40,
            maxHp: 60,
            level: 40,
            atk: 123,
            def: 234,
            spa: 111,
            spd: 222,
        });

        expect(mirror.stats.atk).toBe(123);
        expect(mirror.stats.def).toBe(234);
        expect(mirror.stats.spAtk).toBe(111);
        expect(mirror.stats.spDef).toBe(222);
        expect(mirror.stats.def).not.toBe(estimated.def);
    });

    it('tracks levels gained after the mirror was built', () => {
        const mirror = mirrorAt(5);
        applyPeerPresenceToMirror(mirror, { hp: 40, maxHp: 60, level: 40 });
        expect(mirror.stats.level).toBe(40);
    });

    it('carries the mega forme', () => {
        const mirror = mirrorAt(30);
        applyPeerPresenceToMirror(mirror, { hp: 50, maxHp: 50, mega: 'Mega-X' });
        expect(mirror.megaForme).toBe('Mega-X');

        applyPeerPresenceToMirror(mirror, { hp: 50, maxHp: 50, mega: '' });
        expect(mirror.megaForme).toBeUndefined();
    });

    it('keeps the estimate when an older peer omits the stats', () => {
        const mirror = mirrorAt(20);
        const estimated = createEntityStats('Pikachu', 20);

        applyPeerPresenceToMirror(mirror, { hp: 30, maxHp: 45 });

        // A mixed-version party must degrade to the old behaviour, NOT to a
        // teammate with zero defence
        expect(mirror.stats.def).toBe(estimated.def);
        expect(mirror.stats.atk).toBe(estimated.atk);
        expect(mirror.stats.hp).toBe(30);
    });

    it('ignores nonsense stat values rather than crippling the mirror', () => {
        const mirror = mirrorAt(20);
        const estimated = createEntityStats('Pikachu', 20);
        applyPeerPresenceToMirror(mirror, { hp: 30, maxHp: 45, def: 0, atk: -5 });
        expect(mirror.stats.def).toBe(estimated.def);
        expect(mirror.stats.atk).toBe(estimated.atk);
    });

    it('still applies statuses and stat stages', () => {
        const mirror = mirrorAt(20);
        applyPeerPresenceToMirror(mirror, {
            hp: 30,
            maxHp: 45,
            st: 'burn,poison',
            stg: 'def:6',
        });
        expect(mirror.statuses.map(s => s.type)).toEqual(['burn', 'poison']);
        expect((mirror.stats.statStages as unknown as Record<string, number>)['def']).toBe(6);
    });

    it('keeps the mid-step flag, and an older peer without one reads as standing', () => {
        const mirror = mirrorAt(20);
        expect(mirror.midStep).toBe(false);
        applyPeerPresenceToMirror(mirror, { hp: 30, maxHp: 45, mv: 1 });
        expect(mirror.midStep).toBe(true);
        applyPeerPresenceToMirror(mirror, { hp: 30, maxHp: 45, mv: 0 });
        expect(mirror.midStep).toBe(false);
        applyPeerPresenceToMirror(mirror, { hp: 30, maxHp: 45, mv: 1 });
        applyPeerPresenceToMirror(mirror, { hp: 30, maxHp: 45 });
        expect(mirror.midStep).toBe(false);
    });
});

/**
 * A MOVING teammate is solid; a STANDING one still swaps (2026-09-22).
 *
 * The leader walks through a standing teammate by trading tiles — the PMD
 * rule, and a real feature. Applied to a teammate mid-step it became the
 * host yanking a walker to a tile they never chose: the "teleporting to the
 * nearest available when it wasn't needed" of the owner's report. So the
 * step is refused at INPUT time, the way a step into an enemy is, and the
 * leader waits for them to land.
 */
describe('leader step into a teammate (PMD swap vs. mid-step)', () => {
    function makeLeader() {
        const grid = new EntityGrid();
        const player = {
            turnLocked: false,
            currentGridPosition: { x: 1, y: 1 },
            direction: 'down' as const,
            defaultMoveName: 'Tackle',
            sprite: undefined,
            tileOccupiedCheck: undefined as ((x: number, y: number) => boolean) | undefined,
        };
        const adapter = new PlayerEntityAdapter(player as never, 'Pikachu', '0025', 10);
        grid.add(adapter);
        adapter.wireEntityGrid(grid);
        const blocked = (x: number, y: number) => player.tileOccupiedCheck!(x, y);
        return { grid, blocked };
    }

    it('a standing teammate does not block — the step becomes a swap', () => {
        const { grid, blocked } = makeLeader();
        const mirror = new RemotePeerEntity('bbb-peer', 'Vulpix', 10, { x: 2, y: 1 });
        grid.add(mirror);
        applyPeerPresenceToMirror(mirror, { hp: 30, maxHp: 30, mv: 0 });
        expect(blocked(2, 1)).toBe(false);
    });

    it('a teammate mid-step is solid — the step is refused like a step into an enemy', () => {
        const { grid, blocked } = makeLeader();
        const mirror = new RemotePeerEntity('bbb-peer', 'Vulpix', 10, { x: 2, y: 1 });
        grid.add(mirror);
        applyPeerPresenceToMirror(mirror, { hp: 30, maxHp: 30, mv: 1 });
        expect(blocked(2, 1)).toBe(true);

        // …and only for as long as they are walking: the next presence tick
        // that reports them standing lets the swap through again
        applyPeerPresenceToMirror(mirror, { hp: 30, maxHp: 30, mv: 0 });
        expect(blocked(2, 1)).toBe(false);
    });

    it('enemies block and empty tiles do not, as before', () => {
        const { grid, blocked } = makeLeader();
        grid.add({
            id: 'enemy-1',
            speciesName: 'Rattata',
            pokemonId: '0019',
            position: { x: 1, y: 2 },
            direction: 'down',
            stats: createEntityStats('Rattata', 5),
            moves: ['Tackle'],
            isPlayer: false,
            isAlly: false,
            waitForAction: () => Promise.resolve({ type: 'wait' as const }),
            executeAction: () => Promise.resolve(),
            destroy: () => undefined,
        });
        expect(blocked(1, 2)).toBe(true);
        expect(blocked(0, 0)).toBe(false);
    });
});

/**
 * A Trip trap knocks an item out of the LEADER's bag. Before 2026-07-27
 * nothing consumed the dropped key: the log announced "tripped and dropped
 * a X" and the item was destroyed outright — in single player too.
 *
 * The subject here has always been the leader — it is the leader's Treasure
 * Bag the store stands for — but it never said `isPlayer` out loud, and the
 * handler did not ask. That is how "any tripper empties YOUR bag" hid until
 * 2026-09-20; the flag is now load-bearing and `trap-effects.spec.ts` owns
 * the other half (a mob drops what it holds, not what you hold).
 */
describe('Trip trap keeps the item (doc 06)', () => {
    function makeHandler(inventory: { itemKey: string; count: number }[]) {
        const store = {
            inventory: () => inventory,
            dropRandomItem: () => {
                const dropped = inventory[0];
                if (!dropped) return null;
                inventory.splice(0, 1);
                return dropped.itemKey;
            },
            depleteBelly: () => undefined,
        };
        const statusEngine = { apply: () => undefined };
        const handler = new TrapEffectHandler(store as never, statusEngine as never);
        const messages: string[] = [];
        const context = {
            addMessage: pushLog(messages),
        } as unknown as TurnEngineContext;
        const entity = { speciesName: 'Pikachu', isPlayer: true } as unknown as DungeonEntity;
        return { handler, context, entity, messages };
    }

    it('hands the knocked-out item back to the caller to scatter', () => {
        const { handler, context, entity, messages } = makeHandler([
            { itemKey: 'oran_berry', count: 1 },
        ]);
        const result = handler.applyTrapEffect(TrapType.Trip, entity, context);
        expect(result.droppedItemKey).toBe('oran_berry');
        expect(messages.join(' ')).toMatch(/dropped/i);
    });

    it('reports nothing to scatter on an empty bag', () => {
        const { handler, context, entity, messages } = makeHandler([]);
        const result = handler.applyTrapEffect(TrapType.Trip, entity, context);
        expect(result.droppedItemKey).toBeUndefined();
        expect(messages.join(' ')).toMatch(/tripped/i);
    });
});

/**
 * Sparring turns a teammate's mirror into an OPPONENT (doc 25 §4). The
 * engine has no PvP mode to switch into — every faction rule it already has
 * (targeting, blast counts, the friendly-fire confirm, XP, `areHostile`)
 * asks `isAlly`, so the whole feature is that one flag telling the truth.
 *
 * The co-op cases here are the regression guard: with no seat labels the
 * mirror must read exactly as the old constant `readonly isAlly = true` did,
 * down to the branch.
 *
 * These live in this file rather than their own because the Angular unit-test
 * builder bundles specs and `EventBus` is a module singleton — see the long
 * note in base.scene.spec.ts. A new spec file re-chunks that singleton onto a
 * different `phaser` mock and breaks an unrelated suite; the mirror's own file
 * already carries the right mock, and these test the same object.
 */
describe('peer mirror teams (doc 25 §4)', () => {
    const teamMirror = () => new RemotePeerEntity('bbb-peer', 'Pikachu', 12, { x: 3, y: 3 });

    it('CO-OP: a mirror with no seat labels is an ally, as it always was', () => {
        const peer = teamMirror();
        expect(peer.isAlly).toBe(true);
        expect(isEnemy(peer)).toBe(false);
        // Same side as the local player, so nothing targets it as a foe
        expect(areHostile(peer, { isPlayer: true, isAlly: false })).toBe(false);
    });

    it('a same-team seat is an ally; an opposing seat is hostile', () => {
        const teammate = teamMirror();
        teammate.setSparringTeams('a', 'a');
        expect(teammate.isAlly).toBe(true);
        expect(isEnemy(teammate)).toBe(false);

        const opponent = teamMirror();
        opponent.setSparringTeams('b', 'a');
        expect(opponent.isAlly).toBe(false);
        expect(isEnemy(opponent)).toBe(true);
        // …which is exactly what points the local player's moves at them
        expect(areHostile(opponent, { isPlayer: true, isAlly: false })).toBe(true);
    });

    it('half a label is not a match — a spectator stays an ally', () => {
        // A party peer with no seat (spectator) has no team of their own;
        // guessing "opponent" there would let the arena shoot the audience
        const unseated = teamMirror();
        unseated.setSparringTeams(undefined, 'a');
        expect(unseated.isAlly).toBe(true);

        // And a seated fighter viewed by an unseated spectator is not a foe
        const seenBySpectator = teamMirror();
        seenBySpectator.setSparringTeams('b', undefined);
        expect(seenBySpectator.isAlly).toBe(true);
    });

    it('clearing the labels returns the mirror to co-op behaviour', () => {
        const peer = teamMirror();
        peer.setSparringTeams('b', 'a');
        expect(peer.isAlly).toBe(false);
        peer.setSparringTeams(undefined, undefined);
        expect(peer.isAlly).toBe(true);
    });

    it('the flag is DERIVED, so a presence rewrite cannot flip it back', () => {
        // Presence rewrites the mirror every tick. A stored boolean would
        // have to be re-set at each of those writes; the one that got missed
        // would be a mirror that quietly went friendly mid-match.
        const opponent = teamMirror();
        opponent.setSparringTeams('b', 'a');
        applyPeerPresenceToMirror(opponent, { hp: 4, maxHp: 40, st: 'burn', mega: 'Mega' });
        expect(opponent.isAlly).toBe(false);
    });
});
