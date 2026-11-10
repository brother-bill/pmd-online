import { ChangeDetectionStrategy, Component, inject, output } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { LibGameButtonDirective, LibGameGlyphComponent, LibRovingToolbarDirective, LibRovingToolbarItemDirective } from '@singularity/ngx-ui';
import { DungeonTurnStore } from '../../../lib/dungeon/turn-system';
import { FACE_IN_PLACE_BUTTON, FACE_IN_PLACE_KEYS } from '../../../config/dungeon.config';
import { HudIconComponent } from './hud-icon.component';
import { provideInputGlyphDevice } from '../../../../core/services/input/input-glyph-device';

/**
 * The HUD toolbar's buttons. One since the owner's 2026-11-03 playtest:
 * "All the buttons aren't even needed/don't work… The 'Face' button is
 * helpful though". The minimap, team and log buttons went: the minimap
 * cycles with M (it stays top-right), the team section folds from its own
 * tab and the log from its own arrow, all three keys still rebindable.
 */
export type HudToolbarButton = 'face';

export const HUD_TOOLBAR_BUTTONS: readonly HudToolbarButton[] = ['face'];

/**
 * The keys that face in place: held Z (or C or R) on a keyboard, held Y on
 * a pad (`FACE_IN_PLACE_KEYS`, `FACE_IN_PLACE_BUTTON`). Neither collides
 * with anything live while walking a floor: the dungeon's `dhud.*` group is
 * digits, M, P, L, J and F6; Y is the move wheel's up spoke only while the
 * wheel is open, and the home/Colosseum Y bindings are other surfaces.
 */
export const FACE_GLYPH_KEYS: readonly string[] = [FACE_IN_PLACE_KEYS[0].toLowerCase()];
export const FACE_GLYPH_BUTTONS: readonly number[] = [FACE_IN_PLACE_BUTTON];

/**
 * The HUD toolbar (doc 69 §3 [E], ticket H7; trimmed 2026-11-03): the Face
 * in place toggle, on the right end of the strip above the bottom bar, with
 * the input that does the same thing drawn beside its word
 * (ngx-ui's `lib-game-glyph`: a Z key cap, or the pad's yellow Y, as the player's
 * device changes).
 *
 * Still a `libRovingToolbar` named "HUD view", so HUD focus mode's first
 * group is unchanged. The button is an `aria-pressed` toggle read by
 * `DungeonPlayer` through `faceInPlaceToggled`; its accessible name says
 * the keys (`aria-keyshortcuts`). A pointer press never takes focus (Space
 * after a click stays the walker's attack); `activated` tells the overlay,
 * so HUD focus mode hands the game back (the arrows must turn, not walk the
 * toolbar).
 */
@Component({
    selector: 'app-dungeon-hud-toolbar',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, LibRovingToolbarDirective, LibRovingToolbarItemDirective, LibGameGlyphComponent, HudIconComponent],
    // The glyph follows InputDeviceService (touch draws none), in a spec too.
    providers: [provideInputGlyphDevice()],
    template: `
        <div class="toolbar" libRovingToolbar [attr.aria-label]="t('dungeon.hud.toolbar.aria')">
            <button
                type="button"
                libGameBtn
                variant="secondary"
                libRovingToolbarItem
                class="tool"
                data-hud-tool="face"
                [attr.aria-pressed]="store.faceInPlaceToggled()"
                [attr.aria-label]="t('dungeon.hud.toolbar.face')"
                [attr.aria-keyshortcuts]="faceKeys"
                [title]="faceHint()"
                (mousedown)="$event.preventDefault()"
                (click)="press('face')">
                <app-hud-icon class="glyph" name="face" />
                <span class="label" aria-hidden="true">{{ t('dungeon.hud.toolbar.face_short') }}</span>
                <lib-game-glyph class="key" decorative [keys]="glyphKeys" [buttons]="glyphButtons" />
            </button>
        </div>
    `,
    styles: [
        `
            @use './dungeon-hud-chrome' as chrome;

            /* Design space: raw 1920x1080 px, fonts times --ui-font-scale.
               The button is ngx-ui's (focus and pressed are ngx-ui's); this
               only lays it out on a panel of the family. */
            :host {
                display: block;
                pointer-events: none;
            }

            .toolbar {
                display: flex;
                gap: 6px;
            }

            /* 44x44 or larger: the deck's touch floor (SC 2.5.8). The
               family's panel behind it, so it is never a transparent
               button over a bright floor (owner 2026-11-03: "all
               transparent and really hard to see"). */
            .tool {
                @include chrome.panel-frame;
                pointer-events: auto;
                display: inline-flex;
                align-items: center;
                gap: 8px;
                box-sizing: border-box;
                min-height: 44px;
                padding: 4px 12px;
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: chrome.$line-height;
                --hud-icon-size: 1.3em;
            }

            .key {
                /* 0.85 of 12px, the toolbar's word size (styles.scss's 0.85em). */
                --lib-game-glyph-font-size: max(var(--ui-text-floor, 0px), calc(0.85 * 12px * var(--ui-font-scale, 1)));
            }
        `,
    ],
})
export class DungeonHudToolbarComponent {
    protected readonly store = inject(DungeonTurnStore);
    private readonly trans = inject(TranslationService);

    protected readonly glyphKeys = FACE_GLYPH_KEYS;
    protected readonly glyphButtons = FACE_GLYPH_BUTTONS;
    /** `aria-keyshortcuts`: every key that faces in place. */
    protected readonly faceKeys = FACE_IN_PLACE_KEYS.join(' ');

    /** Which button fired (a click, a tap, Enter or pad A in focus mode). */
    readonly activated = output<HudToolbarButton>();

    protected t(key: string, params?: object): string {
        return String(this.trans.instant(key, params));
    }

    protected faceHint(): string {
        return this.t('dungeon.hud.toolbar.face_hint', { key: FACE_IN_PLACE_KEYS[0] });
    }

    /** Run one button. Public so the overlay and specs can drive it. */
    press(button: HudToolbarButton): void {
        if (button === 'face') this.store.setFaceInPlaceToggled(!this.store.faceInPlaceToggled());
        this.activated.emit(button);
    }
}
