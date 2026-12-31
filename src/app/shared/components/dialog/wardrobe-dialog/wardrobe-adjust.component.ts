import {
    ChangeDetectionStrategy,
    Component,
    ElementRef,
    afterRenderEffect,
    computed,
    effect,
    inject,
    input,
    linkedSignal,
    output,
    signal,
    untracked,
    viewChild,
} from '@angular/core';
import {
    LIB_GAME_CHOICE,
    LibGameButtonDirective,
    LibGameDragHandleDirective,
    LibGamepadButton,
    LibGamepadService,
    LibRovingToolbarDirective,
    LibRovingToolbarItemDirective,
    type LibGameDragDelta,
} from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import {
    ACCESSORY_FIT_RULES,
    DEFAULT_ACCESSORY_SLOT_FIT,
    type AccessoryFit,
    type AccessoryFitFacing,
    type AccessoryFitLayer,
    type AccessoryFitReach,
    type AccessoryFitSlot,
    type AccessorySlotFit,
} from '@singularity/pmd-contracts';
import { wardrobeKey } from '../../../config/accessories.config';
import { BALANCE } from '../../../config/balance.config';
import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import { keyName, padButtonName } from '../../../lib/controls-labels/controls-labels';
import {
    describeSlotFit,
    facingOf,
    hasOwnNudge,
    heldPixels,
    moveStep,
    nudgeAt,
    nudgeStep,
    nudgeWithin,
    reachAround,
    rotateStep,
    sidesMirrored,
    slotFitOf,
    withNudgeAt,
    withSlotFit,
    withoutOwnNudge,
    type FitStep,
    type FitTarget,
    type NudgeDirection,
} from '../../../lib/wardrobe/accessory-nudge';
import { SpeciesArtNoteComponent } from '../../species-art-note/species-art-note.component';
import { WARDROBE_FACINGS, WardrobePictures } from './wardrobe-pictures';
import { WardrobeShotComponent } from './wardrobe-shot.component';

/** Each layer's name on its radio. */
const LAYER_KEYS: Readonly<Record<AccessoryFitLayer, string>> = {
    auto: 'story.wardrobe.adjust.layer_option_auto',
    front: 'story.wardrobe.adjust.layer_option_front',
    behind: 'story.wardrobe.adjust.layer_option_behind',
};

/** Each arrow button's accessible name. */
const ARROW_KEYS: Readonly<Record<NudgeDirection, string>> = {
    up: 'story.wardrobe.adjust.up',
    down: 'story.wardrobe.adjust.down',
    left: 'story.wardrobe.adjust.left',
    right: 'story.wardrobe.adjust.right',
};

/** What is adjusted, in words. */
const TARGET_KEYS: Readonly<Record<FitTarget, string>> = {
    'all': 'story.wardrobe.adjust.all_directions',
    'down': 'story.wardrobe.adjust.facing.down',
    'down-right': 'story.wardrobe.adjust.facing.down-right',
    'right': 'story.wardrobe.adjust.facing.right',
    'up-right': 'story.wardrobe.adjust.facing.up-right',
    'up': 'story.wardrobe.adjust.facing.up',
    'up-left': 'story.wardrobe.adjust.facing.up-left',
    'left': 'story.wardrobe.adjust.facing.left',
    'down-left': 'story.wardrobe.adjust.facing.down-left',
};

/** One body pixel in CSS px before the picture is measured. */
const UNMEASURED_PIXEL_PX = 8;

let adjustSeq = 0;

