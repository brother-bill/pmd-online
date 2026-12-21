import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    type ElementRef,
    computed,
    inject,
    input,
    linkedSignal,
    output,
    signal,
    viewChild,
} from '@angular/core';
import {
    LIB_GAME_CHOICE,
    LibGameButtonDirective,
    LibGamepadButton,
    LibRovingToolbarDirective,
    LibRovingToolbarItemDirective,
} from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import {
    ACCESSORY_FIT_RULES,
    DEFAULT_ACCESSORY_SLOT_FIT,
    type AccessoryFit,
    type AccessoryFitLayer,
    type AccessoryFitSlot,
} from '@singularity/pmd-contracts';
import { wardrobeKey } from '../../../config/accessories.config';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import { keyName, padButtonName } from '../../../lib/controls-labels/controls-labels';
import {
    describeSlotFit,
    nudgeStep,
    rotateStep,
    slotFitOf,
    withSlotFit,
    type FitStep,
    type NudgeDirection,
} from '../../../lib/wardrobe/accessory-nudge';

/** The arrow keys the opted-in nudge pad answers (WASD arrives as these, `DialogService.navKeyFor`). */
const PAD_KEYS: Readonly<Record<string, NudgeDirection>> = {
    ArrowUp: 'up',
    ArrowDown: 'down',
    ArrowLeft: 'left',
    ArrowRight: 'right',
};

/** Each layer's name on its radio. */
const LAYER_KEYS: Readonly<Record<AccessoryFitLayer, string>> = {
    auto: 'story.wardrobe.adjust.layer_option_auto',
    front: 'story.wardrobe.adjust.layer_option_front',
    behind: 'story.wardrobe.adjust.layer_option_behind',
};

/** Each pad arrow's accessible name. */
const ARROW_KEYS: Readonly<Record<NudgeDirection, string>> = {
    up: 'story.wardrobe.adjust.up',
    down: 'story.wardrobe.adjust.down',
    left: 'story.wardrobe.adjust.left',
    right: 'story.wardrobe.adjust.right',
};

let adjustSeq = 0;

/**
 * The wardrobe's Adjust tab (parent #7316): for one worn slot at a time, a
 * nudge pad, the layer, a turn and a reset, over the dialog's DRAFT nudge.
 * Nothing here saves; the dialog's Save does.
 *
 * Input (doc 86):
 *  - The slot picker and the layer are radio groups (`libGameChoice` +
 *    `libGameRadio`, as the player card's Edit look): Left/Right change the
 *    choice, Up/Down walk on to the next row (`DialogService`).
 *  - The nudge pad is ONE stop, its middle button, and a group the player
 *    opts in to (§2.3): Enter, Space or A on it starts nudging, and only
 *    then do the arrow keys (and W/A/S/D, and the d-pad, which the dialog
 *    forwards to an arrow owner as arrow keys) move the piece, a pixel a
 *    press. Escape, B, Enter, Space or A again stops, and focus stays on
 *    the pad. Moving focus away stops too. While nudging, the pad holds the
 *    pad's B (`DialogService.claimInput`), so B stops nudging rather than
 *    closing the dialog.
 *  - The four arrows around it are buttons for a pointer (§2.6), not stops:
 *    the keyboard and the pad reach the same steps through the opt-in.
 *  - Rotate left, Rotate right and Reset are one toolbar (`libRovingToolbar`).
 *
 * A press past a limit (`ACCESSORY_FIT_RULES`) moves nothing and says so.
 * The slot's nudge is always said in words ("2 px right, 1 px up"), never
 * shown by position alone.
 */
