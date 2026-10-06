import { describe, expect, it } from 'vitest';
import { bufferedActionDropLine, bufferedActionLabel, bufferedActionTag, type BufferedActionWorld } from './buffered-action';

/** The buffered action's name and its "can it still run?" check (co-op ticket 2026-10-06). */
describe('buffered action helpers', () => {
    const world = (over: Partial<BufferedActionWorld> = {}): BufferedActionWorld => ({
        looseCount: () => 1,
        memberStanding: () => true,
        leaderIsMega: () => false,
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

    it('never drops an attack for its target: a move is aimed at a tile', () => {
        expect(bufferedActionDropLine({ type: 'attack', moveName: 'Ember' }, world({
            looseCount: () => 0, memberStanding: () => false,
        }))).toBeNull();
    });

    it('drops a mega evolution the leader already went through', () => {
        expect(bufferedActionDropLine({ type: 'megaEvolve' }, world({ leaderIsMega: () => true }))?.key)
            .toBe('dungeon.log.buffer.dropped-invalid');
        expect(bufferedActionDropLine({ type: 'megaEvolve' }, world())).toBeNull();
    });
});
