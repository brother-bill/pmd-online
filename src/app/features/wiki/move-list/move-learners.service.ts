import { Injectable, inject } from '@angular/core';
import { moveLearners, type MoveLearner } from '../lib/move-facts';
import type { MoveLearners } from '../lib/move-filter';
import { WikiSpawnIndexService } from '../spawn-finder/spawn-index.service';

/** Species read between two pauses: about 20 ms of work on a desktop. */
const BATCH = 40;

/**
 * Who learns each move, for the move list: `moveLearners` over every Pokémon
 * the finder lists. Reading every learnset takes about half a second, and in
 * the Journal a live game is drawn behind the page, so it is read in batches
 * with a pause after each. Worked out once; a failed load is not kept.
 *
 * A class so a spec can provide a stand-in. A spec that starts the real load
 * awaits it before the test ends.
 */
@Injectable({ providedIn: 'root' })
export class WikiMoveLearnersService {
    private readonly spawnIndex = inject(WikiSpawnIndexService);
    private pending: Promise<MoveLearners> | null = null;

    /** The Pokémon the list can be asked about, by name. */
    async species(): Promise<readonly string[]> {
        const index = await this.spawnIndex.load();
        return index.species.map(species => species.name).sort((a, b) => a.localeCompare(b, 'en'));
    }

    load(): Promise<MoveLearners> {
        if (this.pending) return this.pending;
        const pending = this.read().catch((error: unknown) => {
            if (this.pending === pending) this.pending = null;
            throw error;
        });
        this.pending = pending;
        return pending;
    }

    private async read(): Promise<MoveLearners> {
        const { species } = await this.spawnIndex.load();
        const all = new Map<string, MoveLearner[]>();
        for (let at = 0; at < species.length; at += BATCH) {
            const batch = await moveLearners(species.slice(at, at + BATCH).map(entry => entry.name));
            for (const [id, learners] of batch) {
                const list = all.get(id);
                if (list) list.push(...learners);
                else all.set(id, [...learners]);
            }
            await new Promise<void>(resume => setTimeout(resume));
        }
        return all;
    }
}
