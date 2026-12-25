import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    ElementRef,
    afterRenderEffect,
    computed,
    effect,
    inject,
    input,
    output,
    signal,
    untracked,
    viewChildren,
} from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { UiSfxService } from '../../../../core/services/ui-sfx/ui-sfx.service';
import { UI_SFX_VOLUME } from '../../../../shared/config/ui-sfx.config';
import { canMoveSlot, chainBlockAt, moveSlot } from '../../lib/progression';
import type { MoveStep } from '../../lib/progression';

/** One move as the reorder list draws it. */
export interface MoveReorderRow {
    /** The move's name: also the row's identity, since a moveset never repeats one. */
    readonly name: string;
    /** The right-hand column, PP as the page around it shows it ("20/25"). */
    readonly fact?: string;
    /** The chain bracket glyph for this slot ('┌', '├', '└', or none). */
    readonly glyph?: string;
}

/** A step the player asked for: the host applies it to the real moveset. */
export interface MoveReorderStep {
    readonly index: number;
    readonly step: MoveStep;
}

/**
 * The Reorder page of a moves menu (owner, 2026-12-04): the player's ask was
 * to bring two moves next to each other so they can be linked, since a link
 * only ever joins neighbors. No drag and drop, by the owner's design: every
 * row carries an up and a down arrow, and the keyboard and the pad move the
 * row the cursor is on.
 *
 * ## The model: pick a move up, move it, put it down
 *
 * - Up / Down (arrow keys, the d-pad) walk the cursor over the moves.
 * - Enter / Space / A on the cursor's row PICK IT UP (the row reads
 *   "Moving", pressed); Up / Down then move that move, and the cursor goes
 *   with it. Enter / Space / A again puts it down.
 * - Escape / Backspace / B leave reorder mode (`done`), whatever is held: a
 *   move is already where it was moved to, so there is nothing to commit.
 * - Mouse and touch never need the cursor: each row's ▲ / ▼ moves that row
 *   at once. They are pointer controls (out of the Tab order, since the
 *   keyboard has the model above), at least 24 CSS px square (SC 2.5.8),
 *   and greyed with the real `disabled` at the end of the list.
 *
 * The row itself is a `libGameBtn`, so Enter and Space reach it as the
 * browser's own click (never prevented), the cursor is DOM focus, and the
 * focus ring and the pressed look are ngx-ui's.
 *
 * ## Links
 *
 * The step is `moveSlot`'s, the same pure function the host applies: a
 * linked chain moves as ONE block, and a move stepping past a chain jumps
 * the whole of it, so no reorder ever breaks a link the player paid for. A
 * step that cannot happen (the end of the list) sounds a cancel and says so.
 * This component never touches the moveset: it emits `moved` and the host
 * changes the real one (the engine in a dungeon, the save at the team
 * desk), and the new rows come back in through `rows`.
 *
 * ## Screen readers
 *
 * Each step is announced in a polite live region ("Moved Tackle to slot 2",
 * or the whole chain's slots), and so are picking up and putting down.
 *
 * ## Where it is mounted, and who owns the pad
 *
 * The dungeon ground menu draws it on its own panel over the canvas, and
 * forwards its pad to `press` / `confirm` / `leave` itself. In a CDK dialog
 * (the team desk) `claimPad` takes the pad through `DialogService.claimInput`
 * instead: B leaves reorder mode rather than closing the dialog, A clicks
 * the focused row, and the d-pad arrives as the arrow keys
 * (`data-pmd-arrow-owner`).
 */
