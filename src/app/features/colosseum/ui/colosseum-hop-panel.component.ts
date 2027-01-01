import { DOCUMENT } from '@angular/common';
import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    type ElementRef,
    afterRenderEffect,
    computed,
    effect,
    inject,
    input,
    signal,
    untracked,
    viewChild,
    viewChildren,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslationService } from '@singularity/ngx-utils';
import { LibGameButtonDirective, LibGamepadButton, LibGamepadService } from '@singularity/ngx-ui';
import {
    ColosseumHudStore,
    type HopFighterView,
    type HopMoveView,
    type HopTargetView,
} from '../services/colosseum-hud.store';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { dialogPresses } from '../../../core/services/dialog/dialog-presses';
import { takeWhenNoDialog } from '../../../core/services/dialog/take-when-no-dialog';
import { InputBindingsService } from '../../../core/services/input/input-bindings.service';
import { InputDeviceService } from '../../../core/services/input/input-device.service';
import { FACE_IN_PLACE_BUTTON, FACE_IN_PLACE_KEYS } from '../../../shared/config/dungeon-grid/dungeon.config';
import { INPUT_ACTIONS } from '../../../shared/config/input-bindings.config';
import { DIR_ORDER, DIRECTION_OFFSETS } from '../../../shared/lib/grid/grid-util';
import type { Direction8 } from '../../../shared/types/grid';
import { keyName, padButtonName } from '../../../shared/lib/controls-labels/controls-labels';
import { PmdDialogScrollDirective } from '../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-scroll.directive';
import { PmdScrollShellComponent } from '../../../shared/components/scrollbar/pmd-scroll-shell.component';
import { MovePreviewComponent } from '../../../shared/components/move-details/move-preview.component';
import { MovePreviewDirective } from '../../../shared/components/move-details/move-preview.directive';
import { MovePreviewController, type MovePreviewSide } from '../../../shared/components/move-details/move-preview.controller';
import { colosseumT } from './colosseum-hud.model';

/** An arrow for each facing, as the order panel shows it. */
const ARROW: Record<Direction8, string> = {
    up: '↑',
    'up-right': '↗',
    right: '→',
    'down-right': '↘',
    down: '↓',
    'down-left': '↙',
    left: '←',
    'up-left': '↖',
};

/** The arrow keys held while turning, as a facing (two make a diagonal). */
function facingOf(held: ReadonlySet<string>): Direction8 | null {
    const x = (held.has('ArrowRight') ? 1 : 0) - (held.has('ArrowLeft') ? 1 : 0);
    const y = (held.has('ArrowDown') ? 1 : 0) - (held.has('ArrowUp') ? 1 : 0);
    if (x === 0 && y === 0) return null;
    return DIR_ORDER.find(d => DIRECTION_OFFSETS[d].x === x && DIRECTION_OFFSETS[d].y === y) ?? null;
}

const ARROW_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
const FACE_KEYS = new Set<string>(FACE_IN_PLACE_KEYS.map(k => k.toLowerCase()));

