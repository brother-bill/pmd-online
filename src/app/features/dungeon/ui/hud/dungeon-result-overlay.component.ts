import { ChangeDetectionStrategy, Component, DestroyRef, effect, inject, untracked } from '@angular/core';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { DungeonDefeatDialogComponent } from '../dialog/dungeon-defeat-dialog/dungeon-defeat-dialog.component';
import { DungeonTurnStore } from '../../lib/turn-system';
import { EventBus, AppEvents } from '../../../../shared/events';
import { BALANCE } from '../../../../shared/config/balance.config';
import { prefersReducedMotion } from '../../../../shared/lib/motion/reduced-motion';

@Component({
    selector: 'app-dungeon-result-overlay',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: '',
})
export class DungeonResultOverlayComponent {
    private readonly store = inject(DungeonTurnStore);
    private readonly dialogs = inject(DialogService);
    private readonly destroyRef = inject(DestroyRef);
    private autoFired = false;

    constructor() {
        effect(() => {
            const reason = this.store.endReason();
            if (!reason || this.autoFired) return;
            this.autoFired = true;
            if (reason !== 'defeat') {
                // Wins/escapes still go directly to the expedition rewards.
                queueMicrotask(() => this.returnToHub());
                return;
            }
            // A blow felled the leader: its turn on the spot (`faint-spin.ts`)
            // is on screen now, and this panel would cover it. The run is
            // already over, so nobody's turn waits. Any other defeat (the
            // wind, a party stranded after an earlier faint) has no spin.
            const spins = untracked(() => this.store.fatalDamage()) !== null && !prefersReducedMotion();
            if (!spins) {
                untracked(() => this.openDefeat());
                return;
            }
            const timer = setTimeout(() => this.openDefeat(), BALANCE.faintSpin.maxMs);
            this.destroyRef.onDestroy(() => clearTimeout(timer));
        });
    }

    /**
     * Shared chrome, focus trap, and keyboard/gamepad navigation. The merged
     * chat/log panel stays intact behind this modal.
     */
    private openDefeat(): void {
        const ref = this.dialogs.open(DungeonDefeatDialogComponent, {
            disableClose: true,
            ariaLabelledBy: 'defeat-title',
            ariaDescribedBy: 'defeat-status',
            autoFocus: 'first-heading',
        });
        ref.closed.subscribe(returned => {
            if ((returned as unknown) === true) this.returnToHub();
        });
        // A co-op revive can remove the result overlay without Return.
        this.destroyRef.onDestroy(() => ref.close());
    }

    private returnToHub(): void {
        EventBus.emit(AppEvents.RETURN_TO_HUB, {} as Record<string, never>);
    }
}
