/**
 * Stadium nudges (doc 72 §6): mid-song, a dancer can SHAKE one friend's
 * screen (tap or pad-select their preview) or CHEER the whole floor. Both
 * are cosmetic — nothing here touches a score, a judgement or the clock —
 * and both are rate-limited twice: our own sends by a cooldown (so a player
 * cannot spam a friend), and every sender's arrivals by a sliding window (so
 * a modified client cannot either: whatever it sends, we play at most
 * `inboundPerSender` of them per `inboundWindowMs`).
 *
 * Pure, clock-injected, so the spec drives it with plain numbers.
 */
import { BALANCE } from '../../../config/balance.config';

export type RhythmNudgeAct = 'shake' | 'cheer';

export const RHYTHM_NUDGE_ACTS: readonly RhythmNudgeAct[] = ['shake', 'cheer'];

export interface RhythmNudgeConfig {
    shakeCooldownMs: number;
    anyCooldownMs: number;
    cheerCooldownMs: number;
    inboundPerSender: number;
    inboundWindowMs: number;
}

/** A nudge that reached us and passed the gate, for the overlay to play. */
export interface RhythmNudgeReceived {
    /** Increasing, so the overlay can restart its animation per nudge. */
    id: number;
    from: string;
    act: RhythmNudgeAct;
    atMs: number;
}

/** Our outbound cooldowns: one per shaken friend, one for cheering, and a short one across all. */
export class RhythmNudgeOutbox {
    private readonly shakenAt = new Map<string, number>();
    private cheeredAt = Number.NEGATIVE_INFINITY;
    private lastAnyAt = Number.NEGATIVE_INFINITY;

    constructor(private readonly cfg: RhythmNudgeConfig = BALANCE.stadiumNudge) {}

    /** When `act` (at `peerId`, for a shake) may next be sent; `<= nowMs` means now. */
    readyAt(act: RhythmNudgeAct, peerId?: string): number {
        const any = this.lastAnyAt + this.cfg.anyCooldownMs;
        const own =
            act === 'cheer'
                ? this.cheeredAt + this.cfg.cheerCooldownMs
                : (this.shakenAt.get(peerId ?? '') ?? Number.NEGATIVE_INFINITY) + this.cfg.shakeCooldownMs;
        return Math.max(any, own);
    }

    /** Spend the cooldown if it is ready; false (and nothing spent) if it is not. */
    take(act: RhythmNudgeAct, nowMs: number, peerId?: string): boolean {
        if (this.readyAt(act, peerId) > nowMs) return false;
        this.lastAnyAt = nowMs;
        if (act === 'cheer') this.cheeredAt = nowMs;
        else this.shakenAt.set(peerId ?? '', nowMs);
        return true;
    }

    reset(): void {
        this.shakenAt.clear();
        this.cheeredAt = Number.NEGATIVE_INFINITY;
        this.lastAnyAt = Number.NEGATIVE_INFINITY;
    }
}

/** Per sender, a sliding window of arrivals: at most `inboundPerSender` per `inboundWindowMs`. */
export class RhythmNudgeInbox {
    private readonly arrivals = new Map<string, number[]>();

    constructor(private readonly cfg: RhythmNudgeConfig = BALANCE.stadiumNudge) {}

    /** True if a nudge from `from` at `nowMs` is to be played (and counts it). */
    admit(from: string, nowMs: number): boolean {
        const since = nowMs - this.cfg.inboundWindowMs;
        const recent = (this.arrivals.get(from) ?? []).filter(at => at > since);
        if (recent.length >= this.cfg.inboundPerSender) {
            this.arrivals.set(from, recent);
            return false;
        }
        recent.push(nowMs);
        this.arrivals.set(from, recent);
        return true;
    }

    forget(from: string): void {
        this.arrivals.delete(from);
    }

    reset(): void {
        this.arrivals.clear();
    }
}
