import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { SaveSlotsService } from '../../../../core/services/save-slots/save-slots.service';

/**
 * Dev tools → Time and previews → Open Slot 2 now (owner 2026-11-03: "so I can quickly
 * test a new player experience while keeping my save"). Opens the second save
 * slot without finishing the first campaign; Settings → Save slots then
 * offers "Start a new adventure" there, and switching back is the same
 * button. Shown only where the dialog's developer section is.
 *
 * A native checkbox with its label and hint, the dialog's other toggles'
 * pattern: SPACE and the pad's A toggle it, and the state is its own.
 */
@Component({
    selector: 'app-save-slots-dev-row',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <div class="row chat-row">
            <label for="dev-save-slot-unlock">{{ t('saveSlots.dev.label') }}</label>
            <input
                id="dev-save-slot-unlock"
                type="checkbox"
                aria-describedby="dev-save-slot-hint"
                [checked]="devUnlocked()"
                (change)="onToggle($event)" />
            <span class="pct" aria-hidden="true">{{ devUnlocked() ? t('saveSlots.dev.on') : t('saveSlots.dev.off') }}</span>
        </div>
        <p id="dev-save-slot-hint" class="chat-hint">{{ t('saveSlots.dev.hint') }}</p>
    `,
    styles: [
        `
            :host {
                display: block;
            }

            /* The dialog's own toggle rows, repeated: encapsulation keeps its styles out. */
            .row {
                display: grid;
                grid-template-columns: 120px 1fr 48px;
                align-items: center;
                gap: 10px;
                margin-bottom: 12px;
                line-height: 1.5;
                font-size: calc(13px * var(--ui-font-scale, 1));
            }

            .pct {
                text-align: right;
                font-variant-numeric: tabular-nums;
            }

            /* The box itself (size, fill, tick, hover) is ngx-ui's game
               checkbox (styles.scss): only its place in the row is here. */
            .chat-row input[type='checkbox'] {
                justify-self: start;
            }

            .chat-hint {
                margin: -6px 0 12px;
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                line-height: 1.5;
            }
        `,
    ],
})
export class SaveSlotsDevRowComponent {
    private readonly slots = inject(SaveSlotsService);
    private readonly trans = inject(TranslationService);

    protected readonly devUnlocked = computed(() => this.slots.pointer().devUnlocked);

    protected t(key: string): string {
        return this.trans.instant(key) as string;
    }

    protected onToggle(event: Event): void {
        const box = event.target as HTMLInputElement;
        // A pointer that could not be stored changes nothing: put the box back.
        if (!this.slots.setDevUnlocked(box.checked)) box.checked = this.devUnlocked();
    }
}
