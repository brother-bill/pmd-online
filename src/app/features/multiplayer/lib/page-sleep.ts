import { BALANCE } from '../../../shared/config/balance.config';

/**
 * Did OUR page stand still (a locked phone, a tab the browser froze) for long
 * enough that the party may have let us go (`PartySessionService.letSilentPeerGo`)?
 * Nothing says so directly: a frozen page runs no timer, so it is read off the
 * gap between two beats of the presence heartbeat.
 */
export class PageSleep {
    private lastBeat: number | null = null;
    private wokeAt: number | null = null;

    beat(now: number): void {
        if (this.gapAt(now)) this.wokeAt = now;
        this.lastBeat = now;
    }

    /** How long the page has been awake since such a sleep; 0 before its first beat on waking; null when it had none. */
    awakeFor(now: number): number | null {
        if (this.gapAt(now)) return 0;
        return this.wokeAt === null ? null : now - this.wokeAt;
    }

    reset(): void {
        this.lastBeat = null;
        this.wokeAt = null;
    }

    private gapAt(now: number): boolean {
        return this.lastBeat !== null && now - this.lastBeat > BALANCE.partyPingStaleMs;
    }
}