/**
 * Hop-in, solo (doc 64 §3.6, "your side only"): the bout is paused on this
 * panel; nothing plays until it answers.
 *
 * - **Pick**: the backed side's standing fighters as numbered cards (name,
 *   HP). The same numbers stand over them on the field, the one under the
 *   cursor marked apart from the one already under control, so two of a
 *   kind are never confused. "Back" keeps watching (or keeps the current
 *   fighter, on a switch); "Hand back" returns the side to the AI.
 * - **Order**: the pilot's four moves (PP; greyed when it cannot use one),
 *   then every foe the move could go for, numbered on the field too and the
 *   one under the cursor highlighted there: strike it (in range), step
 *   toward it (out of range), or wait (boxed in). Or aim it: the dungeon's
 *   face-in-place control (hold Z, C or R, or the pad's Y, and press a
 *   direction; a tap turns to the next foe) turns the pilot, the field shows
 *   who that facing reaches, and "Use it facing ↗" gives that order. Wait,
 *   Switch fighter and Hand back are always there. Pointing at a move,
 *   focusing it or tapping it shows what it does (`appMovePreview`), in a
 *   card above the panel, so it never covers the targets a tap goes to next,
 *   nor the keys line. All but the moves is marked `data-move-preview-avoid`:
 *   where a phone held sideways has no room above it all, the title row or
 *   the edge of the top bar gives way, whichever loses less.
 *   A target row is never squeezed: the foes that do not fit scroll, with the
 *   game scrollbar beside them, and the target under the cursor is in view.
 *
 * In a sheet under a portrait phone's canvas (`sheet`) the three columns are
 * one that scrolls, with Wait, Switch fighter and Hand back at the foot, and
 * the move card is this panel's own, over the picture above the sheet: a
 * finger sees it once it taps a move, so a new turn opens on a clear arena.
 *
 * Every control is a lib button, so the cursor is the shared gold ring for
 * keyboard, pad and pointer alike; the line under the title names the
 * actual keys or pad buttons for the device in use, or what to tap.
 */
