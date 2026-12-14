import { Injectable, signal } from '@angular/core';
import type { SeededTodayResponse } from '@singularity/pmd-contracts';

/**
 * The seeded runs' released seeds as last read from api-time
 * (`GET /pmd/seeded/today`, doc 87 §5.2, SR-5). `SeededAttemptsService`
 * writes it; the Set Out gate reads it to name the seed today's run will
 * play. A store of its own, with no dependencies, so a dialog that only
 * reads it never pulls the HTTP service in.
 */
@Injectable({ providedIn: 'root' })
export class SeededReleaseStore {
    /** Today's daily and this week's weekly, or null before an answer. */
    readonly today = signal<SeededTodayResponse | null>(null);
}
