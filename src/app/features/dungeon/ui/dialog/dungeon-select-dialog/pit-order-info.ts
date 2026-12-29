import { PIT_ORDER_DAILY, PIT_ORDER_FIXED } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { PIT_BOSS_INTERVAL, pitFloorDef } from '../../../../../shared/config/pit-config';
import { PIT_STRENGTH, parkedPitOrder, pitDeepClimb } from '../../../../../shared/lib/pit-order/pit-order';
import { dayKeyText } from '../../../../../shared/lib/time/day-key';

/** Who holds one trial of the Pit. */
interface TrialGuardian {
    readonly species: string;
    readonly floor: number;
}

/** What the Pit's panel says about its order of the day (doc 106 §7). */
export interface PitOrderInfo {
    /** Who guards today's first two trials. */
    readonly guardians: readonly [TrialGuardian, TrialGuardian];
    /** The day whose order the parked run keeps, in the player's words; null with none parked. */
    readonly parkedDay: string | null;
    /** Between which floors the run's wild Pokémon get much stronger; null for a parked run that keeps the strengths from before. */
    readonly deep: { readonly from: number; readonly to: number } | null;
}

export interface PitOrderAsk {
    /** The parked Pit run's row, when there is one: Enter resumes it. */
    readonly parked: Parameters<typeof parkedPitOrder>[0] | null;
    /** Would a run that begins now be on the order of the day for the whole party (`supportsPitOrder`)? */
    readonly alike: () => boolean;
    /** The game day. */
    readonly today: string;
    readonly locale: string;
}

/**
 * The order of the day as the panel tells it, or null when the run Enter
 * starts or resumes is on the main quest's order: the switch is off, a
 * teammate's game cannot lay the day's (`HubWorldScene.newPitOrder`), or the
 * parked run began before there was one. The panel's old words are true then.
 */
export function pitOrderInfo({ parked, alike, today, locale }: PitOrderAsk): PitOrderInfo | null {
    if (!BALANCE.pitOrder.enabled) return null;
    const kept = parked && parkedPitOrder(parked);
    if (kept ? (kept.pitRule ?? PIT_ORDER_FIXED) === PIT_ORDER_FIXED : !alike()) return null;
    const guardian = (floor: number): TrialGuardian => ({
        species: pitFloorDef(floor, { pitDay: today, pitRule: PIT_ORDER_DAILY }).boss.species,
        floor,
    });
    return {
        guardians: [guardian(PIT_BOSS_INTERVAL), guardian(2 * PIT_BOSS_INTERVAL)],
        parkedDay: kept?.pitDay ? dayKeyText(kept.pitDay, today, locale) : null,
        deep: pitDeepClimb(kept ?? { pitStrength: PIT_STRENGTH }),
    };
}
