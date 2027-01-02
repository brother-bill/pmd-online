import { ChangeDetectionStrategy, Component, computed, effect, inject, input, linkedSignal, signal, untracked } from '@angular/core';
import { DungeonActionService } from '../../services/dungeon-action.service';
import { injectText } from '../../../../core/services/i18n/inject-text';
import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import { bufferedActionLabel } from '../../lib/turn-system/buffered-action';
import { translateLine } from '../../../../shared/lib/log-line/log-line';
import { LibGameButtonDirective, LibToolTipDirective } from '@singularity/ngx-ui';
import type { EntityAction } from '../../lib/turn-system/entity-types';
import { HudIconComponent, type HudIconName } from '../../../../shared/components/hud-icon/hud-icon.component';
import { ItemIconComponent } from '../../../../shared/components/item-icon/item-icon.component';
import { TypeIconComponent } from '../../../../shared/components/type-icon/type-icon.component';
import { hasItemIcon } from '../../../../shared/lib/items/item-icon';
import { userMoveDetails, type MoveUser } from '../../../../shared/lib/pokemon-data';
import { DungeonTurnStore } from '../../lib/turn-system/dungeon-turn.store';
import { liveMoveUser } from '../../lib/turn-system/strike-inputs';

/** The one picture in the waiting ring. */
export type BufferedActionPicture =
    | { readonly kind: 'move'; readonly type: string }
    | { readonly kind: 'item'; readonly itemId: string }
    | { readonly kind: 'glyph'; readonly name: HudIconName };

/**
 * What the ring is drawn around: a move's type, as on its card (a move has no
 * picture of its own), an item's own picture, or a glyph for the rest. `user`
 * is whose turn it waits for: its forme, and the floor, can change the move's type.
 */
export function bufferedActionPicture(action: EntityAction, user?: MoveUser): BufferedActionPicture {
    if (action.type === 'attack') {
        return action.moveName
            ? { kind: 'move', type: userMoveDetails(action.moveName, user).type }
            : { kind: 'glyph', name: 'combat' };
    }
    if (action.type === 'fish') return { kind: 'glyph', name: 'fish' };
    if (action.itemKey) {
        return hasItemIcon(action.itemKey) ? { kind: 'item', itemId: action.itemKey } : { kind: 'glyph', name: 'bag' };
    }
    return { kind: 'glyph', name: 'menu' };
}

/**
 * The buffered action, on screen (owner, 2026-10-06: "it would be nice to
 * know when you're buffering something and if we can cancel out of it").
 *
 * A menu pick made while no prompt is open waits for the next one
 * (`DungeonActionService.buffered`). Until this existed the player had no way
 * to see that — a queued move looked exactly like a game that had stopped
 * listening. This says what is queued and that it runs when the turn opens.
 *
 * Two forms, and the party panel's own width (`@container dhud-side`) picks
 * the one that shows, so there is never both or neither:
 *  - `chip`, in the panel beside the turn clock: the words, where the title
 *    has room for a line of a few words;
 *  - `ring`, one icon-sized button beside the panel, under its fold tab
 *    (owner 2026-12-29: folded, the words broke to a few letters a line):
 *    a waiting ring round the move's or the item's icon, and no text. The
 *    sentence is its name and its tooltip. It is out of the panel's flow, so
 *    it moves nothing when it comes.
 *
 * Cancelling is one input on every device: either form is a button (a
 * tap, a click, Enter on it), and Esc / pad B with the ground menu closed
 * cancel it too (`DungeonGroundMenuComponent`, which owns those bindings).
 * Since 2026-12-06 any other input cancels it as well, a walk key or the
 * Wait chord included (`BufferedActionCancel`). A cancel spends nothing,
 * and the combat log says it ("… was canceled."). It races the prompt
 * safely: whichever reaches the slot first wins (see the service), so the
 * action either runs or is canceled, never both.
 *
 * Screen readers hear it through a polite live region that is always in the
 * DOM (a region inserted with its text is not announced): "queued" when a
 * pick parks, "cancelled" when the player takes it back, and nothing when it
 * simply runs — the move itself is the news then. The `ring` has the region,
 * whichever form shows: the overlay mounts one, and it never moves.
 */