@Component({
    selector: 'app-wardrobe-adjust',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, LibRovingToolbarDirective, LibRovingToolbarItemDirective, ...LIB_GAME_CHOICE],
    template: `
        @if (active(); as slot) {
        <div class="row" role="radiogroup" [attr.aria-labelledby]="id + '-slot'">
            <span class="name" [id]="id + '-slot'">{{ t('story.wardrobe.adjust.slot') }}</span>
            @for (option of slots(); track option) {
            <label libGameChoice class="option">
                <input type="radio" libGameRadio [name]="id + '-slots'" [value]="option"
                    [checked]="option === slot" [disabled]="disabled()" (change)="active.set(option)" />
                {{ t(slotKey(option)) }}
            </label>
            }
        </div>

        <div class="nudge">
            <div #pad class="pad" role="group" [attr.aria-label]="t('story.wardrobe.adjust.nudge_group')">
                @for (dir of arrows; track dir) {
                <button type="button" libGameBtn variant="secondary" class="arrow" [style.grid-area]="dir"
                    tabindex="-1" [disabled]="disabled()"
                    [attr.aria-label]="t(arrowKeys[dir])"
                    (click)="nudge(dir)"><span aria-hidden="true">{{ glyphs[dir] }}</span></button>
                }
                <button #center type="button" libGameBtn variant="secondary" class="center"
                    [disabled]="disabled()"
                    [attr.aria-pressed]="engaged()"
                    [attr.data-pmd-arrow-owner]="engaged() ? '' : null"
                    [attr.aria-describedby]="id + '-where ' + id + '-hint'"
                    (keydown)="onPadKey($event)"
                    (click)="toggle()"
                    (blur)="optOut()">{{ t('story.wardrobe.adjust.nudge') }}</button>
            </div>
            <div class="words">
                <p class="where" [id]="id + '-where'" role="status" aria-live="polite">{{ where() }}@if (notice()) {<span class="notice"> {{ notice() }}</span>}</p>
                <p class="hint" [id]="id + '-hint'">{{ hint() }}</p>
            </div>
        </div>

        <div class="row" role="radiogroup" [attr.aria-labelledby]="id + '-layer'">
            <span class="name" [id]="id + '-layer'">{{ t('story.wardrobe.adjust.layer') }}</span>
            @for (layer of layers; track layer) {
            <label libGameChoice class="option">
                <input type="radio" libGameRadio [name]="id + '-layers'" [value]="layer"
                    [checked]="layer === slotFit().layer" [disabled]="disabled()" (change)="setLayer(layer)" />
                {{ t(layerKeys[layer]) }}
            </label>
            }
        </div>

        <div class="tools" libRovingToolbar [attr.aria-label]="t('story.wardrobe.adjust.tools')">
            <button type="button" libGameBtn variant="secondary" libRovingToolbarItem class="rotate-left"
                [disabled]="disabled()" (click)="rotate(-1)">{{ t('story.wardrobe.adjust.rotate_left') }}</button>
            <button type="button" libGameBtn variant="secondary" libRovingToolbarItem class="rotate-right"
                [disabled]="disabled()" (click)="rotate(1)">{{ t('story.wardrobe.adjust.rotate_right') }}</button>
            <button type="button" libGameBtn variant="secondary" libRovingToolbarItem class="reset"
                [disabled]="disabled()" (click)="reset()">{{ t('story.wardrobe.adjust.reset') }}</button>
        </div>
        } @else {
        <p class="empty">{{ t('story.wardrobe.adjust.none_worn') }}</p>
        }
    `,
    styles: [`
        :host { display: flex; flex-direction: column; gap: 6px; }
        p { margin: 0; }
        p, button, label, .name { font-size: calc(13px * var(--ui-font-scale, 1)); line-height: 1.2; }
        .row { display: flex; flex-wrap: wrap; align-items: center; gap: 2px 8px; }
        .name { flex-basis: 100%; }
        .nudge { display: flex; align-items: center; gap: 8px; }
        .pad { flex: none; display: grid; gap: 2px;
            grid-template-columns: minmax(var(--ui-target-min, 24px), max-content) auto minmax(var(--ui-target-min, 24px), max-content);
            grid-template-areas: '. up .' 'left center right' '. down .'; }
        .arrow { min-width: var(--ui-target-min, 24px); min-height: var(--ui-target-min, 24px); padding: 5px; }
        .center { grid-area: center; min-height: var(--ui-target-min, 24px); }
        .words { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; }
        .hint { font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1))); opacity: 0.85; }
        .tools { display: flex; flex-wrap: wrap; gap: 4px; }
        .tools button { min-height: var(--ui-target-min, 24px); }
    `],
})
export class WardrobeAdjustComponent {
    private readonly trans = inject(TranslationService);
    private readonly dialogs = inject(DialogService);
    private readonly inputDevice = inject(InputDeviceService);

    /** The fit slots something is worn in, in the wardrobe's order. */
    readonly slots = input<readonly AccessoryFitSlot[]>([]);
    /** The draft's nudges. */
    readonly fit = input<AccessoryFit>({});
    readonly disabled = input(false);
    /** The draft after a press. */
    readonly fitChange = output<AccessoryFit>();

    protected readonly id = `pmd-wardrobe-adjust-${++adjustSeq}`;
    protected readonly arrows: readonly NudgeDirection[] = ['up', 'left', 'right', 'down'];
    protected readonly glyphs: Readonly<Record<NudgeDirection, string>> = { up: '▲', down: '▼', left: '◀', right: '▶' };
    protected readonly arrowKeys = ARROW_KEYS;
    protected readonly layers = ACCESSORY_FIT_RULES.layers;
    protected readonly layerKeys = LAYER_KEYS;
    protected readonly slotKey = wardrobeKey;

