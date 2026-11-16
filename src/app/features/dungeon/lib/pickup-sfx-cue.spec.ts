import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../../shared/config/balance.config';
import { POKE_MONEY_ITEM_ID } from '../../../shared/config/item-registry';
import { PICKUP_SFX, pickupSfxFor } from '../../../shared/config/pickup-sfx.config';
import type { PickupSfx } from '../../../shared/config/pickup-sfx.config';
import { PickupSfxCue } from './pickup-sfx-cue';

/** A cue on a hand-wound clock, recording what it played. */
function makeCue() {
    let now = 1_000;
    const played: PickupSfx[] = [];
    const cue = new PickupSfxCue(sound => void played.push(sound), () => now);
    return { cue, played, advance: (ms: number) => void (now += ms) };
}

describe('the dungeon pickup sound', () => {
    it('is PMD’s coin jingle for Poké and its item chime for everything else', () => {
        expect(pickupSfxFor(POKE_MONEY_ITEM_ID)).toBe(PICKUP_SFX.money);
        expect(pickupSfxFor('oran_berry')).toBe(PICKUP_SFX.item);
        expect(PICKUP_SFX.money.key).toBe('DUN_Money');
        expect(PICKUP_SFX.item.key).toBe('DUN_Pick_Up');
    });

    it('sits at a battle one-shot’s level, never above full scale', () => {
        for (const { volume } of Object.values(PICKUP_SFX)) {
            expect(volume).toBeGreaterThan(0.4);
            expect(volume).toBeLessThanOrEqual(1);
        }
    });

    it('plays once per pickup', () => {
        const { cue, played, advance } = makeCue();
        cue.pickedUp('oran_berry');
        advance(400);
        cue.pickedUp('apple_red');
        advance(400);
        cue.pickedUp(POKE_MONEY_ITEM_ID);
        expect(played.map(sound => sound.key)).toEqual(['DUN_Pick_Up', 'DUN_Pick_Up', 'DUN_Money']);
    });

    it('collapses the same sound landing on the same moment into one', () => {
        const { cue, played, advance } = makeCue();
        cue.pickedUp('oran_berry');
        cue.pickedUp('apple_red');
        advance(BALANCE.pickupSfxMinGapMs - 1);
        cue.pickedUp('oran_berry');
        expect(played).toHaveLength(1);

        advance(1);
        cue.pickedUp('oran_berry');
        expect(played).toHaveLength(2);
    });

    it('lets coins and an item land together, since they are different sounds', () => {
        const { cue, played } = makeCue();
        cue.pickedUp('oran_berry');
        cue.pickedUp(POKE_MONEY_ITEM_ID);
        expect(played.map(sound => sound.key)).toEqual(['DUN_Pick_Up', 'DUN_Money']);
    });
});