@Component({
    selector: 'app-move-reorder-list',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective],
    host: {
        class: 'move-reorder',
        '[attr.data-pmd-arrow-owner]': '""',
        '(keydown)': 'onKeydown($event)',
    },
    template: `
        <ul class="reorder-list" role="list" [attr.aria-label]="label() || null">
            @for (row of rows(); track row.name; let i = $index) {
            @let holding = held() && i === cursor();
            <li class="reorder-row" [class.held]="holding">
                <button
                    #pickButton
                    type="button"
                    libGameBtn
                    variant="ghost"
                    class="reorder-pick"
                    [attr.aria-pressed]="holding"
                    [attr.tabindex]="i === cursor() ? 0 : -1"
                    [attr.aria-label]="rowLabel(row, i)"
                    (focus)="cursor.set(i)"
                    (click)="pick(i)">
                    <span class="link-mark" aria-hidden="true">{{ row.glyph ?? '' }}</span>
                    <span class="move-name">{{ row.name }}</span>
                    @if (holding) {
                    <span class="move-fact moving">{{ t('story.moves.reorder.moving') }}</span>
                    } @else if (row.fact) {
                    <span class="move-fact">{{ row.fact }}</span>
                    }
                </button>
                <button
                    type="button"
                    libGameBtn
                    variant="secondary"
                    class="reorder-arrow"
                    tabindex="-1"
                    [disabled]="!canStep(i, -1)"
                    [attr.aria-label]="t('story.moves.reorder.up', { move: row.name })"
                    (click)="stepRow(i, -1)">
                    <span aria-hidden="true">▲</span>
                </button>
                <button
                    type="button"
                    libGameBtn
                    variant="secondary"
                    class="reorder-arrow"
                    tabindex="-1"
                    [disabled]="!canStep(i, 1)"
                    [attr.aria-label]="t('story.moves.reorder.down', { move: row.name })"
                    (click)="stepRow(i, 1)">
                    <span aria-hidden="true">▼</span>
                </button>
            </li>
            }
        </ul>
        <span class="sr-only" aria-live="polite">{{ announcement() }}</span>
    `,
    styles: [
        `
            /* The two lengths a host may set: the arrows' floor (24 CSS px,
               SC 2.5.8, restated by a design-space host over its scale) and
               the font size, which design space multiplies itself. */
            :host {
                display: block;
                --move-reorder-target: 24px;
                font-size: var(--move-reorder-font-size, inherit);
                line-height: 1.2;
            }

            .reorder-list {
                list-style: none;
                margin: 0;
                padding: 0;
            }

            .reorder-row {
                display: flex;
                align-items: center;
                gap: 0.25em;
            }

            .reorder-pick {
                flex: 1 1 auto;
                min-width: 0;
                min-height: var(--move-reorder-target);
                display: flex;
                /* A narrow host lets the PP go under a name that needs the
                   line (the dungeon menu's sheet at a large text size). */
                flex-wrap: var(--move-reorder-wrap, nowrap);
                align-items: center;
                gap: 0.25em;
                text-align: start;
            }

            .move-name,
            .move-fact {
                line-height: var(--move-reorder-line-height, inherit);
            }

            .move-name {
                flex: 1 1 auto;
                min-width: 0;
                /* What the bracket leaves, so the two share a line. */
                max-width: calc(100% - 1.25em);
                overflow-wrap: break-word;
                /* One line, or two where a narrow host asks (the dungeon
                   menu's sheet at a large text size). */
                white-space: var(--move-reorder-name-wrap, nowrap);
                overflow: hidden;
                text-overflow: ellipsis;
            }

            .move-fact {
                flex: none;
                margin-inline-start: auto;
                opacity: 0.8;
            }

            /* The held row says "Moving" in words, and in gold as the second
               signal (never color alone, SC 1.4.1). */
            .move-fact.moving {
                opacity: 1;
                color: var(--pmd-gold);
            }

            /* The chain bracket, as the moves page draws it: fixed width, so
               linked and unlinked names line up. */
            .link-mark {
                display: inline-block;
                flex: none;
                width: 1em;
                color: var(--pmd-gold);
            }

            .reorder-arrow {
                flex: none;
                box-sizing: border-box;
                min-width: max(var(--move-reorder-target), 1.6em);
                min-height: max(var(--move-reorder-target), 1.6em);
                padding: 0;
                display: inline-flex;
                align-items: center;
                justify-content: center;
            }

            /* A finger's 44 px on a touch screen (the house rule beside
               2.5.8's floor); a design-space host restates it over its scale. */
            @media (hover: none) and (pointer: coarse) {
                :host {
                    --move-reorder-target: var(--move-reorder-touch-target, 44px);
                }
            }
        `,
    ],
})
export class MoveReorderListComponent {
    readonly rows = input.required<readonly MoveReorderRow[]>();
    /** Link flags parallel to `rows` (`links[i]`: slot i chains into i+1). */
    readonly links = input<readonly boolean[]>([]);
    /** The list's accessible name. */
    readonly label = input('');
    /** Take DOM focus to the cursor row on entry (off while something is stacked over the host). */
    readonly autoFocus = input(true);
    /** In a CDK dialog: take the pad from `DialogService` while mounted (class docblock). */
    readonly claimPad = input(false);

