import { ChangeDetectionStrategy, Component, computed, inject, output } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { LibGameButtonDirective, LibGameGlyphComponent, LibRovingToolbarDirective, LibRovingToolbarItemDirective } from '@singularity/ngx-ui';
import { DungeonTurnStore } from '../../lib/turn-system';
import { FACE_IN_PLACE_BUTTON, FACE_IN_PLACE_KEYS } from '../../../../shared/config/dungeon-grid/dungeon.config';
import { HudIconComponent } from '../../../../shared/components/hud-icon/hud-icon.component';
import { keyName } from '../../../../shared/lib/controls-labels/controls-labels';
import { provideInputGlyphDevice } from '../../../../core/services/input/input-glyph-device';
import { InputBindingsService } from '../../../../core/services/input/input-bindings.service';
import { INPUT_ACTIONS } from '../../../../shared/config/input-bindings.config';
import { UiSettingsService } from '../../../../core/services/ui-settings/ui-settings.service';
import { PhoneLayoutService } from '../../services/phone-layout/phone-layout.service';
import { TutorialSkipState } from '../../../story/services/tutorial-skip-controls.service';

/**
 * The HUD toolbar's buttons. Face alone since the owner's 2026-11-03
 * playtest: "All the buttons aren't even needed/don't work… The 'Face'
 * button is helpful though". The minimap, team and log buttons went: the
 * minimap cycles with M (it stays top-right), the team section folds from
 * its own tab and the log from its own arrow, all three keys still
 * rebindable. Skip tutorial joined it on a tutorial floor (R70, owner
 * 2026-11-28): it floated over the bar before, nearly invisible.
 */
export type HudToolbarButton = 'skip' | 'slots' | 'face';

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
 * A binding token (`f6`, `shift+p`) as `aria-keyshortcuts` spells it
 * (`F6`, `Shift+P`): a letter or an F key in capitals, a named key or a
 * modifier with its first letter up.
 */