@Component({
    imports: [LibGameButtonDirective, LibToolTipDirective, HudIconComponent, ItemIconComponent, TypeIconComponent],
    selector: 'app-buffered-action',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { '[class.ring-form]': "form() === 'ring'" },
    template: `
        @if (form() === 'ring') {
        @if (label(); as action) {
        <button
            type="button"
            libGameBtn variant="secondary" class="pmd-hud-btn buffer-ring"
            [attr.aria-label]="t('dungeon.hud.buffer.aria', { action })"
            [libTooltip]="t('dungeon.hud.buffer.aria', { action })" libTooltipPosition="right" libTooltipPassEscape
            (mousedown)="$event.preventDefault()"
            (click)="cancel()">
            <svg class="ring" viewBox="0 0 32 32" focusable="false" aria-hidden="true">
                <circle cx="16" cy="16" r="14.5" pathLength="20" />
            </svg>
            @if (picture(); as drawn) { @switch (drawn.kind) { @case ('move') {
            <app-type-icon class="picture" [type]="drawn.type" />
            } @case ('item') {
            <app-item-icon class="picture" aria-hidden="true" [itemId]="drawn.itemId" (failed)="noPicture()" />
            } @default {
            <app-hud-icon class="picture" [name]="drawn.name" />
            } } }
        </button>
        }
        <div class="sr-only" role="status" aria-live="polite">{{ said() }}</div>
        } @else if (label(); as action) {
        <button
            type="button"
            libGameBtn variant="secondary" class="buffer-chip"
            [attr.aria-label]="t('dungeon.hud.buffer.aria', { action })"
            (click)="cancel()">
            <span class="buffer-title">{{ t('dungeon.hud.buffer.title', { action }) }}</span>
            <span class="buffer-hint">{{ t('dungeon.hud.buffer.when') }}</span>
            <span class="buffer-hint">{{ cancelHint() }}</span>
        </button>
        }
    `,
    styles: [
        `
            @use './dungeon-hud-chrome' as chrome;

            :host {
                display: block;
                pointer-events: none;
            }

            /* A panel of the dungeon HUD's family (#3114), its frame dashed
               and gold: a queued move is a promise, not a fact yet. The
               button paints the panel itself, so it is never a white wash
               over the floor. The rail is pointer-events: none so it never
               eats a click meant for the world; the chip re-enables them
               for itself. Gold on the panel over a white floor is 9.8:1,
               the hint's white 13.9:1 (ui-colours.config.spec.ts). */
            .buffer-chip {
                @include chrome.panel-frame;
                border-style: dashed;
                border-color: var(--pmd-gold-bright);
                pointer-events: auto;
                display: flex;
                flex-direction: column;
                align-items: stretch;
                gap: 2px;
                width: 100%;
                min-height: 24px;
                padding: 4px 8px;
                text-align: left;
                cursor: pointer;
                /* Explicit, never normal: the names in the title come from
                   the registries and the hint carries a middle dot, both of
                   which can fall back to a taller face. */
                line-height: 1.3;
            }

            .buffer-title {
                color: var(--pmd-gold-bright);
                font-size: calc(11px * var(--ui-font-scale, 1));
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
            }

            .buffer-hint {
                color: var(--dhud-text);
                font-size: calc(9px * var(--ui-font-scale, 1));
            }

            /* As wide as the level-up panel leaves beside the party panel
               (--dhud-side-edge). Square, with the fold tab's own fill. */
            .buffer-ring {
                @include chrome.panel-frame;
                --buffer-ring-size: max(36px, var(--ui-target-min, 24px));
                --lib-game-btn-bg: linear-gradient(175deg, var(--dhud-panel-top) 0%, var(--dhud-panel-bg) 70%);
                position: relative;
                pointer-events: auto;
                display: grid;
                place-items: center;
                width: var(--buffer-ring-size);
                min-width: 0;
                height: var(--buffer-ring-size);
                min-height: 0;
                padding: 0;
                border-radius: 10px;
                color: var(--pmd-gold-bright);
                cursor: pointer;
            }

            /* A finger's target, in real px at every HUD size */
            @media (pointer: coarse) {
                .buffer-ring {
                    --buffer-ring-size: max(36px, calc(44 * var(--ui-real-px, 1px)));
                }
            }

            /* After both forms' own display. The panel is too narrow for the title on one line: the ring
               instead of the chip. Ems of the title's own size (the
               container's font, dungeon-hud-overlay's .side-body), so text
               size and language are in it. A computer's open panel is 10.4em
               wide; a phone's, open, 7.2em at most; any folded one, 2.6em. */
            @container dhud-side (max-width: 9.5em) {
                .buffer-chip {
                    display: none;
                }
            }

            @container dhud-side (min-width: 9.501em) {
                .buffer-ring {
                    display: none;
                }
            }

            /* The player hid the party panel: the chip is out of sight with
               it, so the ring shows, whatever the panel's width. */
            :host-context(.side-wrap.unseen) .buffer-ring {
                display: inline-flex;
            }

            /* The chip's dashed gold, going round. Standing still it is the
               same ring, so nothing but the movement is lost. */
            .ring {
                position: absolute;
                inset: 6%;
                width: 88%;
                height: 88%;
                fill: none;
                stroke: var(--pmd-gold-bright);
                stroke-width: 2.5;
                stroke-dasharray: 1.25 0.75;
                animation: buffer-ring-turn 5s linear infinite;
            }

            .picture {
                --picture-size: calc(var(--buffer-ring-size) * 0.55);
                --type-icon-size: var(--picture-size);
                --type-icon-pixel-size: var(--picture-size);
                --hud-icon-size: var(--picture-size);
                width: var(--picture-size);
                height: var(--picture-size);
            }

            @keyframes buffer-ring-turn {
                to {
                    transform: rotate(360deg);
                }
            }

            @media (prefers-reduced-motion: reduce) {
                :host-context(:root:not([data-pmd-motion='full'])) .ring {
                    animation: none;
                }
            }

            :host-context(:root[data-pmd-motion='reduced']) .ring {
                animation: none;
            }
        `,
    ],
})
export class BufferedActionIndicatorComponent {
    protected readonly t = injectText();
    private readonly actions = inject(DungeonActionService);
    private readonly inputDevice = inject(InputDeviceService);
    private readonly store = inject(DungeonTurnStore);

