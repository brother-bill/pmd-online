import { signal } from '@angular/core';
import { loadSpeciesArt } from '../../lib/dungeon/dungeon-player/species-portrait';
import type {
    SpeciesArt,
    SpeciesArtStatus,
    SpeciesPortraitSource,
} from '../../lib/dungeon/dungeon-player/species-portrait';

/** What a row is drawn as: the species and its coat. */
export interface SpeciesArtSubject {
    species: string;
    shiny?: boolean;
}

/**
 * A list's portraits and art statuses, one lookup per species and coat
 * (`loadSpeciesArt`), held in a signal so the rows and the art line read
 * them as they land. Keyed on the coat as well, because a shiny row's
 * portrait is the recolour and a plain one's is not.
 */
export class SpeciesArtCache {
    private readonly entries = signal(new Map<string, SpeciesArt>());
    private readonly asked = new Set<string>();

    constructor(private readonly portraits: SpeciesPortraitSource) {}

    /** The portrait URL, or null while loading and when there is none (the "?"). */
    url(species: string, shiny = false): string | null {
        return this.entries().get(key(species, shiny))?.url ?? null;
    }

    /** The art status, or null until it is known. */
    status(species: string, shiny = false): SpeciesArtStatus | null {
        return this.entries().get(key(species, shiny))?.status ?? null;
    }

    /** The lookup for this species and coat has landed (its URL may still be null). */
    has(species: string, shiny = false): boolean {
        return this.entries().has(key(species, shiny));
    }

    /** Look up every subject not asked for yet; never throws. */
    async load(subjects: readonly SpeciesArtSubject[]): Promise<void> {
        const fresh = new Map<string, SpeciesArtSubject>();
        for (const subject of subjects) {
            const k = key(subject.species, subject.shiny === true);
            if (!this.asked.has(k)) fresh.set(k, subject);
        }
        await Promise.all(
            [...fresh].map(async ([k, subject]) => {
                this.asked.add(k);
                const art = await loadSpeciesArt(this.portraits, subject.species, {
                    shiny: subject.shiny === true,
                });
                this.entries.update(map => new Map(map).set(k, art));
            }),
        );
    }
}

function key(species: string, shiny: boolean): string {
    return shiny ? `${species}:shiny` : species;
}
