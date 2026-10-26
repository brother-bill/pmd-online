import { Injectable, inject } from '@angular/core';
import { SaveService } from '../save/save.service';
import { SyncService } from '../sync/sync.service';
import { HomeResidentsService } from './home-residents.service';
import { CAMP_SLUGS, campPrice, campVisitable, type CampSlug } from '../../../shared/config/camps.config';
import { housingContext, housingFor, unaskedHomeless } from '../../../shared/lib/camps/camp-housing';
import type { PmdRosterEntry } from '../database/database.service';

/** One camp as the Friend Areas list shows it. */
export interface CampView {
    readonly slug: CampSlug;
    readonly price: number;
    readonly owned: boolean;
    /** Has a walkable map (`campVisitable`). */
    readonly visitable: boolean;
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

    /** Every camp, with who lives in it and who is waiting for it. */
    async views(): Promise<CampView[]> {
        const roster = await this.save.getRoster();
        const context = await this.save.campHousing(roster);
        const inHouse = new Set(await this.house.residentIds());
        const residents = new Map<CampSlug, PmdRosterEntry[]>();
        const waiting = new Map<CampSlug, PmdRosterEntry[]>();
        for (const entry of newestFirst(roster)) {
            if (entry.partySlot >= 0) continue;
            const home = housingFor(entry, context);
            if (!home.housed) push(waiting, home.habitat, entry);
            else if (context.owned.has(home.habitat) && !inHouse.has(entry.id)) push(residents, home.habitat, entry);
        }
        return CAMP_SLUGS.map(slug => ({
            slug,
            price: campPrice(slug),
            owned: context.owned.has(slug),
            visitable: campVisitable(slug),
            residents: residents.get(slug) ?? [],
            waiting: waiting.get(slug) ?? [],
        }));
    }

    /** The camp's residents, newest first. Empty for a camp not owned. */
    async residentsOf(slug: CampSlug): Promise<PmdRosterEntry[]> {
        return [...((await this.views()).find(view => view.slug === slug)?.residents ?? [])];
    }

    /** Debit and deed in one write; a sync checkpoint when it landed. */
    async buy(slug: CampSlug): Promise<CampPurchase> {
        const result = await this.save.buyCamp(slug, campPrice(slug));
        if (result === 'bought') this.sync.markDirty();
        return result;
    }

    /**
     * The next homeless recruit who has not yet asked for its home — the
     * newest — or null. Asking is once per recruit (`markAsked`).
     */
    async nextPlea(): Promise<PmdRosterEntry | null> {
        const roster = await this.save.getRoster();
        await this.save.ensureCampLedger(roster);
        return unaskedHomeless(roster, await this.save.getProfile())[0] ?? null;
    }

    async markAsked(rosterId: string): Promise<void> {
        await this.save.markCampAsked(rosterId);
        this.sync.markDirty();
    }

    /** Does this member have a home (or is it already in the party)? */
    async housed(entry: PmdRosterEntry): Promise<boolean> {
        if (entry.partySlot >= 0) return true;
        return housingFor(entry, housingContext(await this.save.getProfile())).housed;
    }
}

function newestFirst(roster: readonly PmdRosterEntry[]): PmdRosterEntry[] {
    return [...roster].sort((a, b) => (b.recruitedAt ?? '').localeCompare(a.recruitedAt ?? ''));
}

function push<K, V>(map: Map<K, V[]>, key: K, value: V): void {
    const list = map.get(key);
    if (list) list.push(value);
    else map.set(key, [value]);
}
