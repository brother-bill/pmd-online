import { Injectable, inject } from '@angular/core';
import { hashString } from '@singularity/pmd-contracts';
import { SaveService } from '../../../core/services/save/save.service';
import { SyncService } from '../../../core/services/sync/sync.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { clampHomeTier } from '../../../shared/config/home.config';
import { resolveRoomEffects } from '../lib/room-effects';
import type { RoomLayout } from '../../../shared/lib/home-layout/placement';
import type { RoomMood } from '../../../shared/config/room-effects.config';
import { fusionLinks } from '../../../shared/lib/pokemon-data/fusions';
import type { PmdRosterEntry } from '../../../core/services/database/database.service';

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
    /** The partner inside a fusion (doc 113 §3). */
    | 'fused'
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
        return BALANCE.homeResidentsByTier[clampHomeTier(tier)];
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
     * on expedition, not evicted (doc 22 §7), so the id stays in the doc. So
     * does the partner inside a fusion, until the two are separated.
     */
    async residents(): Promise<PmdRosterEntry[]> {
        const [ids, roster] = await Promise.all([this.residentIds(), this.save.getRoster()]);
        const byId = new Map(roster.map(r => [r.id, r]));
        const { insideOf } = fusionLinks(roster);
        return ids
            .map(id => byId.get(id))
            .filter((entry): entry is PmdRosterEntry => !!entry && entry.partySlot === -1 && !insideOf.has(entry.id));
    }

    /** Storage-slot roster members who could move in. */
    async candidates(): Promise<PmdRosterEntry[]> {
        const [roster, ids, profile] = await Promise.all([
            this.save.getRoster(),
            this.residentIds(),
            this.save.getProfile(),
        ]);
        const resident = new Set(ids);
        const { insideOf } = fusionLinks(roster);
        return roster.filter(
            entry =>
                entry.partySlot === -1 &&
                !resident.has(entry.id) &&
                !insideOf.has(entry.id) &&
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
        if (fusionLinks(roster).insideOf.has(rosterId)) return { ok: false, reason: 'fused' };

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
    lineKey(
        entry: Pick<PmdRosterEntry, 'id'>,
        dayKey: string,
        roomOrLineCount: RoomLayout | number | undefined = undefined,
    ): string {
        const room = typeof roomOrLineCount === 'number' ? undefined : roomOrLineCount;
        const lineCount = typeof roomOrLineCount === 'number' ? roomOrLineCount : RESIDENT_LINES;
        const moods = RESIDENT_MOODS;
        const seed = hashString(`${dayKey}:${entry.id}`);
        const roomMood = resolveRoomEffects(room).mood;
        // In a room with a mood, its line is one of two: the rotation stays the other.
        if (roomMood && seed % 2 === 0) return ROOM_MOOD_LINES[roomMood];
        const mood = moods[seed % moods.length];
        const line = (Math.floor(seed / moods.length) % lineCount) + 1;
        return `story.home.resident.${mood}.${line}`;
    }

    /**
     * The line they say when talked to, their species' own where there is one:
     * a missing key renders AS the key (doc 14 §3), which is how "none" is told.
     */
    spokenKey(entry: Pick<PmdRosterEntry, 'id' | 'species'>, dayKey: string, translate: (key: string) => unknown, room?: RoomLayout): string {
        const base = this.lineKey(entry, dayKey, room);
        const variant = this.speciesVariantKey(base, entry.species);
        const text = translate(variant);
        return typeof text === 'string' && text !== variant ? variant : base;
    }

    speciesVariantKey(key: string, species: string): string {
        return `${key}.species_${species.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
    }
}

// Explicit keys keep this closed vocabulary in the i18n literal-key scan.
const ROOM_MOOD_LINES: Record<RoomMood, string> = {
    cosy: 'story.home.resident.room-mood.cosy',
    lively: 'story.home.resident.room-mood.lively',
    restful: 'story.home.resident.room-mood.restful',
    solemn: 'story.home.resident.room-mood.solemn',
};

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
