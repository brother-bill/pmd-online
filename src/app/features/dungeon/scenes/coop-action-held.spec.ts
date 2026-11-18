import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { DungeonScene } from './dungeon.scene';
import { DungeonTurnStore } from '../lib/turn-system/dungeon-turn.store';
import { DungeonActionService } from '../services/dungeon-action.service';
import type { EntityAction } from '../lib/turn-system/entity-types';

/**
 * Input while the co-op floor would drop it (doc 55 §4.6). `submitIntent`
 * drops a spending intent during a desync and its resync, a history
 * recovery, a handover or a cold join. A strike was already refused at
 * input then; a step, a wait and an item were spent locally and lost on the
 * way to the host. Now every one meets the same gate, with the same line.
 *
 * Private methods are driven through the prototype over a hand-built
 * stand-in, as in `co-op-revive.spec.ts`: a real DungeonScene needs Phaser.
 */
describe('co-op: an action the floor would drop is refused at input', () => {
    let store: InstanceType<typeof DungeonTurnStore>;

    function makeScene(state: { active?: boolean; drops?: boolean; viaHost?: boolean; catchingUp?: boolean } = {}) {
        return Object.assign(Object.create(DungeonScene.prototype), {
            dungeonTurnStore: store,
            actionHeldNoted: false,
            session: { isActive: () => state.active !== false },
            floorSync: {
                dropsActions: () => state.drops === true,
                strikesViaHost: () => state.viaHost === true,
                isCatchingUp: () => state.catchingUp === true || state.drops === true,
            },
            playerAdapter: undefined,
        }) as DungeonScene;
    }

    const call = (scene: DungeonScene, method: string, ...args: unknown[]) =>
        (DungeonScene.prototype as unknown as Record<string, (...a: unknown[]) => unknown>)[
            method
        ].apply(scene, args);

    beforeEach(() => {
        TestBed.configureTestingModule({});
        store = TestBed.inject(DungeonTurnStore);
        store.startDungeon();
    });

    it('lets everything through in solo and on a floor in step', () => {
        for (const scene of [makeScene({ active: false, drops: true }), makeScene()]) {
            expect(call(scene, 'actionsHeld')).toBe(false);
            expect(call(scene, 'refuseHeldAction')).toBe(false);
            expect(call(scene, 'swingGate')).toBe('swing');
        }
        expect(store.messages()).toEqual([]);
    });

    it('refuses a menu pick while held, and says why once per hold', () => {
        const scene = makeScene({ drops: true });
        expect(call(scene, 'refuseHeldAction')).toBe(true);
        expect(call(scene, 'refuseHeldAction')).toBe(true);
        call(scene, 'noteActionHeld'); // a held step asks every frame
        expect(store.messages().map(m => m.key)).toEqual(['story.party.log.action-held']);
    });

    it('a swing meets the same gate on every co-op floor, the host’s and a legacy one too', () => {
        expect(call(makeScene({ drops: true }), 'swingGate')).toBe('refuse');
        expect(call(makeScene({ drops: true, viaHost: true }), 'swingGate')).toBe('refuse');
        // Ordinary replay on a host-combat floor still refuses a strike, as before.
        expect(call(makeScene({ viaHost: true, catchingUp: true }), 'swingGate')).toBe('refuse');
        // …but never holds a step or an item.
        expect(call(makeScene({ viaHost: true, catchingUp: true }), 'refuseHeldAction')).toBe(false);
    });

    it('says it again after the hold ends and another begins', () => {
        const state = { drops: true };
        const scene = makeScene(state);
        call(scene, 'refuseHeldAction');
        state.drops = false;
        expect(call(scene, 'refuseHeldAction')).toBe(false);
        state.drops = true;
        call(scene, 'refuseHeldAction');
        expect(store.messages().map(m => m.key)).toEqual([
            'story.party.log.action-held',
            'story.party.log.action-held',
        ]);
    });
});

describe('DungeonActionService — the input gate', () => {
    it('a refused pick reaches neither the prompt nor the buffer', () => {
        const service = new DungeonActionService();
        const seen: EntityAction[] = [];
        service.actions$.subscribe(action => seen.push(action));
        let held = true;
        service.setInputGate(() => held);

        for (const action of [
            { type: 'wait' },
            { type: 'useItem', itemKey: 'oran_berry' },
            { type: 'attack', moveName: 'Ember' },
        ] as EntityAction[]) {
            expect(service.submitAction(action)).toBe(false);
        }
        expect(seen).toEqual([]);
        expect(service.buffered()).toBeNull();

        held = false;
        expect(service.submitAction({ type: 'wait' })).toBe(true);
        service.setInputGate(null);
        expect(service.submitAction({ type: 'wait' })).toBe(true);
        expect(seen).toEqual([{ type: 'wait' }, { type: 'wait' }]);
    });
});