/**
 * The wardrobe's Adjust tab (parent #7316, redesigned by the owner's
 * feedback of 2026-12-23): one large picture of the Pokémon, the piece moved
 * on it, and the 8 directions beside it as the picker, each where it faces,
 * with All directions in their middle. Everything works on the dialog's DRAFT
 * nudge; nothing here saves, the dialog's Save does.
 *
 * What an edit acts on (`target`):
 *  - **All directions** (the default) is the slot's shared nudge. A direction
 *    with one of its own keeps it, and is marked.
 *  - **One direction** gets a nudge of its own, starting from the one it
 *    followed. With **Mirror left and right** its twin on the other side gets
 *    the mirror image. Mirror starts on, except on a slot saved with sides
 *    that differ, where the first press would otherwise overwrite one.
 *  - **Reset this direction** makes it (and its twin, mirrored) follow All
 *    directions again; **Reset to default** clears the slot.
 *
 * Input (doc 86):
 *  - The piece, the direction and the layer are radio groups: Left/Right
 *    change the choice, Up/Down walk on (`DialogService`).
 *  - The large picture is ngx-ui's `libGameDragHandle`: dragged by mouse or
 *    finger, a body pixel at a time. For keys and the pad it is a group the
 *    player opts in to (§2.3), or walking down the dialog would move the hat
 *    on the way past: Enter, Space, A or a click on it, then the arrow keys
 *    (W/A/S/D) or the d-pad move the piece. Escape, B, Enter, Space or A
 *    again stops, and so does moving focus away; the piece stays where it
 *    was put. Escape in the middle of a drag puts it back. A direction held
 *    down speeds up (`heldPixels`), and Shift with an arrow key moves
 *    `BALANCE.wardrobeHeldNudge.shiftPx`.
 *  - The four one-pixel arrows under it are for a pointer (§2.6, WCAG 2.5.7),
 *    not tab stops: the picture is the same steps' key and pad route.
 *  - The turns and resets are one toolbar (`libRovingToolbar`).
 *
 * A piece may go anywhere inside the Pokémon's own frame, facing by facing
 * (`accessoryReach`, off the pictures). A move past it, or past the turn's
 * limit (`ACCESSORY_FIT_RULES`), stops there and says so. The
 * nudge is always said in words ("Front right: 1 px up"), never shown by
 * position alone.
 */