@Component({
    selector: 'app-colosseum-hop-panel',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, MovePreviewComponent, MovePreviewDirective, PmdDialogScrollDirective, PmdScrollShellComponent],
    host: { '[class.in-sheet]': 'sheet()' },
    template: `
        @if (store.hop(); as hop) {
            <section class="hop" data-testid="colosseum-hop" role="region" aria-labelledby="colosseum-hop-title" [attr.data-phase]="hop.phase">
                @if (hop.phase === 'pick') {
                    <div class="head">
                        <h2 id="colosseum-hop-title" class="title">
                            {{ hop.current ? t('story.colosseum.hop.switchTitle') : t('story.colosseum.hop.pickTitle') }}
                        </h2>
                        <span class="lede">{{ t('story.colosseum.hop.pickLede', { n: hop.turn }) }}</span>
                    </div>
                    <p class="keys" data-testid="colosseum-hop-keys">{{ keysLine() }}</p>
                    <div class="grid fighters">
                        @for (f of hop.fighters; track f.id; let i = $index) {
                            <button type="button"
                                #choice
                                libGameBtn variant="card"
                                class="fighter"
                                [class.current]="f.id === hop.current"
                                [attr.aria-current]="f.id === hop.current || null"
                                [attr.data-testid]="'colosseum-hop-fighter-' + i"
                                (focus)="previewPick(f.id)"
                                (mouseenter)="previewPick(f.id)"
                                (click)="pick(f.id)">
                                <span class="row"><span class="num">{{ f.n ?? i + 1 }}</span><span class="name">{{ f.label }}</span></span>
                                <span class="hpbar" aria-hidden="true"><span class="fill" [style.width.%]="share(f)"></span></span>
                                <span class="sub">{{ t('common_units.hp', { hp: f.hp, max: f.maxHp }) }}</span>
                            </button>
                        }
                    </div>
                    <div class="foot">
                        <button type="button" libGameBtn variant="secondary" data-testid="colosseum-hop-back" (click)="pick(null)">
                            {{ hop.current ? t('story.colosseum.hop.keep') : t('story.colosseum.hop.decline') }}
                        </button>
                        @if (hop.current) {
                            <button type="button" libGameBtn variant="secondary" data-testid="colosseum-hop-release" (click)="pick('release')">
                                {{ t('story.colosseum.hop.release') }}
                            </button>
                        }
                    </div>
                } @else {
                    <div class="head" data-move-preview-avoid>
                        <h2 id="colosseum-hop-title" class="title">{{ t('story.colosseum.hop.title', { name: hop.pilot.label }) }}</h2>
                        <span class="lede">{{ t('story.colosseum.hop.turn', { n: hop.turn, hp: hop.pilot.hp, max: hop.pilot.maxHp }) }}</span>
                    </div>
                    <p class="keys" data-move-preview-avoid data-testid="colosseum-hop-keys">{{ keysLine() }}</p>
                    <div class="order">
                        <div class="grid moves" data-move-list role="group" [attr.aria-label]="hop.pilot.label">
                            @for (m of hop.moves; track m.move; let i = $index) {
                                <button type="button"
                                    #choice
                                    libGameBtn variant="card"
                                    class="move"
                                    [attr.aria-pressed]="moveIndex() === i"
                                    [attr.aria-disabled]="!m.usable || null"
                                    [attr.data-testid]="'colosseum-hop-move-' + i"
                                    [appMovePreview]="m.move"
                                    [movePreviewUser]="hop.pilot"
                                    [movePreviewSides]="previewSides"
                                    (click)="pickMove(i)">
                                    <span class="name">{{ m.move }}</span>
                                    <span class="sub">{{ moveNote(m) }}</span>
                                </button>
                            }
                        </div>
                        <div class="targets" data-move-preview-avoid role="group" [attr.aria-label]="targetsLabel()">
                            @if (move(); as m) {
                                <span class="col-title" id="colosseum-hop-targets-title">{{ targetsLabel() }}</span>
                                @if (!m.usable) {
                                    <p class="lede">{{ t('story.colosseum.hop.noPp') }}</p>
                                } @else if (m.self) {
                                    <button type="button" #target libGameBtn variant="card" data-testid="colosseum-hop-use" (click)="order(null)">
                                        <span class="name">{{ t('story.colosseum.hop.useSelf', { move: m.move }) }}</span>
                                    </button>
                                } @else if (m.targets.length === 0) {
                                    <p class="lede">{{ t('story.colosseum.hop.noTargets') }}</p>
                                } @else {
                                    <!-- Every row is a stop of its own, so the bar is not one:
                                         the arrow walk goes from the last target to the aim. -->
                                    <app-pmd-scroll-shell fill [barStop]="false">
                                        <div #targetList class="target-list" appPmdDialogScroll aria-labelledby="colosseum-hop-targets-title">
                                            @for (tg of m.targets; track tg.id; let j = $index) {
                                                <button type="button"
                                                    #target
                                                    libGameBtn variant="card"
                                                    class="target"
                                                    [class.out]="tg.reach !== 'hit'"
                                                    [attr.data-testid]="'colosseum-hop-target-' + j"
                                                    (focus)="previewTarget(m, tg.id)"
                                                    (mouseenter)="previewTarget(m, tg.id)"
                                                    (click)="order(j)">
                                                    <span class="row">
                                                        <span class="num">{{ tg.n ?? j + 1 }}</span>
                                                        <span class="name">{{ tg.label }}</span>
                                                        <span class="sub reach">{{ reachLabel(tg.reach) }}</span>
                                                    </span>
                                                    <span class="hpbar foe" aria-hidden="true"><span class="fill" [style.width.%]="share(tg)"></span></span>
                                                </button>
                                            }
                                        </div>
                                    </app-pmd-scroll-shell>
                                }
                            } @else {
                                <p class="lede">{{ t('story.colosseum.hop.pickMove') }}</p>
                            }
                        </div>
                        <div class="aim" data-move-preview-avoid role="group" [attr.aria-label]="t('story.colosseum.hop.facing', { arrow: arrow(aim()) })">
                            <div class="turn">
                                <span class="col-title">{{ t('story.colosseum.hop.facing', { arrow: arrow(aim()) }) }}</span>
                                <button type="button" libGameBtn variant="secondary" data-testid="colosseum-hop-turn-left" [attr.aria-label]="t('story.colosseum.hop.turnLeft')" (click)="turn(-1)">⟲</button>
                                <span class="dir" data-testid="colosseum-hop-facing" aria-hidden="true">{{ arrow(aim()) }}</span>
                                <button type="button" libGameBtn variant="secondary" data-testid="colosseum-hop-turn-right" [attr.aria-label]="t('story.colosseum.hop.turnRight')" (click)="turn(1)">⟳</button>
                            </div>
                            @if (move(); as m) {
                                @if (m.usable && !m.self) {
                                    <button type="button" libGameBtn variant="card" data-testid="colosseum-hop-aim" (click)="orderAim()">
                                        <span class="name">{{ t('story.colosseum.hop.useAim', { move: m.move, arrow: arrow(aim()) }) }}</span>
                                        <span class="sub">{{ aimNote() }}</span>
                                    </button>
                                }
                            }
                        </div>
                    </div>
                    <div class="foot" data-move-preview-avoid>
                        <button type="button" libGameBtn variant="secondary" data-testid="colosseum-hop-wait" (click)="wait()">{{ t('story.colosseum.hop.wait') }}</button>
                        @if (hop.canSwitch) {
                            <button type="button" libGameBtn variant="secondary" data-testid="colosseum-hop-switch" (click)="switchFighter()">{{ t('story.colosseum.hop.switch') }}</button>
                        }
                        <button type="button" libGameBtn variant="secondary" data-testid="colosseum-hop-release" (click)="release()">{{ t('story.colosseum.hop.release') }}</button>
                    </div>
                }
            </section>
            @if (sheet()) {
                <div class="preview-room">
                    <app-move-preview />
                </div>
            }
        }
    `,
    styles: [
        `
            :host {
                display: flex;
                flex-direction: column;
                min-height: 0;
            }
            /* The head, its keys line and the choices down the left; the
               always-there actions (Wait, Switch, Hand back) top right, so
               the panel is one row shorter and the pit keeps that room.
               In the DOM they come last: Tab and the arrow walk reach the
               choices first. */
            .hop {
                flex: 1 1 auto;
                min-height: 0;
                display: grid;
                grid-template-columns: minmax(0, 1fr) auto;
                grid-template-rows: auto auto minmax(0, 1fr);
                grid-template-areas:
                    'head foot'
                    'keys keys'
                    'body body';
                column-gap: 18px;
                row-gap: 8px;
                font-size: max(var(--ui-text-floor, 0px), calc(12px * var(--ui-font-scale, 1)));
                line-height: 1.2;
            }
            .title {
                margin: 0;
                font-weight: normal;
                font-size: calc(14px * var(--ui-font-scale, 1));
                line-height: 1;
                color: var(--pmd-gold);
            }
            /* The heading and its lede wrap under each other when the panel
               is narrow (a phone) rather than cutting the lede to an
               ellipsis: it is a sentence the player needs (owner 2026-11-06). */
            .head {
                grid-area: head;
                align-self: center;
                display: flex;
                flex-wrap: wrap;
                align-items: baseline;
                gap: 4px 18px;
                min-width: 0;
            }
            .lede,
            .keys {
                margin: 0;
            }
            .hop .lib-game-btn[data-variant='card'] {
                padding: calc(var(--lib-game-ring-clearance) + 4px) 12px;
                gap: 6px;
                min-width: 0;
                text-align: left;
            }
            .hop .lib-game-btn[data-variant='secondary'] {
                line-height: 1.15;
                padding: var(--lib-game-ring-clearance) 12px;
            }
            .keys {
                grid-area: keys;
                color: var(--pmd-info, #9fd3ff);
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
            }
            .grid {
                display: grid;
                gap: 8px;
            }
            .fighters {
                grid-area: body;
                min-height: 0;
                grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
                align-content: start;
                overflow-y: auto;
                padding: 2px;
            }
            .fighter.current .name {
                color: var(--pmd-gold);
            }
            .order {
                grid-area: body;
                display: grid;
                grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr) minmax(0, 0.8fr);
                gap: 16px;
                min-height: 0;
            }
            .moves {
                grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
                align-content: start;
                min-height: 0;
                overflow-y: auto;
                padding: 2px;
            }
            .targets,
            .aim {
                display: flex;
                flex-direction: column;
                gap: 6px;
                min-height: 0;
                min-width: 0;
            }
            .col-title {
                color: #c9d4e8;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
            }
            /* Of the column, only the list gives way when it is short: the
               title and each row keep their full height and the list
               scrolls. Shrunk rows ran their borders through the names. */
            .targets .col-title,
            .target {
                flex: none;
            }
            .target-list {
                display: flex;
                flex-direction: column;
                gap: 6px;
                overflow-y: auto;
                padding: 2px;
            }
            .row {
                display: flex;
                align-items: baseline;
                gap: 8px;
                min-width: 0;
                white-space: nowrap;
            }
            .num {
                flex: none;
                min-width: 1.4em;
                text-align: center;
                color: #10141f;
                background: #f4f4f4;
                border-radius: 3px;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.2;
            }
            .name {
                font-size: max(var(--ui-text-floor, 0px), calc(12px * var(--ui-font-scale, 1)));
                line-height: 1.3;
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
                min-width: 0;
            }
            .sub {
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.3;
                color: #c9d4e8;
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
                min-width: 0;
            }
            .reach {
                margin-left: auto;
            }
            .target.out .name {
                color: #d8d8d8;
            }
            .hpbar {
                display: block;
                height: 6px;
                background: #222;
                border: 1px solid #000;
            }
            .hpbar .fill {
                display: block;
                height: 100%;
                background: var(--pmd-ok, #6fd08c);
            }
            .hpbar.foe .fill {
                background: #ff8a7e;
            }
            .turn {
                display: flex;
                align-items: center;
                gap: 10px;
            }
            .dir {
                min-width: 1.5em;
                text-align: center;
                font-size: calc(16px * var(--ui-font-scale, 1));
                line-height: 1;
                color: var(--pmd-gold);
            }
            .foot {
                grid-area: foot;
                align-self: start;
                display: flex;
                gap: 12px;
                justify-content: flex-end;
            }
            /* Under a portrait phone's canvas: one column, the choices scroll
               and the always-there actions stay at the foot. */
            :host(.in-sheet) .hop {
                grid-template-columns: minmax(0, 1fr);
                grid-template-rows: auto auto minmax(0, 1fr) auto;
                grid-template-areas:
                    'head'
                    'keys'
                    'body'
                    'foot';
            }
            :host(.in-sheet) .keys {
                white-space: normal;
            }
            :host(.in-sheet) .foot {
                flex-wrap: wrap;
                gap: 8px;
            }
            :host(.in-sheet) .foot .lib-game-btn {
                flex: 1 1 auto;
            }
            :host(.in-sheet) .order {
                display: flex;
                flex-direction: column;
                gap: 12px;
                overflow-y: auto;
                overscroll-behavior: contain;
            }
            /* The column scrolls, so nothing in it does. */
            :host(.in-sheet) .order > *,
            :host(.in-sheet) .target-list {
                flex: none;
                min-height: auto;
                overflow: visible;
            }
            /* The picture and the deck's row over the top bar: the box the move
               card is held to, so it never covers a target, nor Pause, the Kit
               and the Log. */
            .preview-room {
                position: fixed;
                top: 0;
                right: 0;
                left: 0;
                height: var(--colosseum-bar-top);
                pointer-events: none;
            }
            .preview-room app-move-preview {
                width: min(440px, 100%);
            }
        `,
    ],
})
export class ColosseumHopPanelComponent {
    /** Drawn in a sheet under a portrait phone's canvas (`colosseum-sheet.scss`), not in design space. */
    readonly sheet = input(false);

