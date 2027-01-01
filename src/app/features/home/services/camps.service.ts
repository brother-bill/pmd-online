import { Injectable, inject } from '@angular/core';
import { SaveService } from '../../../core/services/save/save.service';
import { SyncService } from '../../../core/services/sync/sync.service';
import { HomeResidentsService } from './home-residents.service';
import { FRIEND_AREA_SLUGS, friendAreaPrice, type FriendAreaSlug } from '../../../shared/lib/camp-housing/camps.config';
import { housingContext, housingFor, pleaSpeaksFor, unaskedHomeless } from '../../../shared/lib/camp-housing/camp-housing';
import { fusionLinks } from '../../../shared/lib/pokemon-data/fusions';
import { newestRecruitFirst } from '../../../shared/lib/roster/recruit-order';
import type { PmdRosterEntry } from '../../../core/services/database/database.service';

/** One camp as the Friend Areas list shows it. */
export interface CampView {
    readonly slug: FriendAreaSlug;
    readonly price: number;
    readonly owned: boolean;
    /** Who lives there now: resting, housed, not living in the house. */
    readonly residents: readonly PmdRosterEntry[];
    /** Who is waiting for this camp to be bought. */
    readonly waiting: readonly PmdRosterEntry[];
}

export type CampPurchase = 'bought' | 'owned' | 'short';

/**
 * Friend Areas as base camps (doc 65): the reads the Wares row, the plot's
 * sign, the camp scene and the hub's "I need a home" plea share.
 *
 * Ownership and the party gate live in the save (`SaveService.buyCamp`,
 * `moveToParty`); this service only arranges the roster by camp.
 */
@Injectable({ providedIn: 'root' })
export class CampsService {
    private readonly save = inject(SaveService);
    private readonly sync = inject(SyncService);
    private readonly house = inject(HomeResidentsService);

    /** Every camp, with who lives in it and who is waiting for it. The partner inside a fusion does neither. */
    async views(): Promise<CampView[]> {
        const roster = await this.save.getRoster();
        const context = await this.save.campHousing(roster);
        const inHouse = new Set(await this.house.residentIds());
        const residents = new Map<FriendAreaSlug, PmdRosterEntry[]>();
        const waiting = new Map<FriendAreaSlug, PmdRosterEntry[]>();
        for (const entry of newestFirst(outsideFusions(roster))) {
            if (entry.partySlot >= 0) continue;
            const home = housingFor(entry, context);
            if (!home.housed) push(waiting, home.habitat, entry);
            else if (context.owned.has(home.habitat) && !inHouse.has(entry.id)) push(residents, home.habitat, entry);
        }
        return FRIEND_AREA_SLUGS.map(slug => ({
            slug,
            price: friendAreaPrice(slug),
            owned: context.owned.has(slug),
            residents: residents.get(slug) ?? [],
            waiting: waiting.get(slug) ?? [],
        }));
    }

    /** The camp's residents, newest first. Empty for a camp not owned. */
    async residentsOf(slug: FriendAreaSlug): Promise<PmdRosterEntry[]> {
        return [...((await this.views()).find(view => view.slug === slug)?.residents ?? [])];
    }

    /** Debit and deed in one write; a sync checkpoint when it landed. */
    async buy(slug: FriendAreaSlug): Promise<CampPurchase> {
        const result = await this.save.buyCamp(slug, friendAreaPrice(slug));
        if (result === 'bought') this.sync.markDirty();
        return result;
    }

    /**
     * A plea has been heard since this page loaded. The square asks for a
     * home at most once a play session (Discord 2026-12-08: a recruit asking
     * on every walk back from the pond read as nagging); the rest wait for
     * the next session, and the Register lists them meanwhile.
     */
    private pleadedThisSession = false;

    /**
     * The next homeless recruit who has not yet asked for its home — the
     * newest — or null, and null once a plea has been heard this session.
     * Asking is once per recruit, and one plea speaks for every recruit
     * waiting for the same camp (`markAsked`).
     */
    async nextPlea(): Promise<PmdRosterEntry | null> {
        if (this.pleadedThisSession) return null;
        const roster = await this.save.getRoster();
        await this.save.ensureCampLedger(roster);
        return unaskedHomeless(outsideFusions(roster), await this.save.getProfile())[0] ?? null;
    }

    /** `recruit` is asking now: it, and every other waiter for its camp, never asks again. */
    async markAsked(recruit: Pick<PmdRosterEntry, 'id' | 'species'>): Promise<void> {
        this.pleadedThisSession = true;
        const roster = outsideFusions(await this.save.getRoster());
        await this.save.markCampAsked(pleaSpeaksFor(recruit, roster, await this.save.getProfile()));
        this.sync.markDirty();
    }

    /** Does this member have a home (or is it already in the party)? */
    async housed(entry: PmdRosterEntry): Promise<boolean> {
        if (entry.partySlot >= 0) return true;
        return housingFor(entry, housingContext(await this.save.getProfile())).housed;
    }
}

/** Everyone but the partners inside a fusion, who stand nowhere until they are separated (doc 113 §3). */
function outsideFusions(roster: readonly PmdRosterEntry[]): readonly PmdRosterEntry[] {
    const { insideOf } = fusionLinks(roster);
    return insideOf.size === 0 ? roster : roster.filter(entry => !insideOf.has(entry.id));
}

function newestFirst(roster: readonly PmdRosterEntry[]): PmdRosterEntry[] {
    return [...roster].sort(newestRecruitFirst);
}

function push<K, V>(map: Map<K, V[]>, key: K, value: V): void {
    const list = map.get(key);
    if (list) list.push(value);
    else map.set(key, [value]);
}