    /** A step the player asked for. The host applies it; the rows come back through `rows`. */
    readonly moved = output<MoveReorderStep>();
    /** Leave reorder mode. */
    readonly done = output<void>();

    /** The row under the cursor (and, while `held`, the move being moved). */
    readonly cursor = signal(0);
    /** A move is picked up: Up / Down move it rather than the cursor. */
    readonly held = signal(false);
    /** What the live region says last. */
    protected readonly announcement = signal('');

    private readonly trans = inject(TranslationService);
    private readonly uiSfx = inject(UiSfxService);
    private readonly dialogs = inject(DialogService);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly doc = inject(DOCUMENT);
    private readonly picks = viewChildren<ElementRef<HTMLElement>>('pickButton');
    /** Bumped by a key or pad step, so a re-render puts focus back on the cursor row. */
    private readonly focusRequest = signal(0);

    private readonly names = computed(() => this.rows().map(row => row.name));

    constructor() {
        // Keep the cursor on a row when the moveset is shorter than it was.
        effect(() => {
            const count = this.rows().length;
            untracked(() => {
                if (this.cursor() >= count) this.cursor.set(Math.max(0, count - 1));
            });
        });

        // Focus is the cursor: on entry, and after every step. A step moves
        // the focused row's node in the DOM (the list is tracked by name),
        // and a node moved while focused loses focus in some browsers, so the
        // cursor row is focused again after each render a step asked for.
        afterRenderEffect(() => {
            const request = this.focusRequest();
            const buttons = this.picks();
            const index = this.cursor();
            if (!this.autoFocus() && request === 0) return;
            untracked(() => {
                const target = buttons[index]?.nativeElement;
                if (!target) return;
                const active = this.doc.activeElement;
                if (request === 0 && this.host.nativeElement.contains(active)) return;
                if (active !== target) target.focus();
            });
        });

        const destroyRef = inject(DestroyRef);
        let release: (() => void) | undefined;
        effect(() => {
            const claim = this.claimPad();
            untracked(() => {
                release?.();
                release = claim
                    ? this.dialogs.claimInput({ element: this.host.nativeElement, cancel: () => this.leave() })
                    : undefined;
            });
        });
        destroyRef.onDestroy(() => release?.());
    }

    protected t(key: string, params?: object): string {
        return String(this.trans.instant(key, params));
    }

    /** Can row `index` take a step that way? The chain it is in has to fit. */
    protected canStep(index: number, step: MoveStep): boolean {
        return canMoveSlot(this.names(), this.links(), index, step);
    }

    /** "Tackle, slot 2 of 4, 20/25, part of a linked chain[, picked up]". */
    protected rowLabel(row: MoveReorderRow, index: number): string {
        const parts = [
            row.name,
            this.t('story.moves.reorder.slot', { slot: index + 1, count: this.rows().length }),
        ];
        if (row.fact) parts.push(row.fact);
        if (row.glyph) parts.push(this.t('story.moves.link.aria.in-chain'));
        if (this.held() && index === this.cursor()) parts.push(this.t('story.moves.reorder.held'));
        return parts.join(', ');
    }

