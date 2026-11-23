import { InjectionToken } from '@angular/core';
import { SWATCH_FIT, type SwatchFitTable } from '../../config/swatch-fit.config';

/**
 * The swatch fit table a component or service reads (#4727): `SWATCH_FIT`
 * itself in the game. A token rather than a bare import so a spec can seed
 * the grade it needs (an `unsuited` row, a `best` one) and stay green
 * whatever the grading pass (T3, #4732) decides about any real atlas.
 */
export const SWATCH_FIT_TABLE = new InjectionToken<SwatchFitTable>('SWATCH_FIT_TABLE', {
    providedIn: 'root',
    factory: () => SWATCH_FIT,
});
