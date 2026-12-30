import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import type { Signal } from '@angular/core';
import { DIALOG_DATA } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { LibGameButtonDirective, LibGameCheckboxDirective, LibGameChoiceDirective } from '@singularity/ngx-ui';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';

/** What the storage window shows here, live, and the moves it makes when pressed. */
export interface StoreRefillView {
    readonly title: string;
    readonly storeLabel: string;
    /** The refills are Kangaskhan's; the home chest has none. */
    readonly refills: boolean;
    /** What storing the bag would do now, or why it would do nothing. */
    readonly storeLine: Signal<string>;
    readonly canStore: Signal<boolean>;
    readonly keepStarred: Signal<boolean>;
    /** What the last press did. */
    readonly notice: Signal<string>;
    /** Settles once it is written, or put back. */
    setKeepStarred(keep: boolean): Promise<void>;
    store(): void;
    refillQuickSlots(): void;
    refillStarred(): void;
}

/**
 * The storage window's one place for moving many items at once (owner
 * 2026-12-29): store the whole bag, with the switch that keeps the starred
 * items in it, and refill the quick slots' items or the starred ones from
 * storage. It only shows and asks: `StorageDialogComponent` holds the lists
 * and makes the moves.
 *
 * Focus opens on the store button, so unpacking is the two presses it was
 * when it asked first. With nothing to store that button is aria-disabled,
 * not disabled, so it keeps the focus it holds after a press, and the line
 * above it (its description) says why.
 */
@Component({
    selector: 'app-store-refill-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, LibGameCheckboxDirective, LibGameChoiceDirective, PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame [label]="view.title">
            <h2 class="title" pmdDialogHeader>{{ view.title }}</h2>
            <label libGameChoice class="keep">
                <input
                    type="checkbox"
                    libGameCheckbox
                    [checked]="view.keepStarred()"
                    (change)="onKeep($event)" />
                <span class="star" aria-hidden="true">★</span>
                {{ t('story.storage.pack.keepStarred') }}
            </label>
            <p id="store-refill-line" class="line">{{ view.storeLine() }}</p>
            <div class="moves">
                <button
                    type="button"
                    libGameBtn variant="secondary" class="store"
                    cdkFocusInitial
                    aria-describedby="store-refill-line"
                    [attr.aria-disabled]="view.canStore() ? null : 'true'"
                    (click)="view.store()">
                    {{ view.storeLabel }}
                </button>
            </div>
            @if (view.refills) {
            <h3 class="section">{{ t('story.storage.pack.refillTitle') }}</h3>
            <p id="store-refill-hint" class="line">{{ t('story.storage.pack.refillHint') }}</p>
            <div class="moves">
                <button
                    type="button"
                    libGameBtn variant="secondary" class="refill-quick"
                    aria-describedby="store-refill-hint"
                    (click)="view.refillQuickSlots()">
                    {{ t('story.storage.refill.button') }}
                </button>
                <button
                    type="button"
                    libGameBtn variant="secondary" class="refill-starred"
                    aria-describedby="store-refill-hint"
                    (click)="view.refillStarred()">
                    {{ t('story.storage.refill.starredButton') }}
                </button>
            </div>
            }
            <!-- Always there, so a screen reader hears each answer (WCAG 4.1.3). -->
            <p class="notice" role="status">{{ view.notice() }}</p>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 400px;
            }

            .title {
                margin: 0;
                font-size: calc(16px * var(--ui-font-scale, 1));
            }

            /* Room for the box inside the row's ring at any size. */
            .keep {
                flex: none;
                padding-block: var(--ui-space-2);
                font-size: calc(14px * var(--ui-font-scale, 1));
                line-height: 1.3;
            }

            .star {
                color: var(--pmd-gold-bright);
            }

            .line,
            .notice {
                margin: var(--ui-space-3) 0;
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.4;
            }

            .section {
                margin: var(--ui-space-5) 0 0;
                font-size: calc(14px * var(--ui-font-scale, 1));
                line-height: 1.2;
            }

            .moves {
                display: flex;
                flex-wrap: wrap;
                gap: var(--ui-space-4);
            }

            .store[aria-disabled='true'] {
                opacity: 0.45;
                cursor: default;
            }

            .notice {
                color: var(--pmd-info);
            }

            .notice:empty {
                margin: 0;
            }
        `,
    ],
})
export class StoreRefillDialogComponent {
    protected readonly view = inject<StoreRefillView>(DIALOG_DATA);
    private readonly trans = inject(TranslationService);

    /**
     * The box is set again once it is written: a switch put back before the
     * next render is no change to the binding, which would leave the box as
     * the player pressed it.
     */
    protected async onKeep(event: Event): Promise<void> {
        const box = event.target as HTMLInputElement;
        await this.view.setKeepStarred(box.checked);
        box.checked = this.view.keepStarred();
    }

    protected t(key: string): string {
        const value = this.trans.instant(key);
        return typeof value === 'string' ? value : key;
    }
}
