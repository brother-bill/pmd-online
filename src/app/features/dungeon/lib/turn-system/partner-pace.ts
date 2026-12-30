import { BALANCE } from '../../../../shared/config/balance.config';

/**
 * How fast a partner phase plays its hits (owner 2026-12-29).
 *
 * Partners strike one after another, so linked chains and multi-hit moves
 * add up while the leader waits. A phase plays at its usual speed for
 * `BALANCE.partnerPhasePace.fullSpeedMs`; every swing, flight, flash and
 * faint that starts after that plays `rate` times as fast, until the phase
 * ends. Still one at a time: nothing is batched or skipped.
 *
 * Pictures and waits only. No rule reads it, it draws no RNG, and nothing
 * of it goes on the party wire: each screen times its own partners.
 *
 * `clock` leaves out the time the game waits on the player
 * (`RoundTrace.now`), so a window read for ten seconds speeds nothing up.
 */
export class PartnerPhasePace {
    private began: number | null = null;

    constructor(private readonly clock: () => number) {}

    /** The first partner of the phase is about to strike. */
    begin(): void {
        this.began = this.clock();
    }

    end(): void {
        this.began = null;
    }

    /** What a hit starting now plays at: 1 is the usual speed, 2 twice as fast. Always 1 outside a phase. */
    rate(): number {
        if (this.began === null) return 1;
        const { fullSpeedMs, rate } = BALANCE.partnerPhasePace;
        return this.clock() - this.began >= fullSpeedMs ? rate : 1;
    }
}