    protected readonly store = inject(ColosseumHudStore);
    private readonly trans = inject(TranslationService);
    private readonly device = inject(InputDeviceService);
    private readonly dialogs = inject(DialogService);
    private readonly bindings = inject(InputBindingsService);
    private readonly preview = inject(MovePreviewController);
    protected readonly t = colosseumT(this.trans);

    protected readonly moveIndex = signal<number | null>(null);
    /** The move preview stands over the arena, clear of the targets column. */
    protected readonly previewSides: readonly MovePreviewSide[] = ['above', 'left', 'right', 'below'];
    /** Where the order aims: the pilot's facing, turned with the face-in-place control. */
    protected readonly aim = signal<Direction8>('down');
    private readonly choices = viewChildren<ElementRef<HTMLElement>>('choice');
    private readonly targets = viewChildren<ElementRef<HTMLElement>>('target');
    private readonly targetList = viewChild<ElementRef<HTMLElement>>('targetList');
    /** Bumped when a move is picked, so focus moves on to its first target. */
    private readonly focusTargets = signal(0);
    /** The face-in-place control is held (a key or the pad's Y), and the arrows held with it. */
    private faceHeld = false;
    private readonly heldArrows = new Set<string>();
    private cycle = 0;

    protected readonly move = computed(() => {
        const hop = this.store.hop();
        const i = this.moveIndex();
        return hop?.phase === 'order' && i !== null ? (hop.moves[i] ?? null) : null;
    });

