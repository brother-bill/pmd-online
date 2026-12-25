import { describe, expect, it } from 'vitest';
import { bufferedActionDropLine, bufferedActionLabel, bufferedActionTag, type BufferedActionWorld } from './buffered-action';

/** The buffered action's name and its "can it still run?" check (co-op ticket 2026-10-06). */
describe('buffered action helpers', () => {
    const world = (over: Partial<BufferedActionWorld> = {}): BufferedActionWorld => ({
        looseCount: () => 1,
        memberStanding: () => true,
        leaderIsMega: () => false,
        heldBy: () => ({ heldItem: 'power_band', sticky: false, name: 'Pikachu' }),
        hasRoomFor: () => true,
        atLimit: () => false,
        bagSlots: () => ({ used: 16, max: 16 }),
        ...over,
    });

    it('names each kind of pick the way the player picked it', () => {
        expect(bufferedActionLabel({ type: 'attack', moveName: 'Ember' }))
            .toEqual({ key: 'dungeon.hud.buffer.kind.move', params: { move: 'Ember' } });
        expect(bufferedActionLabel({ type: 'attack' })).toEqual({ key: 'dungeon.hud.buffer.kind.attack' });
        expect(bufferedActionLabel({ type: 'useItem', itemKey: 'apple_red' }))
            .toEqual({ key: 'dungeon.hud.buffer.kind.use', params: { item: 'Apple' } });
        expect(bufferedActionLabel({ type: 'throwItem', itemKey: 'apple_red' }).key).toBe('dungeon.hud.buffer.kind.throw');
        expect(bufferedActionLabel({ type: 'wait' })).toEqual({ key: 'dungeon.hud.buffer.kind.wait' });
        expect(bufferedActionLabel({ type: 'megaEvolve' })).toEqual({ key: 'dungeon.hud.buffer.kind.mega' });
        expect(bufferedActionLabel({ type: 'fish' })).toEqual({ key: 'dungeon.hud.buffer.kind.fish' });
    });

    it('tags it for the event log without anything but the action', () => {
        expect(bufferedActionTag(null)).toBe('-');
        expect(bufferedActionTag({ type: 'attack', moveName: 'Ember' })).toBe('attack:Ember');
        expect(bufferedActionTag({ type: 'useItem', itemKey: 'apple_red', targetId: 'ally-1' })).toBe('useItem:apple_red');
        expect(bufferedActionTag({ type: 'wait' })).toBe('wait');
    });

    it('drops an item pick whose item is gone, or whose partner is down — with the reason', () => {
        expect(bufferedActionDropLine({ type: 'useItem', itemKey: 'apple_red' }, world({ looseCount: () => 0 })))
            .toEqual({
                key: 'dungeon.log.buffer.dropped-item',
                params: { action: bufferedActionLabel({ type: 'useItem', itemKey: 'apple_red' }), item: 'Apple' },
            });
        expect(bufferedActionDropLine(
            { type: 'giveItem', itemKey: 'apple_red', targetId: 'ally-1' },
            world({ memberStanding: id => id !== 'ally-1' }),
        )?.key).toBe('dungeon.log.buffer.dropped-target');
        expect(bufferedActionDropLine({ type: 'useItem', itemKey: 'apple_red' }, world())).toBeNull();
    });

    it('names a queued Place and drops it once the item is gone (Discord 2026-12-17)', () => {
        expect(bufferedActionLabel({ type: 'placeItem', itemKey: 'apple_red' }))
            .toEqual({ key: 'dungeon.hud.buffer.kind.place', params: { item: 'Apple' } });
        expect(bufferedActionDropLine({ type: 'placeItem', itemKey: 'apple_red' }, world({ looseCount: () => 0 }))?.key)
            .toBe('dungeon.log.buffer.dropped-item');
        expect(bufferedActionDropLine({ type: 'placeItem', itemKey: 'apple_red' }, world())).toBeNull();
    });

    it('never drops an attack for its target: a move is aimed at a tile', () => {
        expect(bufferedActionDropLine({ type: 'attack', moveName: 'Ember' }, world({
            looseCount: () => 0, memberStanding: () => false,
        }))).toBeNull();
    });

    describe('a queued Take (ticket #3111)', () => {
        const take = { type: 'takeItem' as const, itemKey: 'power_band', targetId: 'ally-1' };

        it('is named for the item it was picked for', () => {
            expect(bufferedActionLabel(take)).toEqual({
                key: 'dungeon.hud.buffer.kind.take',
                params: { item: 'Power Band' },
            });
            expect(bufferedActionLabel({ type: 'takeItem', targetId: 'ally-1' }).key).toBe('dungeon.hud.buffer.kind.other');
        });

        it('still runs when the holder holds it, loose, with room for it', () => {
            expect(bufferedActionDropLine(take, world())).toBeNull();
        });

        it('drops when the holder no longer holds anything', () => {
            expect(bufferedActionDropLine(take, world({
                heldBy: () => ({ heldItem: null, sticky: false, name: 'Pikachu' }),
            }))).toEqual({ key: 'dungeon.log.item.take-nothing', params: { name: 'Pikachu' } });
        });

        it('drops when the held item got stuck', () => {
            expect(bufferedActionDropLine(take, world({
                heldBy: () => ({ heldItem: 'power_band', sticky: true, name: 'Pikachu' }),
            }))?.key).toBe('dungeon.log.item.stuck-held');
        });

        it('drops when the bag has no room for it any more', () => {
            expect(bufferedActionDropLine(take, world({ hasRoomFor: () => false }))).toEqual({
                key: 'dungeon.log.item.take-bag-full',
                params: { item: 'Power Band', name: 'Pikachu', used: 16, max: 16 },
            });
        });

        it("drops with the limit's line when the item reached its bag limit", () => {
            expect(bufferedActionDropLine(take, world({
                hasRoomFor: () => false,
                atLimit: () => true,
                heldBy: () => ({ heldItem: 'reviver_seed', sticky: false, name: 'Pikachu' }),
            }))?.key).toBe('dungeon.log.item.take-at-limit');
        });

        it('drops when the holder is down', () => {
            expect(bufferedActionDropLine(take, world({ memberStanding: () => false }))?.key)
                .toBe('dungeon.log.buffer.dropped-target');
        });
    });

    it('never drops a queued Fish: the engine refuses it for free', () => {
        expect(bufferedActionDropLine({ type: 'fish' }, world())).toBeNull();
    });

    it('drops a mega evolution the leader already went through', () => {
        expect(bufferedActionDropLine({ type: 'megaEvolve' }, world({ leaderIsMega: () => true }))?.key)
            .toBe('dungeon.log.buffer.dropped-invalid');
        expect(bufferedActionDropLine({ type: 'megaEvolve' }, world())).toBeNull();
    });
});
