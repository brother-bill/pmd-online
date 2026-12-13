import { describe, expect, it, vi } from 'vitest';
import type { MoveSlotSnapshot } from '../../lib/turn-system';
import { castMoveSlot, moveCastRefusal } from './move-cast';

/**
 * The quick casters' one guard (move-cast.ts), shared by the move cards and
 * the move wheel. A slot out of PP is not refused any more (#6373 part 2,
 * option A): it reports `'restore'` and submits nothing, and the caller
 * offers the restore page. Every other shut slot is refused exactly as
 * before.
 */

const EMBER: MoveSlotSnapshot = { name: 'Ember', currentPp: 10, maxPp: 25 };
const DRY: MoveSlotSnapshot = { ...EMBER, currentPp: 0 };

function deps(shouldAsk = false) {
    const submitAction = vi.fn();
    const friendlyFire = { shouldAsk: vi.fn(() => shouldAsk), confirm: vi.fn(() => Promise.resolve(true)) };
    return { submitAction, friendlyFire, deps: { friendlyFire, actions: { submitAction } } };
}

describe('castMoveSlot', () => {
    it('reports a slot out of PP as a restore, and submits nothing', () => {
        const { submitAction, friendlyFire, deps: d } = deps(true);
        expect(moveCastRefusal(DRY)).toBe('no-pp');
        expect(castMoveSlot(DRY, d)).toBe('restore');
        expect(castMoveSlot({ ...DRY, alliesInBlast: 2 }, d)).toBe('restore');
        expect(submitAction).not.toHaveBeenCalled();
        expect(friendlyFire.shouldAsk).not.toHaveBeenCalled();
        expect(friendlyFire.confirm).not.toHaveBeenCalled();
    });

    it('still refuses a sealed, a locked or an empty slot, even one out of PP too', () => {
        const { submitAction, deps: d } = deps();
        expect(castMoveSlot({ ...DRY, sealed: true }, d)).toBe('refused');
        expect(castMoveSlot({ ...DRY, lockedBy: 'taunt' }, d)).toBe('refused');
        expect(castMoveSlot({ ...EMBER, sealed: true }, d)).toBe('refused');
        expect(castMoveSlot({ ...EMBER, lockedBy: 'disable' }, d)).toBe('refused');
        expect(castMoveSlot(null, d)).toBe('refused');
        expect(castMoveSlot(undefined, d)).toBe('refused');
        expect(submitAction).not.toHaveBeenCalled();
    });

    it('casts a ready slot through submitAction', () => {
        const { submitAction, deps: d } = deps();
        expect(castMoveSlot(EMBER, d)).toBe('cast');
        expect(submitAction).toHaveBeenCalledExactlyOnceWith({ type: 'attack', moveName: 'Ember' });
    });

    it('asks first when teammates stand in the blast, and casts on yes', async () => {
        const { submitAction, friendlyFire, deps: d } = deps(true);
        expect(castMoveSlot({ ...EMBER, alliesInBlast: 1 }, d)).toBe('confirming');
        expect(friendlyFire.confirm).toHaveBeenCalledWith('Ember', 1);
        await Promise.resolve();
        expect(submitAction).toHaveBeenCalledWith({ type: 'attack', moveName: 'Ember' });
    });
});
