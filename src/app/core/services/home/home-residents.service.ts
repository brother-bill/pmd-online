import { Injectable, inject } from '@angular/core';
import { SaveService } from '../save/save.service';
import { SyncService } from '../sync/sync.service';
import { BALANCE } from '../../../shared/config/balance.config';
import type { PmdRosterEntry } from '../database/database.service';

/**
 * Residents (design doc 22 §7): roster Pokémon who live at the house.
 *
 * "A house with nobody in it is a diorama." Residents are PURELY cosmetic —
 * no stat, XP or belly effect — so the house is never a chore, and the
 * roster entry itself gains nothing: `resident` is derived from the home
 * doc, which is why this needed no schema bump on `pmdRoster`.
 */

export type ResidentRefusal =
    | 'in-party'
    | 'is-partner'
    | 'house-full'
    | 'already-resident'
    | 'not-found';

export type ResidentResult = { ok: true } | { ok: false; reason: ResidentRefusal };

/** i18n key for a refusal — announced, never only shown. */
export function residentRefusalKey(reason: ResidentRefusal): string {
    return `story.home.residents.refused.${reason}`;
}

@Injectable({ providedIn: 'root' })
export class HomeResidentsService {
    private readonly save = inject(SaveService);
    private readonly sync = inject(SyncService);

    /** How many residents this tier's house holds (doc 22 §9). */
    capacityFor(tier: number): number {
        const table = BALANCE.homeResidentsByTier;
        const clamped = Math.max(0, Math.min(table.length - 1, Math.floor(tier)));
        return table[clamped];
    }

    async capacity(): Promise<number> {
        const home = await this.save.getHome();
        return this.capacityFor(home.tier ?? 0);
    }

    /** Resident roster ids, filtered to entries that still exist. */
    async residentIds(): Promise<string[]> {
        const [home, roster] = await Promise.all([this.save.getHome(), this.save.getRoster()]);
        const known = new Set(roster.map(r => r.id));
        return asIds(home.residents).filter(id => known.has(id));
    }

    /**
     * The roster entries currently living at home. A resident taken back
     * into the party leaves the house VIEW without losing its room — it is
     * on expedition, not evicted (doc 22 §7), so the id stays in the doc.
     */
    async residents(): Promise<PmdRosterEntry[]> {
        const [ids, roster] = await Promise.all([this.residentIds(), this.save.getRoster()]);
        const byId = new Map(roster.map(r => [r.id, r]));
        return ids
            .map(id => byId.get(id))
            .filter((entry): entry is PmdRosterEntry => !!entry && entry.partySlot === -1);
    }

    /** Storage-slot roster members who could move in. */
    async candidates(): Promise<PmdRosterEntry[]> {
        const [roster, ids, profile] = await Promise.all([
            this.save.getRoster(),
            this.residentIds(),
            this.save.getProfile(),
        ]);
        const resident = new Set(ids);
        return roster.filter(
            entry =>
                entry.partySlot === -1 &&
                !resident.has(entry.id) &&
                entry.id !== profile.partnerRosterId,
        );
    }

    async assign(rosterId: string): Promise<ResidentResult> {
        const [home, roster, profile] = await Promise.all([
            this.save.getHome(),
            this.save.getRoster(),
            this.save.getProfile(),
        ]);
        const entry = roster.find(r => r.id === rosterId);
        if (!entry) return { ok: false, reason: 'not-found' };
        // Party members are on expedition by definition (doc 22 §7)
        if (entry.partySlot !== -1) return { ok: false, reason: 'in-party' };
        // The Partner clings (doc 13 §2) — refused with a line, not silently
        if (profile.partnerRosterId === rosterId) return { ok: false, reason: 'is-partner' };

        const ids = asIds(home.residents);
        if (ids.includes(rosterId)) return { ok: false, reason: 'already-resident' };
        if (ids.length >= this.capacityFor(home.tier ?? 0)) {
            return { ok: false, reason: 'house-full' };
        }

        await this.save.updateHome({ residents: [...ids, rosterId] });
        this.sync.markDirty();
        return { ok: true };
    }

    async remove(rosterId: string): Promise<boolean> {
        const home = await this.save.getHome();
        const ids = asIds(home.residents);
        if (!ids.includes(rosterId)) return false;
        await this.save.updateHome({ residents: ids.filter(id => id !== rosterId) });
        this.sync.markDirty();
        return true;
    }

    /**
     * One line, chosen by the day key so moods rotate without any code
     * (doc 22 §7). Species variants follow doc 13 §13: the caller tries
     * `<key>.species_<slug>` first and falls back to the plain key.
     */
    lineKey(entry: PmdRosterEntry, dayKey: string, lineCount = RESIDENT_LINES): string {
        const moods = RESIDENT_MOODS;
        const seed = hash(`${dayKey}:${entry.id}`);
        const mood = moods[seed % moods.length];
        const line = (Math.floor(seed / moods.length) % lineCount) + 1;
        return `story.home.resident.${mood}.${line}`;
    }

    speciesVariantKey(key: string, species: string): string {
        return `${key}.species_${species.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
    }
}

/** Moods rotate on the day key; adding one is content, not code. */
export const RESIDENT_MOODS = ['settled', 'restless', 'fond'] as const;
export const RESIDENT_LINES = 2;

/** T2a stored `residents` untyped; doc 22 §4 says roster ids. Read both. */
function asIds(value: unknown): string[] {
    if (!Array.isArray(value)) return [];
    return value
        .map(entry => (typeof entry === 'string' ? entry : (entry as { id?: unknown })?.id))
        .filter((id): id is string => typeof id === 'string');
}

function hash(text: string): number {
    let h = 2166136261;
    for (let i = 0; i < text.length; i++) {
        h ^= text.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return h >>> 0;
}