@Component({
    selector: 'app-wardrobe-adjust',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
        LibGameButtonDirective, LibGameDragHandleDirective, LibRovingToolbarDirective, LibRovingToolbarItemDirective,
        SpeciesArtNoteComponent, WardrobeShotComponent, ...LIB_GAME_CHOICE,
    ],
    template: `
        @if (active(); as slot) {
        <div class="stage">
            <button #handle="libGameDragHandle" type="button" libGameBtn variant="secondary" libGameDragHandle class="picture"
                [disabled]="disabled()"
                [step]="1" [largeStep]="shiftPx"
                [aria-label]="t('story.wardrobe.adjust.move_piece', { slot: t(slotKey(slot)), facing: targetName() })"
                [attr.aria-describedby]="id + '-where ' + id + '-hint'"
                [attr.data-pmd-arrow-owner]="handle.grabbed() ? '' : null"
                (pointerdown)="press()" (pointerup)="pressed = false" (click)="pressed = false"
                (keyup)="release()" (dragStart)="beginMove()" (dragMove)="move($event)" (dragEnd)="endMove($event.committed)">
                @if (pictures.fallback()) {
                @if (pictures.portraitUrl(); as url) {
                <img class="portrait" [src]="url" alt="" draggable="false" />
                }
                <span class="note"><app-species-art-note [status]="pictures.artStatus()" /></span>
                } @else {
                <app-wardrobe-shot #view [facing]="facing()" />
                }
            </button>
            <div class="arrows" role="group" [attr.aria-label]="t('story.wardrobe.adjust.nudge_group')">
                @for (dir of arrows; track dir) {
                <button type="button" libGameBtn variant="secondary" class="arrow"
                    tabindex="-1" [disabled]="disabled()"
                    [attr.aria-label]="t(arrowKeys[dir])"
                    (click)="nudge(dir)"><span aria-hidden="true">{{ glyphs[dir] }}</span></button>
                }
            </div>
        </div>

        <div class="piece" role="radiogroup" [attr.aria-labelledby]="id + '-slot'">
            <span class="name" [id]="id + '-slot'">{{ t('story.wardrobe.adjust.slot') }}</span>
            @for (option of slots(); track option) {
            <label libGameChoice class="option">
                <input type="radio" libGameRadio [name]="id + '-slots'" [value]="option"
                    [checked]="option === slot" [disabled]="disabled()" (change)="pickSlot(option)" />
                {{ t(slotKey(option)) }}
            </label>
            }
        </div>

        <div class="directions">
            <div class="compass" role="radiogroup" [attr.aria-label]="t('story.wardrobe.adjust.direction')">
                <label libGameChoice class="cell all">
                    <input type="radio" libGameRadio [name]="id + '-directions'" value="all"
                        [checked]="target() === 'all'" [disabled]="disabled()" (change)="pickTarget('all')" />
                    <span>{{ t(targetKeys['all']) }}</span>
                </label>
                @for (option of facings; track option) {
                @let own = owns(option);
                @let drawn = !!pictures.shots()[option].picture;
                <label libGameChoice class="cell" [style.grid-area]="option">
                    <input type="radio" libGameRadio [name]="id + '-directions'" [value]="option"
                        [checked]="option === target()" [disabled]="disabled()" (change)="pickTarget(option)" />
                    <span class="facing" [class.sr-only]="drawn">{{ own ? t('story.wardrobe.adjust.own', { facing: t(targetKeys[option]) }) : t(targetKeys[option]) }}</span>
                    <app-wardrobe-shot [class.empty]="!drawn" [facing]="option" />
                    @if (own) {
                    <svg class="mark" viewBox="0 0 8 8" aria-hidden="true" focusable="false"><path d="M4 0 8 4 4 8 0 4Z" /></svg>
                    }
                </label>
                }
            </div>
            <label libGameChoice class="option mirror">
                <input type="checkbox" libGameCheckbox [checked]="mirror()" [disabled]="disabled()"
                    (change)="mirrorChoice.set(!mirror())" />
                {{ t('story.wardrobe.adjust.mirror') }}
            </label>
        </div>

        <div class="tools">
            <div class="layers" role="radiogroup" [attr.aria-labelledby]="id + '-layer'">
                <span class="name" [id]="id + '-layer'">{{ t('story.wardrobe.adjust.layer') }}</span>
                @for (layer of layers; track layer) {
                <label libGameChoice class="option">
                    <input type="radio" libGameRadio [name]="id + '-layers'" [value]="layer"
                        [checked]="layer === current().layer" [disabled]="disabled()" (change)="setLayer(layer)" />
                    {{ t(layerKeys[layer]) }}
                </label>
                }
            </div>
            <div class="turns" libRovingToolbar [attr.aria-label]="t('story.wardrobe.adjust.tools')">
                <button type="button" libGameBtn variant="secondary" libRovingToolbarItem class="rotate-left"
                    [disabled]="disabled()" (click)="rotate(-1)">{{ t('story.wardrobe.adjust.rotate_left') }}</button>
                <button type="button" libGameBtn variant="secondary" libRovingToolbarItem class="rotate-right"
                    [disabled]="disabled()" (click)="rotate(1)">{{ t('story.wardrobe.adjust.rotate_right') }}</button>
                <button type="button" libGameBtn variant="secondary" libRovingToolbarItem class="reset-direction"
                    [disabled]="disabled()" (click)="resetDirection()">{{ t('story.wardrobe.adjust.reset_direction') }}</button>
                <button type="button" libGameBtn variant="secondary" libRovingToolbarItem class="reset"
                    [disabled]="disabled()" (click)="reset()">{{ t('story.wardrobe.adjust.reset') }}</button>
            </div>
        </div>

        <div class="words">
            <p class="where" [id]="id + '-where'" role="status" aria-live="polite">{{ where() }}@if (notice()) {<span class="notice"> {{ notice() }}</span>}</p>
            <p class="hint" [id]="id + '-hint'">{{ hint() }}@if (target() === 'all' && anyOwn()) {
                <span class="kept"><svg class="mark" viewBox="0 0 8 8" aria-hidden="true" focusable="false"><path d="M4 0 8 4 4 8 0 4Z" /></svg> {{ t('story.wardrobe.adjust.own_kept') }}</span>}</p>
        </div>
        } @else {
        <p class="empty-slot">{{ t('story.wardrobe.adjust.none_worn') }}</p>
        }
    `,
    styles: [`
        :host { display: grid; gap: 6px 10px; align-items: start;
            grid-template-columns: minmax(0, 158px) minmax(0, 138px) minmax(0, 1fr);
            grid-template-areas: 'stage piece piece' 'stage directions tools' 'words words words';
            grid-template-rows: auto 1fr auto; }
        p { margin: 0; }
        p, button, label, .name { font-size: calc(13px * var(--ui-font-scale, 1)); line-height: 1.2; }
        .empty-slot { grid-column: 1 / -1; }
        /* One row of a choice: the box, its words, no more padding than the ring needs. */
        .option { --lib-game-choice-gap: 5px; --lib-game-choice-padding: 0 4px; --lib-game-choice-box-size: 13px; }

        .stage { grid-area: stage; display: grid; gap: 4px; }
        .picture { display: grid; grid-template-columns: minmax(0, 1fr); place-items: center; width: 100%; aspect-ratio: 1;
            padding: var(--lib-game-ring-clearance); }
        .portrait { width: 50%; image-rendering: pixelated; }
        .arrows { display: flex; justify-content: center; gap: 4px; }
        .arrow { min-width: max(20px, var(--ui-target-min, 24px)); min-height: var(--ui-target-min, 24px);
            padding: var(--lib-game-ring-clearance); }

        .piece { grid-area: piece; display: flex; flex-wrap: wrap; align-items: center; gap: 0 6px; }

        .directions { grid-area: directions; }
        .compass { display: grid; gap: 2px; grid-template-columns: repeat(3, minmax(0, 1fr));
            grid-template-areas: 'up-left up up-right' 'left all right' 'down-left down down-right'; }
        .cell { position: relative; justify-content: center; aspect-ratio: 1; background: rgba(255, 255, 255, 0.05);
            --lib-game-choice-padding: 2px; --lib-game-choice-gap: 2px; --lib-game-choice-box-size: 11px; }
        /* The dot and the mark sit at the feet: the hat is what the picture is for. */
        .cell input { position: absolute; z-index: 1; bottom: 3px; left: 3px; }
        .cell.all { grid-area: all; flex-direction: column; }
        .cell.all input { position: static; }
        .cell.all, .facing { font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1))); text-align: center; }
        .cell:has(.empty) { flex-direction: column; }
        .empty { aspect-ratio: auto; }
        .mark { width: 8px; height: 8px; fill: var(--pmd-gold); stroke: #000; stroke-width: 1; }
        .cell .mark { position: absolute; z-index: 1; bottom: 4px; right: 4px; }

        .tools { grid-area: tools; display: grid; gap: 6px; grid-template-areas: 'layers' 'turns'; }
        .layers { grid-area: layers; display: grid; }
        .turns { grid-area: turns; display: grid; gap: 3px; grid-template-columns: repeat(2, minmax(0, 1fr)); }
        .turns button { min-height: var(--ui-target-min, 24px); padding: var(--lib-game-ring-clearance); }
        .reset-direction, .reset { grid-column: 1 / -1; }

        .words { grid-area: words; display: grid; gap: 2px; }
        .hint { font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1))); }

        /* A phone held upright: the picture on top, the picker beside the turns under it, the layers in one row. */
        @media (max-width: 500px) {
            :host { grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr); grid-template-rows: none;
                grid-template-areas: 'stage stage' 'words words' 'piece piece' 'directions turns' 'layers layers'; }
            .picture { width: 60%; justify-self: center; }
            .tools { display: contents; }
            .layers { display: flex; flex-wrap: wrap; align-items: center; gap: 0 6px; }
        }
    `],
})
export class WardrobeAdjustComponent {
    private readonly trans = inject(TranslationService);
    private readonly inputDevice = inject(InputDeviceService);
    protected readonly pictures = inject(WardrobePictures);

