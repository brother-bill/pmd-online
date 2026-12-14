import { describe, expect, it } from 'vitest';
import { CHASM_CREW, type DescentCrewMember } from '../../../story/config/story-descents.config';
import { isReplicatedEnemyId } from '../turn-system/entity-types';
import { bossFormeOf, isLaterBossFormeId } from './boss-phases';
import { bossWaveId, bossWaveOf, bossWavePlan, isLaterBossWaveId, waveFall } from './boss-waves';

describe('a descent crew in waves (doc 71 A4-5c)', () => {
    it('stands the Loyal Three one at a time in the slot beside Pecharunt, in the order Okidogi, Munkidori, Fezandipiti', () => {
        const plan = bossWavePlan(CHASM_CREW)!;
        expect(plan.slot).toBe(1);
        expect(plan.members.map(member => member.species)).toEqual(['Okidogi', 'Munkidori', 'Fezandipiti']);
        // Each wave keeps its place in the whole crew: its `loyal-mercy` scale and its shiny roll.
        expect(plan.crewIndex).toEqual([1, 2, 3]);
    });

    it('has no waves for a crew without them, or no crew', () => {
        const whole: DescentCrewMember[] = [
            { species: 'Pecharunt', dexNo: 1025 },
            { species: 'Okidogi', dexNo: 1014 },
        ];
        expect(bossWavePlan(whole)).toBeNull();
        expect(bossWavePlan(undefined)).toBeNull();
    });

    it('orders waves by their number, not by where they sit in the list', () => {
        const shuffled: DescentCrewMember[] = [
            { species: 'C', dexNo: 3, wave: 3 },
            { species: 'Boss', dexNo: 9 },
            { species: 'A', dexNo: 1, wave: 1 },
            { species: 'B', dexNo: 2, wave: 2 },
        ];
        const plan = bossWavePlan(shuffled)!;
        expect(plan.members.map(member => member.species)).toEqual(['A', 'B', 'C']);
        expect(plan.crewIndex).toEqual([2, 3, 0]);
        // The opening slots are the crew's order, less the later waves: [Boss, A].
        expect(plan.slot).toBe(1);
    });

    it('keeps the first wave on spawnBosses\' own id, names later ones apart, and keeps them all replicated', () => {
        expect(bossWaveId(1, 0)).toBe('boss-1');
        expect(bossWaveId(1, 1)).toBe('boss-1-wave-1');
        expect(bossWaveId(1, 2)).toBe('boss-1-wave-2');
        expect(bossWaveOf('boss-1')).toEqual({ slot: 1, wave: 0 });
        expect(bossWaveOf('boss-1-wave-2')).toEqual({ slot: 1, wave: 2 });
        expect(bossWaveOf('enemy-3')).toBeNull();
        expect(bossWaveOf('boss-0-forme-1')).toBeNull();
        expect(isLaterBossWaveId('boss-1')).toBe(false);
        expect(isLaterBossWaveId('boss-1-wave-1')).toBe(true);
        expect(isReplicatedEnemyId('boss-1-wave-2')).toBe(true);
        // The forme scheme does not read a wave's id as a forme of anything.
        expect(bossFormeOf('boss-1-wave-1')).toBeNull();
        expect(isLaterBossFormeId('boss-1-wave-1')).toBe(false);
    });

    it('reads a fall as the wave the fight is on, and names the next wave until the last', () => {
        const plan = bossWavePlan(CHASM_CREW)!;
        expect(waveFall(plan, 'boss-1', 0)).toEqual({ fell: 0, next: 1 });
        expect(waveFall(plan, 'boss-1-wave-1', 1)).toEqual({ fell: 1, next: 2 });
        expect(waveFall(plan, 'boss-1-wave-2', 2)).toEqual({ fell: 2, next: null });
    });

    it('ignores Pecharunt, an id already counted, and a wave the fight is not on', () => {
        const plan = bossWavePlan(CHASM_CREW)!;
        expect(waveFall(plan, 'boss-0', 0)).toBeNull();
        expect(waveFall(plan, 'boss-1', 1)).toBeNull();
        expect(waveFall(plan, 'boss-1-wave-2', 1)).toBeNull();
        expect(waveFall(plan, 'enemy-4', 0)).toBeNull();
    });
});
