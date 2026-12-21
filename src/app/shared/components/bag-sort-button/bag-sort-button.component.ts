import { ChangeDetectionStrategy, Component, computed, inject, output } from '@angular/core';
import { LibGameButtonDirective, LibGameGlyphComponent } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { InputBindingsService } from '../../../core/services/input/input-bindings.service';
import { provideInputGlyphDevice } from '../../../core/services/input/input-glyph-device';
import { INPUT_ACTIONS } from '../../config/input-bindings.config';

/** A binding token as `aria-keyshortcuts` spells it: `s` → `S`, `shift+s` → `Shift+S`. */
function ariaKeyName(token: string): string {
    return token
        .split('+')
        .map(part => (part.length === 1 ? part.toUpperCase() : part.charAt(0).toUpperCase() + part.slice(1)))
        .join('+');
}

/**
 * The bag pages' Sort button (doc 85 §9 Q1, owner 2026-12-06): the dungeon
 * ground menu's Items page and the town menu's Bag. Display only. It says
 * the word and, beside it, the input bound to `bag.sort` (ngx-ui's
 * `lib-game-glyph`: an S key cap, the pad's Y, nothing on touch), so the
 * page's hint is the control itself and a remap re-labels it.
 *
 * The HOST owns the input, as each of those menus owns its keys and pad
 * today: this only reports a press. It is a pointer control: `tabindex`
 * -1, and a press never takes focus, so the list's cursor row keeps DOM
 * focus and its ring (the quick strip's page arrows are the same, for the
 * same reason: the bound key already does it from the list). Its name says
 * the key (`aria-keyshortcuts`).
 */
@Component({
    selector: 'app-bag-sort-button',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, LibGameGlyphComponent],
    // The glyph follows InputDeviceService (touch draws none), in a spec too.
    providers: [provideInputGlyphDevice()],
    template: `
        <button
            type="button"
            libGameBtn
            variant="secondary"
            class="bag-sort"
            data-testid="bag-sort"
            tabindex="-1"
            [attr.aria-keyshortcuts]="ariaKeys()"
            (mousedown)="$event.preventDefault()"
            (click)="sort.emit()">
            <span class="label">{{ label() }}</span>
            <lib-game-glyph class="key" decorative [keys]="keys()" [buttons]="buttons()" />
        </button>
    `,
    styles: [
        `
            /* Sized by the host's type (design space in the ground menu and
               the town panel, screen space in the band sheet), so the word
               follows --ui-font-scale wherever it is drawn. The floor is
               SC 2.5.8's 24 CSS px in design space; the band sheet raises it
               to its 44px on both axes through --bag-sort-min-h and
               --bag-sort-min-w (on touch the word alone is 35px wide, with
               no key cap beside it). The word and the key cap floor at
               --ui-text-floor: 0 in design space, the band sheet's 14px
               there (pmd-menu-panel.scss), where the cap drew at 11.9px. */
            :host {
                display: inline-flex;
                flex: none;
            }

            .bag-sort {
                display: inline-flex;
                align-items: center;
                justify-content: center;
                gap: 6px;
                min-height: var(--bag-sort-min-h, calc(24.5px / var(--ui-scale, 1)));
                min-width: var(--bag-sort-min-w, auto);
                padding: 0 8px;
                font-size: max(var(--ui-text-floor, 0px), calc(12px * var(--ui-font-scale, 1)));
                line-height: 1.2;
            }

            .key {
                --lib-game-glyph-font-size: max(var(--ui-text-floor, 0px), calc(0.85 * 12px * var(--ui-font-scale, 1)));
            }
        `,
    ],
})
export class BagSortButtonComponent {
    private readonly bindings = inject(InputBindingsService);
    private readonly trans = inject(TranslationService);

    /** Pressed: the host sorts its bag. */
    readonly sort = output<void>();

    protected readonly keys = computed(() => this.bindings.keysFor(INPUT_ACTIONS.BAG_SORT));
    protected readonly buttons = computed(() => this.bindings.buttonsFor(INPUT_ACTIONS.BAG_SORT));
    protected readonly ariaKeys = computed(() => this.keys().map(ariaKeyName).join(' ') || null);

    protected label(): string {
        return this.trans.instant('story.bag.sort.label') as string;
    }
}