    /** The fit slots something is worn in, in the wardrobe's order. */
    readonly slots = input<readonly AccessoryFitSlot[]>([]);
    /** The draft's nudges. */
    readonly fit = input<AccessoryFit>({});
    readonly disabled = input(false);
    /** The draft after a press. */
    readonly fitChange = output<AccessoryFit>();

    protected readonly id = `pmd-wardrobe-adjust-${++adjustSeq}`;
    protected readonly arrows: readonly NudgeDirection[] = ['left', 'up', 'down', 'right'];
    protected readonly glyphs: Readonly<Record<NudgeDirection, string>> = { up: '▲', down: '▼', left: '◀', right: '▶' };
    protected readonly arrowKeys = ARROW_KEYS;
    protected readonly layers = ACCESSORY_FIT_RULES.layers;
    protected readonly layerKeys = LAYER_KEYS;
    protected readonly targetKeys = TARGET_KEYS;
    protected readonly facings = WARDROBE_FACINGS;
    protected readonly slotKey = wardrobeKey;
    protected readonly shiftPx = BALANCE.wardrobeHeldNudge.shiftPx;

    /** The slot being adjusted: kept while it is still worn, else the first worn one. */
    readonly active = linkedSignal<readonly AccessoryFitSlot[], AccessoryFitSlot | null>({
        source: this.slots,
        computation: (slots, previous) =>
            previous?.value && slots.includes(previous.value) ? previous.value : (slots[0] ?? null),
    });
    /** What an edit acts on. */
    readonly target = signal<FitTarget>('all');
    /** The way the large picture faces: All directions is shown from the front, as its x is stored. */
    protected readonly facing = computed<AccessoryFitFacing>(() => facingOf(this.target()));
    /** A move that went no further, or a reset with nothing to do, said once. */
    protected readonly notice = signal('');
    /**
     * The draft as this component last made it, reset whenever the dialog
     * hands a new one down. Presses read THIS, not the input: two presses
     * before the next change detection (a held arrow key's repeats) would
     * otherwise both step from the same stale draft and lose one.
     */
    private readonly draft = linkedSignal(() => this.fit());