    protected readonly targetsLabel = computed(() => {
        const m = this.move();
        return m ? this.t('story.colosseum.hop.targets', { move: m.move }) : '';
    });

    /** Who the move reaches facing the aim, for the button's note and the field. */
    protected readonly aimHits = computed(() => {
        const i = this.moveIndex();
        const m = this.move();
        if (i === null || !m || m.self || !m.usable) return [] as readonly string[];
        return this.store.act()?.hopAimHits(i, this.aim()) ?? [];
    });

    protected readonly aimNote = computed(() => {
        const hits = this.aimHits();
        return hits.length === 0 ? this.t('story.colosseum.hop.aimNone') : this.t('story.colosseum.hop.aimHits', { n: hits.length });
    });

    /** The keys line, for the device in use: the real keys, the real pad buttons, or what to tap. */
    protected readonly keysLine = computed(() => {
        const hop = this.store.hop();
        const pick = hop?.phase === 'pick';
        const device = this.device.device();
        const t = (key: string, params?: object) => this.t(key, params as Record<string, string | number>);
        if (device === 'touch') return this.t(pick ? 'story.colosseum.hop.tapPick' : 'story.colosseum.hop.tapOrder');
        const pad = device === 'gamepad';
        // Named as the pad in hand prints them (a DualSense's "Cross button").
        const family = pad ? this.device.padFamily() : 'xbox';
        const control = pad
            ? padButtonName(this.bindings.buttonsFor(INPUT_ACTIONS.COLOSSEUM_CONTROL)[0] ?? LibGamepadButton.RB, t, family)
            : keyName(this.bindings.keysFor(INPUT_ACTIONS.COLOSSEUM_CONTROL)[0] ?? 'h', t);
        // Keys and buttons are named by the controls dialog's own helpers, so
        // the prompt reads exactly as Settings > Controls does, in every language.
        const names = pad
            ? {
                  move: this.t('story.colosseum.hop.dpad'),
                  confirm: padButtonName(LibGamepadButton.A, t, family),
                  back: padButtonName(LibGamepadButton.B, t, family),
                  face: padButtonName(FACE_IN_PLACE_BUTTON, t, family),
                  control,
              }
            : {
                  move: this.t('story.colosseum.hop.arrows'),
                  confirm: keyName('enter', t),
                  back: keyName('escape', t),
                  face: FACE_IN_PLACE_KEYS[0],
                  control,
              };
        return this.t(pick ? 'story.colosseum.hop.keysPick' : 'story.colosseum.hop.keys', names);
    });