    /** `chip`: the words, in the panel. `ring`: the button beside it, and the live region. */
    readonly form = input<'chip' | 'ring'>('chip');

    /** What the live region says now. */
    protected readonly said = signal('');

    /** The buffered action's name in the active language, or null. */
    protected readonly label = computed(() => {
        const action = this.actions.buffered();
        return action ? this.line(action) : null;
    });

    /** What the buffered action is drawn as: the same object until that changes, however often the leader does. */
    private readonly drawnAs = computed(
        () => {
            const action = this.actions.buffered();
            return action ? bufferedActionPicture(action, liveMoveUser(this.store.playerEntity(), this.store.strikeFloor())) : null;
        },
        { equal: (a, b) => JSON.stringify(a) === JSON.stringify(b) },
    );

    /** The ring's picture; a glyph once an item's own fails to load. */
    protected readonly picture = linkedSignal(() => this.drawnAs());

    protected noPicture(): void {
        this.picture.set({ kind: 'glyph', name: 'bag' });
    }

    constructor() {
        // A cancel from before this chip was drawn has been said already.
        let heardCancel = untracked(() => this.actions.cancelled())?.seq ?? 0;
        effect(() => {
            const buffered = this.actions.buffered();
            const cancelled = this.actions.cancelled();
            if (cancelled && cancelled.seq !== heardCancel) {
                heardCancel = cancelled.seq;
                this.said.set(this.t('dungeon.hud.buffer.announce-cancelled', { action: this.line(cancelled.action) }));
                return;
            }
            this.said.set(buffered ? this.t('dungeon.hud.buffer.announce-queued', { action: this.line(buffered) }) : '');
        });
    }

    /** Read at render (a method) so the device switch and a language switch both re-read it. */
    protected cancelHint(): string {
        return this.inputDevice.choose(
            this.t('dungeon.hud.buffer.cancel-hint.keyboard'),
            this.t('dungeon.hud.buffer.cancel-hint.gamepad'),
            this.t('dungeon.hud.buffer.cancel-hint.touch'),
        );
    }

    protected cancel(): void {
        this.actions.cancelBuffered();
    }

    private line(action: Parameters<typeof bufferedActionLabel>[0]): string {
        return translateLine(bufferedActionLabel(action), (key, params) => this.t(key, params));
    }
}
