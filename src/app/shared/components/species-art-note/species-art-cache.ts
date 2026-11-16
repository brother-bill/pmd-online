import { signal } from '@angular/core';
import { arrivedFormVariant } from '../../lib/pokemon-data';
import type { ArrivedFormName } from '../../lib/pokemon-data';
import { loadSpeciesArt } from '../../../features/dungeon/lib/dungeon-player/species-portrait';
import type {
    SpeciesArt,
    SpeciesArtStatus,
    SpeciesPortraitSource,
} from '../../../features/dungeon/lib/dungeon-player/species-portrait';

/** What a row is drawn as: the species, its coat, and the form it arrived as. */
export interface SpeciesArtSubject {
    species: string;
    shiny?: boolean;
    /** `arrivedAs` on a roster entry or a traveller: its form's portrait when SpriteCollab has one. */
    arrivedAs?: ArrivedFormName | null;
}

/**
 * A list's portraits and art statuses, one lookup per species, coat and
 * arrived form (`loadSpeciesArt`), held in a signal so the rows and the art
 * line read them as they land. Keyed on the coat as well, because a shiny
 * row's portrait is the recolour and a plain one's is not, and on the form
 * (`arrivedFormVariant`), because an Unown that arrived as Unown-B is not
 * drawn as the Unown beside it.
 */
export class SpeciesArtCache {
    private readonly entries = signal(new Map<string, SpeciesArt>());
    private readonly asked = new Set<string>();

    constructor(private readonly portraits: SpeciesPortraitSource) {}

    /** The portrait URL, or null while loading and when there is none (the "?"). */
    url(species: string, shiny = false, arrivedAs?: ArrivedFormName | null): string | null {
        return this.entries().get(key(species, shiny, arrivedAs))?.url ?? null;
    }

    /** The art status, or null until it is known. */
    status(species: string, shiny = false, arrivedAs?: ArrivedFormName | null): SpeciesArtStatus | null {
        return this.entries().get(key(species, shiny, arrivedAs))?.status ?? null;
    }

    /** The lookup for this species, coat and form has landed (its URL may still be null). */
    has(species: string, shiny = false, arrivedAs?: ArrivedFormName | null): boolean {
        return this.entries().has(key(species, shiny, arrivedAs));
    }

    /** Look up every subject not asked for yet; never throws. */
    async load(subjects: readonly SpeciesArtSubject[]): Promise<void> {
        const fresh = new Map<string, SpeciesArtSubject>();
        for (const subject of subjects) {
            const k = key(subject.species, subject.shiny === true, subject.arrivedAs);
            if (!this.asked.has(k)) fresh.set(k, subject);
        }
        await Promise.all(
            [...fresh].map(async ([k, subject]) => {
                this.asked.add(k);
                const art = await loadSpeciesArt(this.portraits, subject.species, {
                    shiny: subject.shiny === true,
                    arrivedAs: subject.arrivedAs ?? null,
                });
                this.entries.update(map => new Map(map).set(k, art));
            }),
        );
    }
}

function key(species: string, shiny: boolean, arrivedAs: ArrivedFormName | null | undefined): string {
    const form = arrivedFormVariant(species, arrivedAs);
    return `${species}${shiny ? ':shiny' : ''}${form ? `:form:${form}` : ''}`;
}