    constructor() {
        // A new prompt: forget the last move, face where the pilot faces,
        // and put the cursor on the first choice (the first fighter, or the
        // first usable move).
        let lastKey = '';
        effect(() => {
            const hop = this.store.hop();
            const key = hop ? `${hop.phase}:${hop.turn}:${hop.phase === 'order' ? hop.pilot.id : ''}` : '';
            if (key === lastKey) return;
            lastKey = key;
            untracked(() => {
                this.faceHeld = false;
                this.heldArrows.clear();
                this.cycle = 0;
                if (hop?.phase === 'order') {
                    this.aim.set(hop.facing);
                    const first = hop.moves.findIndex(m => m.usable && (m.self || m.targets.length > 0));
                    this.moveIndex.set(first >= 0 ? first : null);
                    const m = first >= 0 ? hop.moves[first]! : null;
                    if (m) this.previewTarget(m, m.targets[0]?.id ?? null);
                } else {
                    this.moveIndex.set(null);
                    if (hop?.phase === 'pick') this.previewPick(hop.current ?? hop.fighters[0]?.id ?? null);
                }
            });
        });
        takeWhenNoDialog(
            () => {
                const hop = this.store.hop();
                if (!hop) return null;
                return this.choices().length > 0 ? [hop.phase, hop.turn, hop.phase === 'order' ? hop.pilot.id : ''] : undefined;
            },
            () => {
                const hop = this.store.hop();
                if (!hop) return;
                const i = hop.phase === 'order' ? (this.moveIndex() ?? 0) : Math.max(0, hop.fighters.findIndex(f => f.id === hop.current));
                this.choices()[i]?.nativeElement.focus({ preventScroll: true });
                // The sheet's card lies over the picture, so it waits for a finger
                // to ask: this focus is the panel's own, not the player's.
                if (this.sheet() && this.device.device() === 'touch') this.preview.dismiss();
            },
        );
        let lastFocusTargets = 0;
        afterRenderEffect(() => {
            const bump = this.focusTargets();
            const first = this.targets()[0];
            if (bump === lastFocusTargets || !first) return;
            lastFocusTargets = bump;
            // The sheet scrolls in its own box, so bringing the row into view moves nothing else.
            first.nativeElement.focus({ preventScroll: !this.sheet() });
            // The rows outlive a change of move, so the list may still be
            // scrolled down. Only the list moves, never the overlay round it.
            const list = this.targetList()?.nativeElement;
            if (list) list.scrollTop = 0;
        });
        // Window capture: held with the face control, the arrows must turn the
        // pilot before the overlay's arrow walk (`DialogService`, on the
        // document's capture phase) moves the cursor.
        const win = inject(DOCUMENT).defaultView;
        const down = (e: KeyboardEvent) => this.onKeydown(e);
        const up = (e: KeyboardEvent) => this.onKeyup(e);
        win?.addEventListener('keydown', down, true);
        win?.addEventListener('keyup', up, true);
        inject(DestroyRef).onDestroy(() => {
            win?.removeEventListener('keydown', down, true);
            win?.removeEventListener('keyup', up, true);
        });
        // The pad's face-in-place button (the dungeon's Y): held, the d-pad
        // turns the pilot instead of moving the cursor; a tap faces the next foe.
        const isDialogs = dialogPresses();
        inject(LibGamepadService)
            .buttonEvents()
            .pipe(takeUntilDestroyed(inject(DestroyRef)))
            .subscribe(event => {
                const taken = isDialogs(event);
                if (event.button !== FACE_IN_PLACE_BUTTON || this.store.hop()?.phase !== 'order') return;
                if (event.type === 'up') this.faceUp();
                else if (!taken) this.faceDown();
            });
    }

