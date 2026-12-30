import { Injectable, inject } from '@angular/core';
import { AssetService } from '../../../core/services/asset.service';
import type { PokemonManifest } from '../../types/sprite-manifest';
import { getPMDSpriteInfo } from '../pokemon-data';
import type { PortraitSubject } from '../portraits/species-portrait';
import { drawsShinyArt, speciesFormVariant } from './sprite-variant';

/**
 * `sprites/<spriteId>/manifest.json` for the DOM (a menu, a preview), where
 * no Phaser loader is at hand. One request per manifest, shared by every
 * caller; a miss is `null` and is not kept, so the next caller asks again.
 *
 * A manifest can be large (Pikachu's is ~250 KB), so ask for the Pokémon on
 * screen, never for a whole list.
 */
@Injectable({ providedIn: 'root' })
export class SpriteManifestService {
    private readonly assets = inject(AssetService);
    private readonly manifests = new Map<string, Promise<PokemonManifest | null>>();

    get(spriteId: string): Promise<PokemonManifest | null> {
        let pending = this.manifests.get(spriteId);
        if (!pending) {
            pending = fetch(this.assets.getAssetUrl(`sprites/${spriteId}/manifest.json`))
                .then(res => (res.ok ? (res.json() as Promise<PokemonManifest>) : null))
                .catch(() => null);
            void pending.then(found => {
                if (!found) this.manifests.delete(spriteId);
            });
            this.manifests.set(spriteId, pending);
        }
        return pending;
    }

    /**
     * Whether a shiny `subject` walks in a shiny sprite (`drawsShinyArt`),
     * drawn as the form, the look and the gender its sprite is; null when the manifest
     * did not load, which says nothing about the art.
     */
    async drawsShiny(subject: PortraitSubject): Promise<boolean | null> {
        const manifest = await this.get(getPMDSpriteInfo(subject.species).spriteId);
        if (!manifest) return null;
        const form = speciesFormVariant(subject.species, subject.arrivedAs);
        return drawsShinyArt(manifest, {
            ...(form ? { form } : {}),
            ...(subject.look ? { look: subject.look } : {}),
            ...(subject.female ? { female: true } : {}),
        });
    }
}