    // ─── Commands: the keyboard's, the host's pad's, the arrows' ───

    /** Up / Down: walk the cursor, or move the held move. */
    press(direction: 'up' | 'down'): void {
        const step: MoveStep = direction === 'up' ? -1 : 1;
        if (this.held()) {
            this.stepRow(this.cursor(), step);
            return;
        }
        const next = this.cursor() + step;
        if (next < 0 || next >= this.rows().length) return;
        this.cursor.set(next);
        this.focusRequest.update(n => n + 1);
        this.playSound('menuSelect');
    }

    /** Enter / Space / A on the cursor row: pick it up, or put it down. */
    confirm(): void {
        this.pick(this.cursor());
    }

    /** Escape / Backspace / B: leave reorder mode. The host plays its own back sound. */
    leave(): void {
        this.held.set(false);
        this.done.emit();
    }

    /** A row's own press (its click: a tap, Enter or Space on it, the pad's A). */
    protected pick(index: number): void {
        const row = this.rows()[index];
        if (!row) return;
        const putDown = this.held() && index === this.cursor();
        this.cursor.set(index);
        this.held.set(!putDown);
        this.announce(
            putDown
                ? this.t('story.moves.reorder.dropped', { move: row.name, slot: index + 1 })
                : this.t('story.moves.reorder.picked', { move: row.name }),
        );
        this.playSound(putDown ? 'menuCancel' : 'menuConfirm');
    }

    /**
     * Move row `index` one step, its chain with it: the arrows' click, and
     * Up / Down while a move is held. The cursor follows the move.
     */
    protected stepRow(index: number, step: MoveStep): void {
        const names = this.names();
        const moved = moveSlot(names, this.links(), undefined, index, step);
        const name = names[index];
        if (!moved || name === undefined) {
            if (name !== undefined) this.announce(this.t('story.moves.reorder.blocked', { move: name }));
            this.playSound('menuCancel');
            return;
        }
        const block = chainBlockAt(moved.moves, moved.links, moved.to);
        this.cursor.set(moved.to);
        this.focusRequest.update(n => n + 1);
        this.announce(
            block.start === block.end
                ? this.t('story.moves.reorder.moved', { move: name, slot: moved.to + 1 })
                : this.t('story.moves.reorder.moved_chain', {
                      moves: moved.moves.slice(block.start, block.end + 1).join(', '),
                      first: block.start + 1,
                      last: block.end + 1,
                  }),
        );
        this.playSound('menuSelect');
        this.moved.emit({ index, step });
    }

    /**
     * The keys this list owns while focus is inside it. Enter and Space are
     * NOT among them: on the focused row they are the browser's own click.
     * Handled keys stop here, so a host's document listener (the ground
     * menu's) and a dialog's Escape never act on the same press.
     */
    protected onKeydown(event: KeyboardEvent): void {
        switch (event.key) {
            case 'ArrowUp':
            case 'ArrowDown':
                event.preventDefault();
                event.stopPropagation();
                this.press(event.key === 'ArrowUp' ? 'up' : 'down');
                break;
            case 'ArrowLeft':
            case 'ArrowRight':
                // One-dimensional: in a dialog, hand the direction back to
                // its walk so the pad can still leave the list (2.1.1).
                if (this.claimPad()) {
                    event.preventDefault();
                    this.dialogs.walkFocus(event.key === 'ArrowRight' ? 1 : -1);
                }
                break;
            case 'Escape':
            case 'Backspace':
                event.preventDefault();
                event.stopPropagation();
                this.leave();
                break;
            case 'Enter':
            case ' ':
                // The focused row's click; only the host's listener is kept out.
                event.stopPropagation();
                break;
        }
    }

    private announce(text: string): void {
        this.announcement.set(text);
    }

    private playSound(type: 'menuSelect' | 'menuConfirm' | 'menuCancel'): void {
        this.uiSfx.play(type, { volume: UI_SFX_VOLUME.menuNav });
    }
}