    private readonly slotFit = computed<AccessorySlotFit>(() => {
        const slot = this.active();
        return slot ? slotFitOf(this.draft(), slot) : DEFAULT_ACCESSORY_SLOT_FIT;
    });
    /** How far the piece may go in the direction in view; undefined until the game has drawn it. */
    private readonly known = computed(() => this.reachOf(this.facing()));
    /** The nudge the target draws now: inside the frame, wherever a saved one points. */
    protected readonly current = computed(() => nudgeWithin(nudgeAt(this.slotFit(), this.target()), this.known()));
    private readonly reach = computed(() => reachAround(this.known(), this.current()));
    protected readonly anyOwn = computed(() => !!this.slotFit().facings);

    /** The player's own choice of Mirror; null until they make one. */
    protected readonly mirrorChoice = signal<boolean | null>(null);
    /**
     * Read when a slot comes up and when its frame is first known, not on
     * every edit: an edit never flips the box under the player.
     */
    private readonly mirrorStart = linkedSignal<string, boolean>({
        source: () => `${this.active()}:${!!this.known()}`,
        computation: () => untracked(() => sidesMirrored(this.slotFit(), facing => this.reachOf(facing))),
    });
    protected readonly mirror = computed(() => this.mirrorChoice() ?? this.mirrorStart());

