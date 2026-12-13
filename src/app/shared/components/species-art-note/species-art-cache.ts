import { signal } from '@angular/core';
import { loadSpeciesArt, portraitSubjectKey } from '../../lib/portraits/species-portrait';
import type {
    PortraitSubject,
    SpeciesArt,
    SpeciesArtStatus,
    SpeciesPortraitSource,
} from '../../lib/portraits/species-portrait';

/**
 * A list's portraits and art statuses, one lookup per subject
 * (`loadSpeciesArt`), held in a signal so the rows and the art line read
 * them as they land. Keyed on the whole subject (`portraitSubjectKey`):
 * a shiny row's portrait is the recolor and a plain one's is not, and an
 * Unown that arrived as Unown-B is not drawn as the Unown beside it.
 *
 * Every read takes the same `PortraitSubject` the load did (`portraitOf`
 * for a Pokémon somebody has, `speciesPortrait` for a bare species), so a
 * row cannot load the shiny and read back the plain coat.
 */
export class SpeciesArtCache {
    private readonly entries = signal(new Map<string, SpeciesArt>());
    private readonly asked = new Set<string>();

    constructor(private readonly portraits: SpeciesPortraitSource) {}

    /** The portrait URL, or null while loading and when there is none (the "?"). */
    url(subject: PortraitSubject): string | null {
        return this.entries().get(portraitSubjectKey(subject))?.url ?? null;
    }

    /** The art status, or null until it is known. */
    status(subject: PortraitSubject): SpeciesArtStatus | null {
        return this.entries().get(portraitSubjectKey(subject))?.status ?? null;
    }

    /** The lookup for this subject has landed (its URL may still be null). */
    has(subject: PortraitSubject): boolean {
        return this.entries().has(portraitSubjectKey(subject));
    }

    /** Look up every subject not asked for yet; never throws. */
    async load(subjects: readonly PortraitSubject[]): Promise<void> {
        const fresh = new Map<string, PortraitSubject>();
        for (const subject of subjects) {
            const k = portraitSubjectKey(subject);
            if (!this.asked.has(k)) fresh.set(k, subject);
        }
        await Promise.all(
            [...fresh].map(async ([k, subject]) => {
                this.asked.add(k);
                const art = await loadSpeciesArt(this.portraits, subject);
                this.entries.update(map => new Map(map).set(k, art));
            }),
        );
    }
}
