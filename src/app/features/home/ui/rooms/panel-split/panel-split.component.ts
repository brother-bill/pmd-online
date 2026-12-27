import type { ElementRef } from '@angular/core';
import { ChangeDetectionStrategy, Component, afterNextRender, computed, inject, input, signal, viewChild } from '@angular/core';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { LIB_STORAGE, TranslationService } from '@singularity/ngx-utils';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';

/** The panel's usual part of the space, beside the picture and under it. Its style has the same two. */
const USUAL = { beside: 0.36, under: 0.66 } as const;
/** What a press goes on to, round and round: the usual, wider, all of it, none of it. */
const STOPS = { wider: 0.55, all: 1, none: 0 } as const;
/** A drag keeps both sides big enough to use. */
const LEAST = 0.24;
const MOST = 0.76;
/** Nearer than this a press has not become a drag, CSS px. */
const THRESHOLD = 4;
/** What an arrow key moves the line by, of the space; with Shift, more. */
const STEP = 0.025;
const LARGE_STEP = 0.1;

/**
 * A picture and a panel that share the space as the player wants it (owner
 * 2026-12-22): a thin line between them to drag, as any split view has. The
 * arrow keys move it, a double click puts it back, and a plain press goes
 * through wider, all of it and none of it, for whoever cannot drag. On a
 * screen held upright the panel is under the picture. What was chosen is
 * kept on the device, by `place`.
 */
@Component({
    selector: 'app-panel-split',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective],
    template: `
        <div #box class="split" [class.shut]="shut()" [class.alone]="share() === 0" [class.covered]="share() === 1" [style.--panel-share]="css()" [style.--panel-under]="under()" [style.--panel-beside]="beside()">
            <div class="stage" [attr.inert]="share() === 1 && !shut() ? '' : null"><ng-content select="[splitStage]" /></div>
            <button
                type="button"
                libGameBtn
                variant="ghost"
                role="separator"
                class="line"
                data-pmd-arrow-owner
                data-testid="split-line"
                aria-valuemin="0"
                aria-valuemax="100"
                [class.lit]="lit() || !!press()"
                [attr.aria-label]="t('packRooms.split.grip')"
                [attr.aria-orientation]="upright() ? 'horizontal' : 'vertical'"
                [attr.aria-valuenow]="percent()"
                (pointerenter)="lit.set(true)"
                (pointerleave)="lit.set(false)"
                (focus)="lit.set(true)"
                (blur)="lit.set(false)"
                (pointerdown)="begin($event)"
                (pointermove)="drag($event)"
                (pointerup)="end(true)"
                (pointercancel)="end(false)"
                (click)="onClick($event)"
                (keydown)="onKey($event)">
                <span class="grip" aria-hidden="true"></span>
            </button>
            <div #side class="panel"><ng-content select="[splitPanel]" /></div>
        </div>
    `,
    styles: [
        `
            :host { flex: 1 1 auto; display: flex; min-width: 0; min-height: 0; }
            .split { flex: 1 1 auto; display: flex; min-width: 0; min-height: 0; }
            .stage { flex: 1 1 0; position: relative; display: flex; min-width: 0; min-height: 0; }
            .panel { flex: 0 0 calc(var(--panel-share, var(--panel-beside, 0.36)) * 100%); display: flex; flex-direction: column; box-sizing: border-box; min-width: 0; min-height: 0; }
            .line { flex: none; position: relative; z-index: 2; align-self: stretch; width: 14px; padding: 0; background-clip: content-box; cursor: col-resize; touch-action: none; user-select: none; --lib-game-btn-min-height: 0px; }
            .line::before { content: ''; position: absolute; inset: 0 calc(50% - 0.5px); background: currentColor; opacity: 0.25; }
            /* What a finger gets: 44 CSS px across, over the edges of both sides. */
            .line::after { content: ''; position: absolute; inset: 0 calc(50% - 7px); }
            @media (any-pointer: coarse) { .line::after { inset: 0 calc(50% - 22 * var(--ui-real-px, 1px)); } }
            .grip { position: absolute; left: calc(50% - 2px); top: calc(50% - 18px); width: 4px; height: 36px; border-radius: 2px; background: currentColor; opacity: 0.6; }
            .lit::before { opacity: 0.6; }
            .lit .grip { background: var(--pmd-gold); opacity: 1; }
            .alone .panel, .shut .panel, .shut .line { display: none; }
            .shut .stage { flex: 1 1 0; visibility: visible; }
            .covered .stage { flex: 0 0 0; visibility: hidden; overflow: hidden; }
            .covered .panel { flex: 1 1 0; }
            /* A phone held sideways: the panel is one scroll, wider. */
            @media (max-height: 500px) and (min-aspect-ratio: 1/1) { .panel { flex-basis: calc(var(--panel-share, 0.48) * 100%); overflow-y: auto; scroll-padding-block-start: var(--panel-pinned, 0px); } }
            @media (max-aspect-ratio: 1/1) {
                .split { flex-direction: column; }
                .panel { flex-basis: calc(var(--panel-share, var(--panel-under, 0.66)) * 100%); }
                .line { width: auto; height: 14px; cursor: row-resize; }
                .line::before { inset: calc(50% - 0.5px) 0; }
                .line::after { inset: calc(50% - 7px) 0; }
                .grip { left: calc(50% - 18px); top: calc(50% - 2px); width: 36px; height: 4px; }
            }
            @media (max-aspect-ratio: 1/1) and (any-pointer: coarse) { .line::after { inset: calc(50% - 22 * var(--ui-real-px, 1px)) 0; } }
        `,
    ],
})
export class PanelSplitComponent {
    /** Which screen's split this is: each keeps its own. */
    readonly place = input.required<string>();

