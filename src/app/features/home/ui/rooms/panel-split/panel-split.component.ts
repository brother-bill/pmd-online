import type { ElementRef} from '@angular/core';
import { ChangeDetectionStrategy, Component, computed, inject, input, signal, viewChild } from '@angular/core';
import { LibGameButtonDirective, LibGameDragHandleDirective, type LibGameDragDelta, type LibGameDragEnd } from '@singularity/ngx-ui';
import { LIB_STORAGE, TranslationService } from '@singularity/ngx-utils';

import { HudIconComponent } from '../../../../../shared/components/hud-icon/hud-icon.component';

/** The panel's part of the space an arrow press goes to: away, usual, wide, and all of it. */
const STOPS = [0, 0.36, 0.55, 1] as const;
/** A drag keeps both sides big enough to use. */
const LEAST = 0.24;
const MOST = 0.72;

/**
 * A picture and a panel that share the space as the player wants it (owner
 * 2026-12-22): drag the grip between them, or press its arrows, which also
 * give either one all of it. Side by side; on a screen held upright one over
 * the other. What was chosen is kept on the device, by `place`.
 */
@Component({
    selector: 'app-panel-split',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [HudIconComponent, LibGameButtonDirective, LibGameDragHandleDirective],
    template: `
        <div #box class="split" [class.alone]="share() === 0" [class.covered]="share() === 1" [style.--panel-share]="css()">
            <div class="stage" [attr.inert]="share() === 1 ? '' : null"><ng-content select="[splitStage]" /></div>
            <div class="bar" role="group" [attr.aria-label]="t('packRooms.split.label')">
                <button type="button" libGameBtn variant="secondary" data-testid="split-more" [attr.aria-label]="t('packRooms.split.more')" [attr.aria-disabled]="share() === 1 || null" (click)="step(1)"><app-hud-icon name="chevron-left" /></button>
                <button
                    type="button"
                    libGameBtn
                    variant="secondary"
                    class="grip"
                    libGameDragHandle
                    mode="resize"
                    data-testid="split-grip"
                    [step]="24"
                    [largeStep]="96"
                    [aria-label]="t('packRooms.split.grip')"
                    (dragStart)="begin()"
                    (dragMove)="drag($event)"
                    (dragEnd)="end($event)">
                    <span class="dots" aria-hidden="true"></span>
                </button>
                <button type="button" libGameBtn variant="secondary" data-testid="split-less" [attr.aria-label]="t('packRooms.split.less')" [attr.aria-disabled]="share() === 0 || null" (click)="step(-1)"><app-hud-icon name="chevron-right" /></button>
            </div>
            <div #side class="panel"><ng-content select="[splitPanel]" /></div>
        </div>
    `,
    styles: [
        `
            :host { flex: 1 1 auto; display: flex; min-width: 0; min-height: 0; }
            .split { flex: 1 1 auto; display: flex; min-width: 0; min-height: 0; }
            .stage { flex: 1 1 0; position: relative; display: flex; min-width: 0; min-height: 0; }
            .panel { flex: 0 0 calc(var(--panel-share, 0.36) * 100%); display: flex; flex-direction: column; box-sizing: border-box; min-width: 0; min-height: 0; }
            .bar { flex: none; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; padding: 0 3px; --hud-icon-size: var(--ui-icon-sm); --lib-game-btn-padding: 3px; --lib-game-btn-min-height: var(--ui-target-min); }
            .bar button { min-width: var(--ui-target-min); box-sizing: border-box; }
            .grip { flex: 0 1 72px; cursor: col-resize; --lib-game-btn-display: inline-flex; }
            .dots { width: 4px; height: 26px; margin: auto; border-radius: 2px; background: repeating-linear-gradient(var(--split-run, 180deg), currentColor 0 3px, transparent 3px 7px); }
            .alone .panel { display: none; }
            .covered .stage { flex: 0 0 0; visibility: hidden; overflow: hidden; }
            .covered .panel { flex: 1 1 auto; }
            /* A phone held sideways: the panel is one scroll, wider. */
            @media (max-height: 500px) and (min-aspect-ratio: 1/1) { .panel { flex-basis: calc(var(--panel-share, 0.48) * 100%); overflow-y: auto; } }
            @media (max-aspect-ratio: 1/1) {
                .split { flex-direction: column; }
                .panel { flex-basis: calc(var(--panel-share, 0.6) * 100%); }
                .bar { flex-direction: row; padding: 3px 0; }
                .bar app-hud-icon { transform: rotate(90deg); }
                .grip { cursor: row-resize; }
                .dots { width: 26px; height: 4px; --split-run: 90deg; }
            }
        `,
    ],
})
export class PanelSplitComponent {
    /** Which screen's split this is: each keeps its own. */
    readonly place = input.required<string>();

    private readonly storage = inject(LIB_STORAGE);
    private readonly translations = inject(TranslationService);
    private readonly box = viewChild.required<ElementRef<HTMLElement>>('box');
    private readonly side = viewChild.required<ElementRef<HTMLElement>>('side');
    private readonly moved = signal<number | null>(null);
    private readonly kept = computed(() => {
        const share = Number.parseFloat(this.storage.getItem(this.key()) ?? '');
        return share >= 0 && share <= 1 ? share : null;
    });
    /** The panel's part of the space, 0 to 1; null while it is the usual one. */
    protected readonly share = computed(() => this.moved() ?? this.kept());
    protected readonly css = computed(() => this.share()?.toFixed(4) ?? null);
    /** As a drag found it: the share, and the space on screen. */
    private from = { share: 0, room: 1, upright: false };

    protected t(key: string): string {
        return this.translations.instant(key) as string;
    }

    /** Give the panel room again, where something is to be seen in it. */
    open(): void {
        if (this.share() === 0) this.set(STOPS[1]);
    }

    protected step(by: 1 | -1): void {
        const now = this.measure().share;
        const next = by > 0 ? STOPS.find(stop => stop > now + 0.02) : [...STOPS].reverse().find(stop => stop < now - 0.02);
        if (next !== undefined) this.set(next);
    }

    protected begin(): void {
        this.from = this.measure();
    }

    protected drag({ dx, dy }: LibGameDragDelta): void {
        const { share, room, upright } = this.from;
        this.moved.set(Math.min(MOST, Math.max(LEAST, share - (upright ? dy : dx) / room)));
    }

    protected end({ committed }: LibGameDragEnd): void {
        this.set(committed ? this.moved() ?? this.from.share : this.from.share);
    }

    private key(): string {
        return `pmd.split.${this.place()}`;
    }

    private set(share: number): void {
        this.moved.set(share);
        this.storage.setItem(this.key(), share.toFixed(4));
    }

    private measure(): { share: number; room: number; upright: boolean } {
        const box = this.box().nativeElement;
        const upright = getComputedStyle(box).flexDirection === 'column';
        const [whole, part] = [box.getBoundingClientRect(), this.side().nativeElement.getBoundingClientRect()];
        const room = Math.max(1, upright ? whole.height : whole.width);
        return { share: this.share() ?? (upright ? part.height : part.width) / room, room, upright };
    }
}
