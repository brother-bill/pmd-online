import { ChangeDetectionStrategy, Component, DestroyRef, effect, inject, untracked } from '@angular/core';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { DungeonDefeatDialogComponent } from '../../dialog/dungeon-defeat-dialog/dungeon-defeat-dialog.component';
import { DungeonTurnStore } from '../../../lib/dungeon/turn-system';
import { EventBus, AppEvents } from '../../../events';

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
            // Shared chrome, focus trap, and keyboard/gamepad navigation. The
            // merged chat/log panel stays intact behind this modal.
            untracked(() => {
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
            });
        });
    }

    private returnToHub(): void {
        EventBus.emit(AppEvents.RETURN_TO_HUB, {} as Record<string, never>);
    }
}