    protected readonly targetName = computed(() => this.t(TARGET_KEYS[this.target()]));

    protected readonly where = computed(() => {
        const target = this.target();
        const words = describeSlotFit(this.current(), (key, params) => this.t(key, params), target);
        const follows = target !== 'all' && this.anyOwn() && !this.owns(target);
        return this.t('story.wardrobe.adjust.where', {
            slot: this.targetName(),
            fit: follows ? this.t('story.wardrobe.adjust.follows_all', { fit: words }) : words,
        });
    });

    /** What the picture answers, on the device in hand, the keys named by `controls-labels.ts`. */
    protected readonly hint = computed(() => {
        const t = (key: string, params?: object) => this.t(key, params);
        const grabbed = this.handle()?.grabbed() ?? false;
        switch (this.inputDevice.device()) {
            case 'touch':
                return this.t('story.wardrobe.adjust.drag_touch');
            case 'gamepad': {
                const family = this.inputDevice.padFamily();
                return this.t(grabbed ? 'story.wardrobe.adjust.hint_pad_on' : 'story.wardrobe.adjust.drag_pad', {
                    confirm: padButtonName(LibGamepadButton.A, t, family),
                    cancel: padButtonName(LibGamepadButton.B, t, family),
                });
            }
            default:
                return this.t(grabbed ? 'story.wardrobe.adjust.hint_keys_on' : 'story.wardrobe.adjust.drag_keys', {
                    enter: keyName('enter', t),
                    escape: keyName('escape', t),
                });
        }
    });

    private readonly handle = viewChild<LibGameDragHandleDirective>('handle');
    private readonly view = viewChild('view', { read: ElementRef<HTMLElement> });
    /** One body pixel on the large picture, in CSS px on the screen (the pane's zoom included). */
    protected readonly pixel = signal(UNMEASURED_PIXEL_PX);

    /** A pointer is down on the picture: its travel is absolute, a key's is a step. */
    protected pressed = false;
    /**
     * The slot's nudge when the pointer went down, and where the pointer has
     * taken the piece since: in body pixels, fractions and all, past a limit too.
     */
    private from: { slot: AccessorySlotFit; x: number; y: number } | null = null;
    /** The handle's offset at its last move. */
    private last: LibGameDragDelta = { dx: 0, dy: 0 };
    /** The direction being held, since when, and its last move: until a key, a button or the stick is let go. */
    private run: { direction: string; since: number; at: number } | null = null;

    constructor() {
        effect(() => this.pictures.lead.set(this.facing()));
        const pad = inject(LibGamepadService);
        let padHeld = false;
        effect(() => {
            const { buttons, sticks } = pad.heldInputs();
            const held = buttons.size + sticks.size > 0;
            if (padHeld && !held) this.release();
            padHeld = held;
        });
        afterRenderEffect({
            read: onCleanup => {
                const box = this.pictures.box();
                const view = this.view()?.nativeElement as HTMLElement | undefined;
                if (!box || !view) return;
                const measure = () => {
                    const width = view.getBoundingClientRect().width;
                    this.pixel.set(width > 0 ? width / box.width : UNMEASURED_PIXEL_PX);
                };
                measure();
                if (typeof ResizeObserver === 'undefined') return;
                const observer = new ResizeObserver(measure);
                observer.observe(view);
                onCleanup(() => observer.disconnect());
            },
        });
    }

    protected t(key: string, params?: object): string {
        return this.trans.instant(key, params) as string;
    }

    private reachOf(facing: AccessoryFitFacing): AccessoryFitReach | undefined {
        const slot = this.active();
        return slot ? this.pictures.reach(slot, facing) : undefined;
    }

    protected owns(facing: AccessoryFitFacing): boolean {
        return hasOwnNudge(this.slotFit(), facing);
    }

    protected pickSlot(slot: AccessoryFitSlot): void {
        this.notice.set('');
        this.active.set(slot);
    }

