import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import {
    EvolutionSceneDialogComponent,
    type EvolutionSceneData,
    type EvolutionSceneKind,
    type EvolutionSceneResult,
} from '../ui/dialog/evolution-scene-dialog/evolution-scene-dialog.component';
import type { PmdRosterEntry } from '../../../core/services/database/database.service';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { spriteVariantFor } from '../../../shared/lib/sprites/sprite-variant';

/**
 * THE way an evolution is shown (owner 2026-11-06): the five-second scene,
 * skippable, wherever the player sees a Pokémon evolve. Call it once the
 * evolution is saved (`SaveService.applyEvolution`), so a tab closed partway
 * through never loses it; it resolves when the player closes the scene
 * (`undefined` if something else closed it, `DialogService.closeAll`).
 */
@Injectable({ providedIn: 'root' })
export class EvolutionSceneService {
    private readonly dialogs = inject(DialogService);

    play(data: EvolutionSceneData): Promise<EvolutionSceneResult | undefined> {
        const ref = this.dialogs.open<EvolutionSceneDialogComponent, EvolutionSceneData, EvolutionSceneResult>(
            EvolutionSceneDialogComponent,
            // The scene answers its own skip and close inputs (Escape and B
            // included), so the CDK closes nothing for it.
            { data, disableClose: true, autoFocus: '[data-evolution-advance]', restoreFocus: true },
        );
        return firstValueFrom(ref.closed);
    }

    /**
     * A roster member's evolution, before and after, each in its own coat.
     * `kind: 'form'` words it as a change of form (#6651); the default is an
     * evolution.
     */
    playRoster(
        before: PmdRosterEntry,
        after: PmdRosterEntry,
        kind: EvolutionSceneKind = 'evolution',
    ): Promise<EvolutionSceneResult | undefined> {
        return this.play({
            from: { species: before.species, variant: spriteVariantFor(before) },
            to: { species: after.species, variant: spriteVariantFor(after) },
            ...(kind === 'form' ? { kind } : {}),
        });
    }
}
