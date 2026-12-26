import { PmdSpriteSheets, type PmdSpriteSheet, type PmdSpriteSheetsOptions } from '../../../shared/lib/three/pmd-sprite-sheets';
import { spriteVariantKey, type SpriteVariant } from '../../../shared/lib/sprites/sprite-variant';

/** One use of a sheet: its load, and the way to give it back. */
export interface SheetLease {
    readonly sheet: Promise<PmdSpriteSheet>;
    /** Once: the last lease on a sheet frees its textures, a load still in flight included. */
    release(): void;
}

/**
 * The sprite sheets of the other anglers and their catches, freed as soon
 * as nobody on the pier uses them. The lake's own `PmdSpriteSheets` keeps
 * everything until the lake closes, which is right for one Pokémon and its
 * catches; a full pier lands a new species every second or so, about 2 MB
 * of texture each (doc 108 §8). Each sheet here is a registry of its own,
 * counted by its users; asking again reads the browser's HTTP cache.
 */
export class LakeSheetPool {
    private readonly held = new Map<string, { readonly sheets: PmdSpriteSheets; readonly sheet: Promise<PmdSpriteSheet>; users: number }>();

    constructor(private readonly options: PmdSpriteSheetsOptions) {}

    /** Sheets held now, loaded or on their way. */
    get size(): number {
        return this.held.size;
    }

    take(dexId: string, set: readonly string[], coat: SpriteVariant): SheetLease {
        const key = `${dexId}${spriteVariantKey(coat)}|${set.join(',')}`;
        let entry = this.held.get(key);
        if (!entry) {
            const sheets = new PmdSpriteSheets(this.options);
            entry = { sheets, sheet: sheets.load(dexId, set, coat), users: 0 };
            this.held.set(key, entry);
        }
        const mine = entry;
        mine.users++;
        let released = false;
        return {
            sheet: mine.sheet,
            release: () => {
                if (released) return;
                released = true;
                if (--mine.users > 0) return;
                this.held.delete(key);
                mine.sheets.dispose();
            },
        };
    }

    dispose(): void {
        for (const { sheets } of this.held.values()) sheets.dispose();
        this.held.clear();
    }
}
