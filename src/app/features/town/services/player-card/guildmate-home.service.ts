import { Injectable, inject, signal } from '@angular/core';
import type { PlayerCard } from '@singularity/pmd-contracts';
import { PmdAuthService } from '../../../../core/services/auth/pmd-auth.service';
import { GAME_CLOCK } from '../../../../core/services/clock/game-clock';
import { isRecord } from '../../../../shared/lib/util/is-record';
import { HomeService } from '../../../home/services/home.service';
import { HomeVisitRequestService } from '../../../home/services/home-visit-request.service';
import { friendCardName } from '../../../multiplayer/ui/dialog/friend-action/friend-action.component';

/** When this account last set out for each guildmate's home, on this device: `{ [userId]: ms }`. */
const VISITS_KEY = 'pmd.guild.homeVisits.';

/**
 * Visit home on a guildmate's player card (doc 102 §4 idea 1) and on the
 * Guild's list of homes (idea 6): whether their door is open to this player,
 * and the walk there. The door is api-time's to answer
 * (`HomeService.fetchVisitHome`), which says the same of a closed home as of
 * none, so the card does too.
 *
 * It remembers when each visit set out, so a home can say it has changed
 * since. Per account and per device, in localStorage: a note for this player
 * alone, never sent, and losing it only drops the mark.
 */
@Injectable({ providedIn: 'root' })
export class GuildmateHomeService {
    private readonly homes = inject(HomeService);
    private readonly visits = inject(HomeVisitRequestService);
    private readonly auth = inject(PmdAuthService);
    private readonly clock = inject(GAME_CLOCK);

    /** Moves on every visit, so a computed that asks `changedSinceVisit` asks again. */
    private readonly visited = signal(0);

    /** Is their home open to me now? False for closed, none, or no answer. Never rejects. */
    async isOpen(player: Pick<PlayerCard, 'userId'>): Promise<boolean> {
        return (await this.homes.fetchHome(String(player.userId))) !== null;
    }

    /** Walk home and on to theirs, as the Friends list's Visit does. */
    visit(player: Readonly<PlayerCard>): Promise<void> {
        this.noteVisit(player.userId);
        return this.visits.request({ kind: 'async', userId: String(player.userId), teamName: friendCardName(player) });
    }

    /** Was their home, last uploaded at `updatedAt`, changed since I last set out for it? False when I never have. */
    changedSinceVisit(player: Pick<PlayerCard, 'userId'>, updatedAt: string): boolean {
        this.visited();
        const at = this.readVisits()[player.userId];
        return typeof at === 'number' && Date.parse(updatedAt) > at;
    }

    private noteVisit(userId: number): void {
        const key = this.key();
        if (key === null) return;
        try {
            localStorage.setItem(key, JSON.stringify({ ...this.readVisits(), [userId]: this.clock.now().getTime() }));
        } catch {
            /* storage full or blocked: no mark next time */
        }
        this.visited.update(n => n + 1);
    }

    private readVisits(): Record<string, unknown> {
        const key = this.key();
        if (key === null) return {};
        try {
            const stored: unknown = JSON.parse(localStorage.getItem(key) ?? '{}');
            return isRecord(stored) ? stored : {};
        } catch {
            return {};
        }
    }

    private key(): string | null {
        const id = this.auth.user()?.id;
        return id === undefined ? null : `${VISITS_KEY}${id}`;
    }
}