    protected pickTarget(target: FitTarget): void {
        this.notice.set('');
        this.target.set(target);
    }

    protected press(): void {
        this.pressed = true;
        const { x, y } = this.current();
        this.from = { slot: this.slotFit(), x, y };
    }

    protected beginMove(): void {
        this.last = { dx: 0, dy: 0 };
    }

    /**
     * A dragged piece goes with the finger, past a limit and back, each bit
     * of travel at the scale the picture has then: it widens as the piece
     * nears its edge. A key's or the d-pad's move counts from where the piece
     * is, so a press back from a limit moves it at once.
     */
    protected move(to: LibGameDragDelta): void {
        const dx = to.dx - this.last.dx;
        const dy = to.dy - this.last.dy;
        this.last = to;
        let { x, y } = this.current();
        if (this.pressed && this.from) {
            this.from.x += dx / this.pixel();
            this.from.y += dy / this.pixel();
            x = Math.round(this.from.x);
            y = Math.round(this.from.y);
        } else {
            // The handle's steps are body pixels here: 1, or `shiftPx` with Shift.
            const pixels = Math.max(Math.round(Math.abs(dx + dy)), this.heldFor(`${Math.sign(dx)},${Math.sign(dy)}`));
            x += Math.sign(dx) * pixels;
            y += Math.sign(dy) * pixels;
        }
        const step = moveStep(this.current(), x, y, this.reach());
        this.apply(step, step.fit.x !== x || step.fit.y !== y);
    }

    /** How many pixels this step of `direction` moves: more the longer it has been held. */
    private heldFor(direction: string): number {
        const now = performance.now();
        const run = this.run?.direction === direction ? this.run : null;
        this.run = { direction, since: run?.since ?? now, at: now };
        return run ? heldPixels(now - run.since, now - run.at) : 1;
    }

    /** Whatever was held is let go: the next press is one pixel again. */
    protected release(): void {
        this.run = null;
    }

    /** Let go. An interrupted drag (Escape, a lost pointer) goes back; stopping the keys or the pad keeps the piece where it is. */
    protected endMove(committed: boolean): void {
        if (!committed && this.pressed && this.from) this.write(this.from.slot);
        this.pressed = false;
        this.release();
    }

    protected nudge(direction: NudgeDirection): void {
        const step = nudgeStep(this.current(), direction, this.reach());
        this.apply(step, !step.changed);
    }

    protected rotate(turn: 1 | -1): void {
        const step = rotateStep(this.current(), turn);
        this.apply(step, !step.changed);
    }

    protected setLayer(layer: AccessoryFitLayer): void {
        this.apply({ fit: { ...this.current(), layer }, changed: layer !== this.current().layer });
    }

    /** This direction (and its twin, mirrored) follows All directions again. */
    protected resetDirection(): void {
        const target = this.target();
        if (target === 'all' || !this.owns(target)) {
            this.notice.set(this.t('story.wardrobe.adjust.follows_already'));
            return;
        }
        this.notice.set('');
        this.write(withoutOwnNudge(this.slotFit(), target, this.mirror()));
    }

    /** The whole slot: the shared nudge and every direction's own. */
    protected reset(): void {
        this.notice.set('');
        this.write(DEFAULT_ACCESSORY_SLOT_FIT);
    }

    private apply(step: FitStep, atLimit = false): void {
        if (this.disabled()) return;
        this.notice.set(atLimit ? this.t('story.wardrobe.adjust.limit') : '');
        if (step.changed) this.write(withNudgeAt(this.slotFit(), this.target(), step.fit, this.mirror()));
    }

    private write(fit: AccessorySlotFit): void {
        const slot = this.active();
        if (!slot || this.disabled()) return;
        const next = withSlotFit(this.draft(), slot, fit);
        this.draft.set(next);
        this.fitChange.emit(next);
    }
}
