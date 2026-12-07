import { describe, expect, it, vi } from 'vitest';

import { DungeonScene } from './dungeon.scene';
import { AppEvents, type EventMap } from '../../../shared/events';
import { parseFloorIntent } from '../../multiplayer/lib/parse';

/**
 * Take (ticket #3111), the scene half of `take-held-item.spec.ts`, driven
 * through the prototype over a stand-in as `run-entrants-wiring.spec.ts`
 * does.
 *
 * Two things have to hold. The emptied held slot is SAVED the moment the
 * engine raises `ITEM_TAKEN`: the item is in the bag now, and a roster entry
 * still naming it would hand it out again on every floor rebuild and
 * collapse. And a take reaches a co-op round as a plain `wait`, never a new
 * peer cue an older host would drop unacknowledged.
 */

type Handlers = Map<string, (data: unknown) => void>;

function standIn(over: Record<string, unknown> = {}) {
    const handlers: Handlers = new Map();
    const updateRosterEntry = vi.fn(async () => undefined);
    const submitIntent = vi.fn();
    const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
        // The developer gate, shut: a player's floor.
        debugTools: { canUseDevTools: () => false, isOn: () => false },
        onBus: (event: string, fn: (data: unknown) => void) => void handlers.set(event, fn),
        events: { on: () => undefined, once: () => undefined },
        input: { keyboard: undefined },
        saveService: { updateRosterEntry },
        session: { selfId: 'me', isActive: () => true },
        floorSync: { submitIntent, isAtStairsShared: () => false },
        leaderEntry: { id: 'leader-doc', heldItem: 'power_band', heldItemSticky: false },
        allyRoster: new Map([['ally-1', { id: 'ally-1' }]]),
        playerAdapter: { stats: { travelSpeed: 1 } },
        ...over,
    }) as unknown as DungeonScene;
    const proto = DungeonScene.prototype as unknown as Record<string, (this: DungeonScene, ...args: unknown[]) => unknown>;
    proto['setupEventHandlers'].call(scene);
    const fire = <K extends keyof EventMap>(event: K, data: EventMap[K]) => {
        const handler = handlers.get(event);
        expect(handler, `${event} has no handler`).toBeDefined();
        handler!(data);
    };
    const mirror = (action: { type: string }) => proto['mirrorActionToParty'].call(scene, action);
    return { scene, fire, mirror, updateRosterEntry, submitIntent };
}

describe('Take, in the dungeon scene (ticket #3111)', () => {
    it('saves the leader’s emptied slot, and clones leaderEntry rather than mutating it', () => {
        const { scene, fire, updateRosterEntry, submitIntent } = standIn();
        const before = (scene as unknown as { leaderEntry: object }).leaderEntry;

        fire(AppEvents.ITEM_TAKEN, { targetId: 'player', itemKey: 'power_band' });

        expect(updateRosterEntry).toHaveBeenCalledExactlyOnceWith('leader-doc', {
            heldItem: null,
            heldItemSticky: false,
        });
        const after = (scene as unknown as { leaderEntry: object }).leaderEntry;
        expect(after).not.toBe(before);
        expect(after).toEqual({ id: 'leader-doc', heldItem: null, heldItemSticky: false });
        expect(before).toEqual({ id: 'leader-doc', heldItem: 'power_band', heldItemSticky: false });
        // Nothing on the wire: the action already went out as a wait
        expect(submitIntent).not.toHaveBeenCalled();
    });

    it('saves an ally’s emptied slot under its roster id', () => {
        const { fire, updateRosterEntry } = standIn();

        fire(AppEvents.ITEM_TAKEN, { targetId: 'ally-1', itemKey: 'defense_scarf' });

        expect(updateRosterEntry).toHaveBeenCalledExactlyOnceWith('ally-1', {
            heldItem: null,
            heldItemSticky: false,
        });
    });

    it('writes nothing for a holder that is not on this player’s roster', () => {
        const { fire, updateRosterEntry } = standIn();
        fire(AppEvents.ITEM_TAKEN, { targetId: 'stranger', itemKey: 'defense_scarf' });
        expect(updateRosterEntry).not.toHaveBeenCalled();
    });

    it('mirrors a take to the party as exactly one wait, an act (it ends a sped-up turn)', () => {
        const { mirror, submitIntent } = standIn();

        mirror({ type: 'takeItem' });

        expect(submitIntent).toHaveBeenCalledExactlyOnceWith({ kind: 'wait', spd: 1, act: true });
    });

    it('sends nothing outside a party session', () => {
        const { mirror, submitIntent } = standIn({ session: { selfId: 'me', isActive: () => false } });
        mirror({ type: 'takeItem' });
        expect(submitIntent).not.toHaveBeenCalled();
    });

    it('uses a wire shape every host already parses', () => {
        // An older host's parser keeps `kind` and `spd` and drops `act`,
        // which spends one action: the rule before 2026-12-07.
        expect(parseFloorIntent({ kind: 'wait', spd: 1 })).toEqual({ kind: 'wait', spd: 1 });
        expect(parseFloorIntent({ kind: 'wait', spd: 1, act: true })).toEqual({ kind: 'wait', spd: 1, act: true });
    });
});