    /** Nothing but the picture, whatever the player's own split is. */
    readonly shut = input(false);

    /** The panel's usual part of the space where it is under the picture: a picture with nothing else around it may have more. */
    readonly under = input<number>(USUAL.under);

    /** The same where it is beside the picture. */
    readonly beside = input<number>(USUAL.beside);

    private readonly dialogs = inject(DialogService);
    private readonly storage = inject(LIB_STORAGE);
    private readonly translations = inject(TranslationService);
    private readonly box = viewChild.required<ElementRef<HTMLElement>>('box');
    private readonly side = viewChild.required<ElementRef<HTMLElement>>('side');
    /** As it was changed here; 'usual' once it was put back. */
    private readonly moved = signal<number | 'usual' | null>(null);
    private readonly kept = computed(() => {
        const share = Number.parseFloat(this.storage.getItem(this.key()) ?? '');
        return share >= 0 && share <= 1 ? share : null;
    });
    /** The panel's part of the space, 0 to 1; null while it is the usual one. */
    protected readonly share = computed(() => {
        const moved = this.moved();
        return moved === 'usual' ? null : moved ?? this.kept();
    });
    protected readonly css = computed(() => this.share()?.toFixed(4) ?? null);
    protected readonly upright = signal(false);
    protected readonly percent = computed(() => Math.round((this.share() ?? this.usual()) * 100));
    private readonly usual = computed(() => (this.upright() ? this.under() : this.beside()));
    /** The line is pointed at or has the focus. */
    protected readonly lit = signal(false);
    /** The drag at hand: where it began, and what it found. */
    protected readonly press = signal<{ readonly at: number; readonly share: number; readonly before: number | null; readonly room: number } | null>(null);
    private dragged = false;

    constructor() {
        afterNextRender(() => this.measure());
    }

    protected t(key: string): string {
        return this.translations.instant(key) as string;
    }

    /** Give the panel room again, where something is to be seen in it. */
    open(): void {
        if (this.share() === 0) this.set(null);
    }

    protected begin(event: PointerEvent): void {
        if (event.button !== 0 || event.isPrimary === false) return;
        this.dragged = false;
        const { share, room } = this.measure();
        // A pointer that is gone already cannot be held on to; the drag works while it stays over the line.
        try { (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId); } catch { /* gone */ }
        this.press.set({ at: this.along(event), share, before: this.share(), room });
    }

    protected drag(event: PointerEvent): void {
        const press = this.press();
        if (!press) return;
        const by = this.along(event) - press.at;
        if (!this.dragged && Math.abs(by) < THRESHOLD) return;
        this.dragged = true;
        this.moved.set(within(press.share - by / press.room));
    }

    protected end(keep: boolean): void {
        const press = this.press();
        this.press.set(null);
        if (press && this.dragged) this.set(keep ? this.share() : press.before);
    }

    /** A press goes on to the next size; the second of a double click puts it back. */
    protected onClick({ detail }: MouseEvent): void {
        if (this.dragged) {
            this.dragged = false;
            return;
        }
        if (detail >= 2) return this.set(null);
        const { share } = this.measure();
        const stops: readonly number[] = this.upright() ? [this.under(), STOPS.all, STOPS.none] : [this.beside(), STOPS.wider, STOPS.all, STOPS.none];
        const next = share === 0 ? stops[0] : stops.find(stop => stop > share + 0.02) ?? 0;
        this.set(next === this.usual() ? null : next);
    }

    protected onKey(event: KeyboardEvent): void {
        if (event.key === 'Escape' && this.press()) {
            event.stopPropagation();
            return this.end(false);
        }
        const [more, less] = this.upright() ? ['ArrowUp', 'ArrowDown'] : ['ArrowLeft', 'ArrowRight'];
        if (!event.key.startsWith('Arrow')) return;
        event.preventDefault();
        event.stopPropagation();
        // The other two go on to the next control: a d-pad has no Tab.
        if (event.key !== more && event.key !== less) return this.dialogs.walkFocus(event.key === 'ArrowDown' || event.key === 'ArrowRight' ? 1 : -1);
        this.dragged = false;
        this.set(within(this.measure().share + (event.key === more ? 1 : -1) * (event.shiftKey ? LARGE_STEP : STEP)));
    }

    private along({ clientX, clientY }: PointerEvent): number {
        return this.upright() ? clientY : clientX;
    }

    private key(): string {
        return `pmd.split.${this.place()}`;
    }

    private set(share: number | null): void {
        this.moved.set(share ?? 'usual');
        this.storage.setItem(this.key(), share?.toFixed(4) ?? '');
    }

    private measure(): { share: number; room: number } {
        const box = this.box().nativeElement;
        const upright = getComputedStyle(box).flexDirection === 'column';
        this.upright.set(upright);
        const [whole, part] = [box.getBoundingClientRect(), this.side().nativeElement.getBoundingClientRect()];
        const room = Math.max(1, upright ? whole.height : whole.width);
        return { share: this.share() ?? (upright ? part.height : part.width) / room, room };
    }
}

function within(share: number): number {
    return Math.min(MOST, Math.max(LEAST, share));
}