function ariaKeyName(token: string): string {
    return token
        .split('+')
        .map(part => (part.length === 1 || /^f\d{1,2}$/.test(part) ? part.toUpperCase() : part.charAt(0).toUpperCase() + part.slice(1)))
        .join('+');
}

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
        @if (skip.failed()) {
            <p class="skip-failure" role="status">{{ t('story.tutorial.skip.recoveryFailed') }}</p>
        }
        <div class="toolbar" data-hud-obstacle libRovingToolbar [attr.aria-label]="t('dungeon.hud.toolbar.aria')">
            @if (skip.visible()) {
            <button
                type="button"
                libGameBtn
                variant="secondary"
                libRovingToolbarItem
                class="tool"
                [class.pmd-hud-btn]="slotsFold()"
                data-hud-tool="skip"
                [disabled]="skip.busy()"
                [attr.aria-busy]="skip.busy() || null"
                [attr.aria-keyshortcuts]="skipKeys()"
                [title]="skipHint()"
                (mousedown)="$event.preventDefault()"
                (click)="press('skip')">
                <span class="label">{{ t('story.tutorial.skip.label') }}</span>
                <lib-game-glyph class="key" decorative [keys]="skipGlyphKeys()" [buttons]="skipGlyphButtons()" />
            </button>
            }
            @if (slotsFold()) {
            <!-- A phone on its side (doc 69 §7): fold the quick-slot row
                 under this strip away, for the height. The name says whose
                 row it is, aria-expanded whether it is up. -->
            <button
                type="button"
                libGameBtn
                variant="secondary"
                libRovingToolbarItem
                class="tool pmd-hud-btn"
                data-hud-tool="slots"
                aria-controls="dhud-quick-row"
                [attr.aria-expanded]="slotsShown()"
                [attr.aria-label]="t('dungeon.hud.items.aria')"
                [title]="t('dungeon.hud.items.aria')"
                (mousedown)="$event.preventDefault()"
                (click)="press('slots')">
                <app-hud-icon class="glyph" name="bag" />
                <span class="label" aria-hidden="true">{{ t('touch_controls.r_caption') }}</span>
                <app-hud-icon class="glyph" [name]="slotsShown() ? 'chevron-down' : 'chevron-up'" />
            </button>
            }
            <button
                type="button"
                libGameBtn
                variant="secondary"
                libRovingToolbarItem
                class="tool"
                [class.pmd-hud-btn]="slotsFold()"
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
                display: flex;
                flex-direction: column;
                align-items: flex-end;
                gap: 6px;
                min-width: 0;
                pointer-events: none;
            }

            /* A skip that could not finish says so here, on its own line
               over the buttons and as wide as the bar, where it floated
               bottom-right over the bar before (R70). Contained inline, so
               a long line wraps to the bar instead of widening it. */
            .skip-failure {
                @include chrome.panel-frame;
                align-self: stretch;
                contain: inline-size;
                margin: 0;
                padding: 6px 12px;
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.2;
            }

            .toolbar {
                flex: none;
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

            /* A phone on its side: the strip spans the bar, the fold at its
               left end and Face at its right. Each is drawn low, for the
               floor behind it, and still takes a finger's 44 CSS px: the
               rest of the target reaches up over the floor. */
            :host-context(.phone.landscape) {
                align-items: stretch;
            }

            :host-context(.phone.landscape) .tool {
                position: relative;
                min-width: chrome.$touch-floor;
            }

            :host-context(.phone.landscape) .tool::after {
                content: '';
                position: absolute;
                inset: calc(100% - #{chrome.$touch-floor}) 0 0;
            }

            :host-context(.phone.landscape) .tool:last-child {
                margin-left: auto;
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
    /** The tutorial's skip, offered while a tutorial floor registers one. */
    protected readonly skip = inject(TutorialSkipState);
    private readonly trans = inject(TranslationService);
    private readonly bindings = inject(InputBindingsService);
    private readonly ui = inject(UiSettingsService);
    private readonly layout = inject(PhoneLayoutService);

    /** The quick slots are a row of their own only on a phone on its side; there the row folds. */
    protected readonly slotsFold = computed(() => this.layout.phone() && !this.layout.portrait());
    protected readonly slotsShown = computed(
        () => this.ui.dungeonHudPrefs(this.layout.phone()).quickSlots === 'expanded',
    );

    protected readonly glyphKeys = FACE_GLYPH_KEYS;
    protected readonly glyphButtons = FACE_GLYPH_BUTTONS;
    /** `aria-keyshortcuts`: every key that faces in place. */
    protected readonly faceKeys = FACE_IN_PLACE_KEYS.join(' ');

    /** Which button fired (a click, a tap, Enter or pad A in focus mode). */
    readonly activated = output<HudToolbarButton>();

    protected t(key: string, params?: object): string {
        return String(this.trans.instant(key, params));
    }

    /**
     * Skip has no key of its own. HUD focus mode's key (F6, pad R3,
     * `dhud.hud-focus`, rebindable) lands on it, the toolbar's first item,
     * and Enter or A presses it: that is the key the glyph draws.
     */
    protected readonly skipGlyphKeys = computed(() => this.bindings.keysFor(INPUT_ACTIONS.DUNGEON_HUD_FOCUS).slice(0, 1));
    protected readonly skipGlyphButtons = computed(() => this.bindings.buttonsFor(INPUT_ACTIONS.DUNGEON_HUD_FOCUS).slice(0, 1));
    protected readonly skipKeys = computed(
        () => this.bindings.keysFor(INPUT_ACTIONS.DUNGEON_HUD_FOCUS).map(ariaKeyName).join(' ') || null,
    );

    /** "Skip tutorial (F6)", or the busy line while a skip is finishing. */
    protected skipHint(): string {
        const label = this.t(this.skip.busy() ? 'story.tutorial.skip.busy' : 'story.tutorial.skip.label');
        const token = this.skipGlyphKeys()[0];
        return token ? this.t('dungeon.hud.log.fold_hint', { label, key: keyName(token, (k, p) => this.t(k, p)) }) : label;
    }

    protected faceHint(): string {
        return this.t('dungeon.hud.toolbar.face_hint', { key: FACE_IN_PLACE_KEYS[0] });
    }

    /** Run one button. Public so the overlay and specs can drive it. */
    press(button: HudToolbarButton): void {
        if (button === 'face') this.store.setFaceInPlaceToggled(!this.store.faceInPlaceToggled());
        if (button === 'slots') this.ui.toggleDungeonHudFold('quickSlots', this.layout.phone());
        // The overlay hands focus back first, so the warning's close returns
        // it to the game rather than to this button (Space must stay the
        // attack). The warning is TutorialSkipControlsService's, unchanged.
        this.activated.emit(button);
        if (button === 'skip') void this.skip.request();
    }
}
