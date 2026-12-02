import { Injectable, computed, signal } from '@angular/core';
import type { AccessorySlot } from '../../../../shared/lib/sprites/accessory-pose';
import type { Direction8 } from '../../../../shared/types/grid';
import {
    exportCosmeticNudges,
    nudgeCount,
    parseCosmeticNudges,
    withNudge,
    withoutNudge,
} from '../../lib/cosmetics-preview/cosmetics-preview';
import type { CosmeticFacingNudges, CosmeticNudgeExport, CosmeticNudges } from '../../lib/cosmetics-preview/cosmetics-preview';

/** Where the cosmetics preview keeps the owner's nudges (this browser only). */
export const COSMETIC_NUDGES_KEY = 'pmd.devTools.cosmeticNudges.v1';

/**
 * The owner's cosmetic nudges, kept in localStorage under
 * `COSMETIC_NUDGES_KEY` (the Music page's notebook, `MusicNotesService`,
 * for the same reason): they are the owner's notes for the placement
 * audit, not game state, so they are not in the save and change nothing a
 * player sees. Export is how they reach the operator, who folds them into
 * `accessories.config.ts`. Every read and write is wrapped: blocked storage
 * keeps the nudges for this page only.
 */
@Injectable({ providedIn: 'root' })
export class CosmeticNudgesService {
    private readonly store = signal<CosmeticNudges>(this.load());

    readonly nudges = this.store.asReadonly();
    readonly count = computed(() => nudgeCount(this.store()));

    /** One species and slot's nudges, by facing. */
    facings(species: string, slot: AccessorySlot): CosmeticFacingNudges | undefined {
        return this.store()[species]?.[slot];
    }

    nudge(species: string, slot: AccessorySlot, facing: Direction8, delta: { dx: number; dy: number }, seenWith?: string): void {
        this.write(withNudge(this.store(), species, slot, facing, delta, seenWith));
    }

    reset(species: string, slot: AccessorySlot, facing: Direction8): void {
        this.write(withoutNudge(this.store(), species, slot, facing));
    }

    clearAll(): void {
        this.write({});
    }

    exportData(nameOf: (spriteId: string) => string | null, now = new Date()): CosmeticNudgeExport {
        return exportCosmeticNudges(this.store(), nameOf, now);
    }

    private write(next: CosmeticNudges): void {
        this.store.set(next);
        try {
            if (Object.keys(next).length === 0) localStorage.removeItem(COSMETIC_NUDGES_KEY);
            else localStorage.setItem(COSMETIC_NUDGES_KEY, JSON.stringify(next));
        } catch {
            /* kept for this page; storage refused it */
        }
    }

    private load(): CosmeticNudges {
        try {
            const raw = localStorage.getItem(COSMETIC_NUDGES_KEY);
            return raw ? parseCosmeticNudges(JSON.parse(raw)) : {};
        } catch {
            return {};
        }
    }
}
