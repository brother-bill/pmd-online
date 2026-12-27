import { DestroyRef, Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { BALANCE } from '../../../shared/config/balance.config';
import { crewRoomStep } from '../lib/kitchen/zosma-cafe-kitchen';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { PartySessionService } from '../../multiplayer/services/party-session.service';
import { OnlineConsentService } from '../../online-consent/services/online-consent.service';
import { CafeKitchenDriver } from './cafe-kitchen-driver';
import { RestaurantLobbyService } from './restaurant-lobby.service';
import { RestaurantSessionService } from './restaurant-session.service';
import { ZosmaCafeService } from './zosma-cafe.service';

/**
 * The Zosma café's kitchen on this client (#4189, doc 75 §3, §6.4): the crew
 * cooks the visitors' orders in the shipped shift, over its own P2P room.
 *
 * - **The crew's room** (§3.2, R1). The relay sends crew members a party
 *   code (`ZosmaCafeService.crewCode`). `joinCrew()` joins it, after "You'll
 *   leave your party" when there is a party to leave. From then on the room
 *   is followed between services only (`crewRoomStep`): a new head chef's
 *   code, or no longer being crew, waits until the shift on the stove ends.
 * - **The chef's table** (§3.6, S1). While this party is the crew's, the
 *   lobby's card is the café's (its room, its menu, one service, no run)
 *   and only crew members sit (`RestaurantLobbyService.setCafeCard`).
 * - **The shift** (§3.5). A party kitchen in the crew's room is stepped by
 *   `CafeKitchenDriver`: the kitchen host injects the relay's orders as
 *   guests and drops the cancelled ones; one crew member marks each order
 *   cooking, ready and served as the sim gets there. The sim's host is
 *   `electHost()`'s, never the head chef's, so a head-chef handover moves
 *   neither the sim nor the marks' source of truth (§3.3, H1).
 *
 * Everything here is off with `BALANCE.worldCafe` off, outside a world, and
 * outside the café's room: there is no café state then, so no crew code, no
 * card and nothing to drive.
 */
@Injectable({ providedIn: 'root' })
export class ZosmaCafeKitchenService {
    private readonly cafeSvc = inject(ZosmaCafeService);
    private readonly party = inject(PartySessionService);
    private readonly kitchen = inject(RestaurantSessionService);
    private readonly lobby = inject(RestaurantLobbyService);
    private readonly dialogs = inject(DialogService);
    private readonly trans = inject(TranslationService);
    private readonly crashReports = inject(CrashReportService);
    private readonly consent = inject(OnlineConsentService);

    /** The crew room this client joined and follows, or `null`. */
    private readonly joined = signal<string | null>(null);
    /** A join or leave of the crew room is in flight. */
    private readonly moving = signal(false);

    /** This party is the café crew's room (joined through `joinCrew`, and still in it). */
    readonly inCrewKitchen = computed(() => {
        const joined = this.joined();
        return joined !== null && this.party.shareCode() === joined;
    });
    /** The crew has a room this client is not in yet: the counter offers "Go to the crew's kitchen". */
    readonly canJoinCrew = computed(() => {
        const code = this.cafeSvc.crewCode();
        return code !== null && this.party.shareCode() !== code && !this.moving();
    });

    private readonly driver = new CafeKitchenDriver({
        cafe: () => (this.inCrewKitchen() ? this.cafeSvc.cafe() : null),
        widOf: peer => this.widOf(peer),
        present: peer => this.party.isPartyPeer(peer),
        speciesOf: worldPeer => this.party.worldPeerSpecies(worldPeer),
        mark: mark => this.cafeSvc.markOrder(mark.order, mark.st),
        clock: () => performance.now(),
    });

    constructor() {
        // The chef's table follows the crew's room: the café's card and the
        // crew-only seats while in it, the party's own table otherwise.
        effect(() => {
            const on = this.inCrewKitchen();
            const menu = this.cafeSvc.menu();
            untracked(() => {
                const cookable = menu.length >= BALANCE.restaurantLobby.menuMin;
                this.lobby.setCafeCard(on && cookable ? { menu } : null, peer => this.isCrewPeer(peer));
            });
        });
        const timer = setInterval(() => this.step(), BALANCE.worldCafeKitchen.stepMs);
        inject(DestroyRef).onDestroy(() => {
            clearInterval(timer);
            this.lobby.setCafeCard(null);
        });
    }

    /**
     * Go to the crew's kitchen: join the room the relay gave the crew, after
     * a confirm when that means leaving a party with other people in it.
     * Resolves whether this client is in it now.
     *
     * The press goes through the online-play gate (`OnlineConsentService`)
     * first, as every P2P room a player opens does. Following the crew
     * between services (`follow`) does not ask: it only runs for a player
     * standing in Zosma, whose world ticket api-time minted only after the
     * notice was accepted.
     */
    async joinCrew(): Promise<boolean> {
        const code = this.cafeSvc.crewCode();
        if (code === null || this.moving()) return false;
        if (this.party.shareCode() === code) {
            this.joined.set(code);
            return true;
        }
        if (this.party.isActive() && this.party.peers().length > 0) {
            const yes = await this.dialogs.confirm({
                title: this.t('story.zosma.cafe.kitchen.confirmTitle'),
                body: this.t('story.zosma.cafe.kitchen.confirmBody'),
                confirmLabel: this.t('story.zosma.cafe.kitchen.confirm'),
                cancelLabel: this.t('story.zosma.cafe.kitchen.cancel'),
                defaultTo: 'cancel',
            });
            if (!yes || this.cafeSvc.crewCode() !== code) return false;
        }
        if (!this.consent.allowedNow() && (!(await this.consent.gate()) || this.cafeSvc.crewCode() !== code)) return false;
        return this.move(code);
    }

    /**
     * The café's head chef as this party knows them (their PARTY peer id), or
     * `null` outside the crew's kitchen and while they are not in its room.
     * Who the kitchen bar tags and who picks the song: in the crew's kitchen
     * "head chef" is whoever runs the café, not whoever hosts the shift.
     */
    headChefPeer(): string | null {
        const chef = this.inCrewKitchen() ? this.cafeSvc.cafe()?.chef?.peer : undefined;
        if (chef === undefined) return null;
        if (chef === this.party.worldSelfId()) return this.party.selfId;
        return this.party.peers().find(entry => entry.wid === chef)?.peerId ?? null;
    }

    /** A party peer is on the café's crew: their presence `wid` (ours: our world id) is in `crew`. */
    private isCrewPeer(peer: string): boolean {
        const wid = this.widOf(peer);
        return wid !== null && (this.cafeSvc.cafe()?.crew ?? []).includes(wid);
    }

    /** A party peer's world id: ours, or the one their presence says. */
    private widOf(peer: string): string | null {
        if (peer === this.party.selfId) return this.party.worldSelfId();
        return this.party.peers().find(entry => entry.peerId === peer)?.wid || null;
    }

    private step(): void {
        if (!BALANCE.worldCafe) return;
        this.follow();
        const seat = this.kitchen.seat();
        if (seat && this.kitchen.partyKitchen && this.inCrewKitchen()) this.driver.step(seat);
    }

    /** Between services, follow the crew's room or leave it (`crewRoomStep`). */
    private follow(): void {
        if (this.moving()) return;
        const phase = this.kitchen.current()?.phase;
        const role = this.cafeSvc.role();
        const next = crewRoomStep({
            joined: this.joined(),
            party: this.party.shareCode(),
            code: this.cafeSvc.crewCode(),
            crew: role === 'cook' || role === 'headChef',
            cooking: this.kitchen.active && phase !== undefined && phase !== 'ended' && phase !== 'over',
        });
        switch (next.kind) {
            case 'stay':
                return;
            case 'forget':
                this.joined.set(null);
                return;
            case 'join':
                this.move(next.code).catch(this.crashReports.reportRejection('ZosmaCafeKitchen.follow'));
                return;
            case 'leave':
                // The shift on screen has ended (its results stay readable):
                // nothing it does needs the room any more.
                this.joined.set(null);
                this.moving.set(true);
                this.party
                    .leaveParty()
                    .catch(this.crashReports.reportRejection('ZosmaCafeKitchen.leave'))
                    .finally(() => this.moving.set(false));
                return;
        }
    }

    private async move(code: string): Promise<boolean> {
        this.moving.set(true);
        try {
            const ok = await this.party.joinParty(code);
            this.joined.set(ok ? code : null);
            return ok;
        } finally {
            this.moving.set(false);
        }
    }

    private t(key: string): string {
        return String(this.trans.instant(key));
    }
}
