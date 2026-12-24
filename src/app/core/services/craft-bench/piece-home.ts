import { InjectionToken } from '@angular/core';

/**
 * The home a crafted piece of the art packs goes to. `core/` may not import
 * the home feature, so `providePieceHome()` (`features/home/services/
 * prize-home.lazy.ts`) in `app.config.ts` answers. Without a provider there
 * is no such home, and nothing can be made for it.
 */
export interface PieceHome {
    /** Put `count` more of a ware at home. False, and nothing changed, when the home keeps no more kinds; a write that failed throws. */
    addPieces(ware: string, count: number): Promise<boolean>;
}

export const PIECE_HOME = new InjectionToken<PieceHome>('PIECE_HOME', {
    providedIn: 'root',
    factory: () => ({ addPieces: () => Promise.reject(new Error('no home for crafted pieces')) }),
});