    /** The slot being adjusted: kept while it is still worn, else the first worn one. */
    readonly active = linkedSignal<readonly AccessoryFitSlot[], AccessoryFitSlot | null>({
        source: this.slots,
        computation: (slots, previous) =>
            previous?.value && slots.includes(previous.value) ? previous.value : (slots[0] ?? null),
    });
    /** Opted in to the nudge pad (doc 86 §2.3): the arrows nudge. */
    readonly engaged = signal(false);
    /** A press that moved nothing, said once. */
    protected readonly notice = signal('');
    /**
     * The draft as this component last made it, reset whenever the dialog
     * hands a new one down. Presses read THIS, not the input: two presses
     * before the next change detection (a held arrow key's repeats) would
     * otherwise both step from the same stale draft and lose one.
     */
    private readonly draft = linkedSignal(() => this.fit());

    protected readonly slotFit = computed(() => {
        const slot = this.active();
        return slot ? slotFitOf(this.draft(), slot) : DEFAULT_ACCESSORY_SLOT_FIT;
    });

    protected readonly where = computed(() => {
        const slot = this.active();
        if (!slot) return '';
        return this.t('story.wardrobe.adjust.where', {
            slot: this.t(wardrobeKey(slot)),
            fit: describeSlotFit(this.slotFit(), (key, params) => this.t(key, params)),
        });
    });

    /** What the pad answers, on the device in hand, the keys named by `controls-labels.ts`. */
    protected readonly hint = computed(() => {
        const t = (key: string, params?: object) => this.t(key, params);
        switch (this.inputDevice.device()) {
            case 'touch':
                return this.t('story.wardrobe.adjust.hint_touch');
            case 'gamepad': {
                const family = this.inputDevice.padFamily();
                return this.t(this.engaged() ? 'story.wardrobe.adjust.hint_pad_on' : 'story.wardrobe.adjust.hint_pad', {
                    confirm: padButtonName(LibGamepadButton.A, t, family),
                    cancel: padButtonName(LibGamepadButton.B, t, family),
                });
            }
            default:
                return this.t(this.engaged() ? 'story.wardrobe.adjust.hint_keys_on' : 'story.wardrobe.adjust.hint_keys', {
                    enter: keyName('enter', t),
                    escape: keyName('escape', t),
                });
        }
    });

    private readonly pad = viewChild<ElementRef<HTMLElement>>('pad');
    private releaseClaim: (() => void) | null = null;

    constructor() {
        inject(DestroyRef).onDestroy(() => this.optOut());
    }

    protected t(key: string, params?: object): string {
        return this.trans.instant(key, params) as string;
    }

    /** Enter, Space or A on the pad's middle (a click), or a tap on it: start or stop nudging. */
    protected toggle(): void {
        if (this.engaged()) this.optOut();
        else this.optIn();
    }

    private optIn(): void {
        const element = this.pad()?.nativeElement;
        if (!element || this.disabled()) return;
        this.engaged.set(true);
        this.releaseClaim?.();
        this.releaseClaim = this.dialogs.claimInput({ element, cancel: () => this.optOut() });
    }

    /** Stop nudging; focus stays where it is. */
    protected optOut(): void {
        this.releaseClaim?.();
        this.releaseClaim = null;
        this.engaged.set(false);
    }

    /** While nudging, the arrows nudge and Escape stops; otherwise nothing here is answered. */
    protected onPadKey(event: KeyboardEvent): void {
        if (!this.engaged() || event.altKey || event.ctrlKey || event.metaKey) return;
        if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            this.optOut();
            return;
        }
        const direction = PAD_KEYS[event.key];
        if (!direction) return;
        event.preventDefault();
        event.stopPropagation();
        this.nudge(direction);
    }

    protected nudge(direction: NudgeDirection): void {
        this.apply(nudgeStep(this.slotFit(), direction));
    }

    protected rotate(turn: 1 | -1): void {
        this.apply(rotateStep(this.slotFit(), turn));
    }

    protected setLayer(layer: AccessoryFitLayer): void {
        this.apply({ fit: { ...this.slotFit(), layer }, changed: layer !== this.slotFit().layer });
    }

    protected reset(): void {
        this.apply({ fit: DEFAULT_ACCESSORY_SLOT_FIT, changed: true });
    }

    private apply(step: FitStep): void {
        const slot = this.active();
        if (!slot || this.disabled()) return;
        if (!step.changed) {
            this.notice.set(this.t('story.wardrobe.adjust.limit'));
            return;
        }
        this.notice.set('');
        const next = withSlotFit(this.draft(), slot, step.fit);
        this.draft.set(next);
        this.fitChange.emit(next);
    }
}
