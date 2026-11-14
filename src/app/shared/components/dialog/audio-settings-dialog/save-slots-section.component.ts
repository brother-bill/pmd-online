import {
    ChangeDetectionStrategy,
    Component,
    ElementRef,
    Injector,
    afterNextRender,
    inject,
    signal,
} from '@angular/core';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { SAVE_SLOT_IDS } from '@singularity/pmd-contracts';
import type { SaveSlotId } from '@singularity/pmd-contracts';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import {
    SaveSlotsService,
    type SaveSlotSwitchBlock,
} from '../../../../core/services/save-slots/save-slots.service';

/** Why a switch is refused right now, as a sentence the player can act on. */
const BLOCK_KEYS: Record<SaveSlotSwitchBlock, string> = {
    storyDev: 'saveSlots.block.storyDev',
    mapPreview: 'saveSlots.block.mapPreview',
    inRun: 'saveSlots.block.inRun',
    switching: 'saveSlots.block.switching',
};

/**
 * Settings → Save slots (owner 2026-11-03): the two saves, which one is in
 * use, and the way to the other. Slot 2 shows as locked, with what opens it,
 * until the first campaign is finished (or Dev tools → Time and previews opens it).
 *
 * A row per slot in a list named by the heading, each with its state in
 * words; the one action per row is a real `libGameBtn`, and the switch is
 * asked first (`DialogService.confirm`, focus on Cancel: it restarts the
 * game). A refused switch says why in a live region, and a reason that holds
 * already (a dungeon run, the story browser) is said under the list and
 * linked to each button with `aria-describedby`, the button left focusable
 * (`aria-disabled`) so a keyboard or screen-reader user can still find it.
 */
@Component({
    imports: [LibGameButtonDirective],
    selector: 'app-save-slots-section',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <h2 id="save-slots-title" tabindex="-1" data-lib-focus-target class="title controls-title">{{ t('saveSlots.title') }}</h2>
        <ul class="slot-list" aria-labelledby="save-slots-title">
            @for (slot of slotIds; track slot) {
                <li class="account-row" [attr.data-testid]="'save-slot-' + slot">
                    <span class="account-status" [id]="'save-slot-' + slot + '-status'">
                        <strong>{{ slotName(slot) }}</strong>
                        <span class="slot-detail">{{ statusText(slot) }}</span>
                    </span>
                    @if (slot !== slots.active && slots.unlocked(slot)) {
                        <button
                            type="button"
                            libGameBtn
                            variant="secondary"
                            class="save-slot-switch"
                            [attr.aria-describedby]="describedBy(slot)"
                            [attr.aria-disabled]="slots.switchBlock() ? 'true' : null"
                            (click)="switchTo(slot)">
                            {{ slots.started(slot) ? t('saveSlots.switch') : t('saveSlots.startNew') }}
                        </button>
                    }
                </li>
            }
        </ul>
        @if (blockText(); as reason) {
            <p id="save-slots-block" class="chat-hint account-hint">{{ reason }}</p>
        }
        <p class="chat-hint account-hint">{{ t('saveSlots.hint') }}</p>
        <p class="chat-hint account-hint" role="status" aria-live="polite" aria-atomic="true">{{ notice() }}</p>
    `,
    styles: [
        `
            :host {
                display: block;
            }

            .title {
                margin: 0 0 14px;
                font-size: calc(16px * var(--ui-font-scale, 1));
            }

            .controls-title {
                margin-top: 8px;
                padding-top: 12px;
                border-top: 1px solid rgba(255, 255, 255, 0.2);
            }

            .slot-list {
                margin: 0;
                padding: 0;
                list-style: none;
            }

            .account-row {
                line-height: 1.5;
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 10px;
                margin-bottom: 12px;
                font-size: calc(13px * var(--ui-font-scale, 1));
            }

            .account-status {
                display: flex;
                flex-direction: column;
                min-width: 0;
                overflow-wrap: anywhere;
            }

            .slot-detail {
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
            }

            .lib-game-btn[aria-disabled='true'] {
                opacity: 1;
            }

            .chat-hint {
                margin: -6px 0 12px;
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                line-height: 1.5;
            }
        `,
    ],
})
export class SaveSlotsSectionComponent {
    protected readonly slots = inject(SaveSlotsService);
    private readonly trans = inject(TranslationService);
    private readonly dialogs = inject(DialogService);
    private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly injector = inject(Injector);

    protected readonly slotIds = SAVE_SLOT_IDS;
    protected readonly notice = signal('');

    constructor() {
        void this.slots.refresh().catch(() => undefined);
    }

    protected t(key: string, params?: Record<string, unknown>): string {
        return this.trans.instant(key, params) as string;
    }

    protected slotName(slot: SaveSlotId): string {
        return this.t('saveSlots.slotName', { slot });
    }

    /** The slot's state in words: in use, kept, empty, or locked with what opens it. */
    protected statusText(slot: SaveSlotId): string {
        if (slot === this.slots.active) return this.t('saveSlots.status.active');
        if (!this.slots.unlocked(slot)) return this.t('saveSlots.status.locked');
        return this.slots.started(slot) ? this.t('saveSlots.status.saved') : this.t('saveSlots.status.empty');
    }

    protected blockText(): string {
        const block = this.slots.switchBlock();
        return block ? this.t(BLOCK_KEYS[block]) : '';
    }

    protected describedBy(slot: SaveSlotId): string {
        const status = `save-slot-${slot}-status`;
        return this.slots.switchBlock() ? `${status} save-slots-block` : status;
    }

    protected async switchTo(slot: SaveSlotId): Promise<void> {
        const block = this.slots.switchBlock();
        if (block) {
            this.notice.set(this.t(BLOCK_KEYS[block]));
            return;
        }
        const fresh = !this.slots.started(slot);
        const params = { from: this.slots.active, to: slot };
        const confirmed = await this.dialogs.confirm({
            title: this.t('saveSlots.confirm.title', params),
            body: this.t(fresh ? 'saveSlots.confirm.bodyNew' : 'saveSlots.confirm.body', params),
            confirmLabel: fresh ? this.t('saveSlots.startNew') : this.t('saveSlots.switch'),
            cancelLabel: this.t('saveSlots.confirm.cancel'),
            defaultTo: 'cancel',
        });
        if (!confirmed) return;
        this.notice.set(this.t('saveSlots.notice.switching'));
        if (await this.slots.switchTo(slot)) return;
        // Refused or not recorded: nothing changed, and the player is told so
        // where they are, with focus kept in the section.
        this.notice.set(this.t('saveSlots.notice.failed'));
        afterNextRender(() => {
            const button = this.element.nativeElement.querySelector<HTMLElement>(
                `[data-testid="save-slot-${slot}"] .save-slot-switch`,
            );
            (button ?? this.element.nativeElement.querySelector<HTMLElement>('#save-slots-title'))?.focus();
        }, { injector: this.injector });
    }
}
