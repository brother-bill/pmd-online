import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdDialogScrollDirective } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-scroll.directive';
import { PmdScrollShellComponent } from '../../../../../shared/components/scrollbar/pmd-scroll-shell.component';
import { COUNTER_STYLES } from '../kecleon-counter-dialog/kecleon-counter-dialog.component';
import { itemNameFromEnglish } from '../../../../../shared/lib/items/item-name';
import type { BazaarOffer, BazaarSheet } from '../../../lib/secret-bazaar';
import { DungeonTurnStore } from '../../../lib/turn-system/dungeon-turn.store';
import { LibGameButtonDirective } from '@singularity/ngx-ui';

/**
 * A Secret Bazaar counter (doc 30 §1.3.2) — one component for all five
 * keepers, because a stall is a title, a line in the keeper's voice, some
 * priced rows and a way out, and that is what G3's in-dungeon counter
 * already is.
 *
 * So there is NO new shop UI here: the chrome is `PmdDialogFrame` and
 * `.lib-game-btn` like every dialog, and the rules come from
 * `kecleon-counter-dialog.component.ts`'s `COUNTER_STYLES` verbatim —
 * including its note on why an i18n-keyed heading must state its own line
 * box. What this file adds is the row list and the copy keys.
 *
 * Closes with the chosen offer's id, or null. Deciding WHAT the rows are and
 * what buying one does is `features/dungeon/lib/secret-bazaar.ts`; this only
 * draws the sheet it was handed.
 *
 * Copy is i18n-keyed (`story.bazaar.*` in public/i18n/{en,es,ja}.json), and
 * so is what a purchase writes to the dungeon message log
 * (`dungeon.log.bazaar.*`). An offer names its item in English
 * (`labelParams.item`), translated here as it is drawn.
 */
const BAZAAR_STYLES = `
    /* Swalot lists a row per bag stack and there can be dozens, so this one
       counter scrolls where the others never need to. The frame is already
       height-capped by COUNTER_STYLES (70dvh through the pane zoom); this is
       what makes the overflow reachable rather than clipped. */
    .actions {
        overflow-y: auto;
    }

    .price {
        color: var(--pmd-gold-bright);
    }

    /* The bag counter rides the purse's line, at its far end */
    .total {
        display: flex;
        align-items: baseline;
        gap: 12px;
    }

    .capacity {
        margin-left: auto;
        white-space: nowrap;
    }

    /* The counter's spoken form; the used/max glyphs are aria-hidden */
    .sr-only {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip: rect(0 0 0 0);
        white-space: nowrap;
    }
`;

@Component({
    selector: 'app-secret-bazaar-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, PmdDialogFrameComponent, PmdDialogScrollDirective, PmdScrollShellComponent],
    template: `
        <app-pmd-dialog-frame [label]="keeper('title')" scroll="child">
            <h2 class="title" pmdDialogHeader>{{ keeper('title') }}</h2>
            <p class="body">{{ keeper('lede') }}</p>
            <p class="total" role="status">
                {{ t('story.bazaar.purse', { money: data.money }) }}
                <!-- Slots, not rows, off the run's own bag: what a buy here fills -->
                <span class="capacity">
                    <span aria-hidden="true">{{ t('capacity.bag', bagCapacity()) }}</span>
                    <span class="sr-only">{{ t('capacity.aria.bag', bagCapacity()) }}</span>
                </span>
            </p>
            <app-pmd-scroll-shell fill>
            <div class="actions" appPmdDialogScroll>
                @for (offer of data.offers; track offer.id) {
                <button
                    type="button"
                    libGameBtn variant="secondary" class="action"
                    [disabled]="offer.disabled === true"
                    (click)="dialogRef.close(offer.id)">
                    {{ label(offer) }}
                    @if (offer.price > 0) { <span class="price">· {{ offer.price }}P</span> }
                    @if (offer.price < 0) {
                    <span class="price">· +{{ -offer.price }}P</span>
                    }
                </button>
                @if (offer.whyKey) {
                <p class="note">{{ t(offer.whyKey) }}</p>
                } }
                @if (data.offers.length === 0) {
                <p class="note">{{ t('story.bazaar.nothing') }}</p>
                }
            </div>
            </app-pmd-scroll-shell>
        </app-pmd-dialog-frame>
    `,
    // Two ARRAY entries rather than one concatenation: each is a plain
    // reference the AOT compiler resolves without having to fold an
    // expression, and a `styles` entry it cannot fold reports itself as a
    // misleading error in some other component (see CLAUDE.md).
    styles: [COUNTER_STYLES, BAZAAR_STYLES],
})
export class SecretBazaarDialogComponent {
    protected readonly dialogRef = inject<DialogRef<string | null>>(DialogRef);
    protected readonly data = inject<BazaarSheet>(DIALOG_DATA);
    private readonly trans = inject(TranslationService);
    private readonly store = inject(DungeonTurnStore);

    /** The purse line's bag counter params, live off the run store. */
    protected readonly bagCapacity = computed(() => ({
        used: this.store.inventorySlots(),
        max: this.store.bagCap(),
    }));

    /**
     * One keeper's copy. A template literal here rather than a string
     * concatenation in the TEMPLATE, because validate:story-keys scans for
     * whole quoted story keys: a concatenated prefix reads to it as a key
     * ending in a dot and fails, while a literal with an interpolation is
     * skipped. The five real families are listed in that script's VARIANTS
     * block, which is what actually guards them.
     */
    protected keeper(part: 'title' | 'lede'): string {
        return this.t(`story.bazaar.${this.data.kind}.${part}`);
    }

    /** What a row says, its item named in the player's language. */
    protected label({ labelKey, labelParams }: BazaarOffer): string {
        const item = labelParams?.['item'];
        if (typeof item !== 'string') return this.t(labelKey, labelParams);
        return this.t(labelKey, {
            ...labelParams,
            item: itemNameFromEnglish(item, (key, params) => this.t(key, params)),
        });
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}