    protected arrow(dir: Direction8): string {
        return ARROW[dir];
    }

    protected share(f: HopFighterView): number {
        return f.maxHp > 0 ? Math.max(0, Math.min(100, (f.hp / f.maxHp) * 100)) : 0;
    }

    protected reachLabel(reach: HopTargetView['reach']): string {
        return this.t(`story.colosseum.hop.reach.${reach}`);
    }

    protected moveNote(m: HopMoveView): string {
        if (!m.usable) return this.t('story.colosseum.hop.noPp');
        const pp = m.pp !== undefined ? this.t('story.colosseum.hop.pp', { pct: Math.round(m.pp * 100) }) : '';
        const reach = m.self
            ? this.t('story.colosseum.hop.selfMove')
            : this.t(`story.colosseum.hop.reachShort.${m.targets[0]?.reach ?? 'blocked'}`);
        return [pp, reach].filter(Boolean).join(' · ');
    }

    protected previewPick(id: string | null): void {
        const hop = this.store.hop();
        if (hop?.phase !== 'pick') return;
        this.store.act()?.hopPreview(
            hop.fighters.map((f, i) => ({ id: f.id, kind: 'pick' as const, n: f.n ?? i + 1 })),
            id,
            null,
        );
    }

    protected previewTarget(m: HopMoveView, id: string | null): void {
        this.store.act()?.hopPreview(
            m.targets.map((tg: HopTargetView, i) => ({ id: tg.id, kind: tg.reach, n: tg.n ?? i + 1 })),
            id,
            null,
        );
    }

    /** The field shows who the aim reaches, and the facing tile. */
    private previewAim(): void {
        const hits = new Set(this.aimHits());
        const m = this.move();
        const marks = (m?.targets ?? [])
            .map((tg, i) => ({ id: tg.id, kind: hits.has(tg.id) ? ('hit' as const) : ('blocked' as const), n: tg.n ?? i + 1 }))
            .filter(mark => mark.kind === 'hit');
        this.store.act()?.hopPreview(marks, null, this.aim());
    }

    protected pickMove(i: number): void {
        const hop = this.store.hop();
        if (hop?.phase !== 'order') return;
        const m = hop.moves[i];
        if (!m?.usable) return;
        this.moveIndex.set(i);
        this.previewTarget(m, m.targets[0]?.id ?? null);
        this.focusTargets.update(n => n + 1);
    }

    /** Turn the aim one step (the pointer's and the finger's way to face). */
    protected turn(step: 1 | -1): void {
        const i = DIR_ORDER.indexOf(this.aim());
        this.aim.set(DIR_ORDER[(i + step + 8) % 8]!);
        this.previewAim();
    }

    protected pick(choice: string | 'release' | null): void {
        this.store.act()?.hopPick(choice);
    }

    protected order(target: number | null): void {
        const i = this.moveIndex();
        if (i === null) return;
        this.store.act()?.hopOrder({ move: i, target });
    }

    protected orderAim(): void {
        const i = this.moveIndex();
        if (i === null) return;
        this.store.act()?.hopOrder({ move: i, aim: this.aim() });
    }

    protected wait(): void {
        this.store.act()?.hopOrder('wait');
    }

    protected switchFighter(): void {
        this.store.act()?.hopOrder('switch');
    }

    protected release(): void {
        this.store.act()?.hopOrder('release');
    }

    // ─── Face in place (the dungeon's control) ────────────────────────────

    private faceDown(): void {
        if (this.faceHeld) return;
        this.faceHeld = true;
        this.heldArrows.clear();
        // A tap faces the next foe, nearest first (the dungeon's snap).
        const foes = this.move()?.targets ?? [];
        const hop = this.store.hop();
        if (foes.length > 0 && hop?.phase === 'order') {
            const tg = foes[this.cycle % foes.length]!;
            this.cycle++;
            this.aim.set(tg.face);
        }
        this.previewAim();
    }

    private faceUp(): void {
        this.faceHeld = false;
        this.heldArrows.clear();
    }


    private onKeydown(event: KeyboardEvent): void {
        if (this.store.hop()?.phase !== 'order' || this.dialogs.hasOpenDialogs() || event.ctrlKey || event.metaKey || event.altKey) return;
        if (FACE_KEYS.has(event.key.toLowerCase())) {
            event.preventDefault();
            if (!event.repeat) this.faceDown();
            return;
        }
        if (this.faceHeld && ARROW_KEYS.has(event.key)) {
            // Held with the face control, the arrows turn the pilot, not the cursor.
            event.preventDefault();
            event.stopImmediatePropagation();
            this.heldArrows.add(event.key);
            const dir = facingOf(this.heldArrows);
            if (dir) {
                this.aim.set(dir);
                this.previewAim();
            }
        }
    }

    private onKeyup(event: KeyboardEvent): void {
        if (FACE_KEYS.has(event.key.toLowerCase())) this.faceUp();
        else if (ARROW_KEYS.has(event.key)) this.heldArrows.delete(event.key);
    }
}
