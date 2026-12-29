import { ChangeDetectionStrategy, Component, DestroyRef, InjectionToken, afterNextRender, computed, effect, inject, input, signal, untracked, viewChild, type ElementRef } from '@angular/core';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';

import { UiSettingsService } from '../../../../../core/services/ui-settings/ui-settings.service';
import { HudIconComponent } from '../../../../../shared/components/hud-icon/hud-icon.component';
import type { PiecePreviewStage, PiecePreviewStageFactory } from '../../../view-3d/rooms/piece-preview';

/** Fetches three.js and the stage. A token so a spec draws nothing. */
export const PIECE_PREVIEW_STAGE_LOADER = new InjectionToken<() => Promise<PiecePreviewStageFactory>>('PIECE_PREVIEW_STAGE_LOADER', {
    providedIn: 'root',
    factory: () => async () => (await import('../../../view-3d/rooms/piece-preview-stage')).createPiecePreviewStage,
});

const BACKDROP = 0x26356b;
/** Dragged this far, CSS px, a piece has gone once round. */
const ROUND_PX = 420;

/**
 * One piece of the packs in 3D, to be turned by its buttons or a drag. It
 * starts as the piece's picture and stays one on a device that cannot draw
 * 3D, or when the piece does not come. Nothing of it is fetched before this
 * is on the page.
 */
@Component({
    selector: 'app-piece-preview',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [HudIconComponent, LibGameButtonDirective],
    template: `
        <div class="stage" #host [attr.data-preview]="state()" (pointerdown)="grab($event)" (pointermove)="drag($event)" (pointerup)="held = null" (pointercancel)="held = null">
            <canvas #canvas aria-hidden="true" [class.off]="state() !== 'stands'"></canvas>
            @if (state() !== 'stands') {
                <img alt="" [src]="picture()" />
            }
        </div>
        <p class="said" role="status">{{ state() === 'loading' ? t('packRooms.wares.counterComing') : state() === 'flat' ? t('packRooms.wares.quick.flat') : '' }}</p>
        @if (state() === 'stands') {
            <button type="button" libGameBtn variant="secondary" class="turn" data-testid="preview-turn-left" [attr.aria-label]="t('packRooms.decor.act.turnLeft')" (click)="stage?.turn(-1)"><app-hud-icon name="turn-left" /></button>
            <button type="button" libGameBtn variant="secondary" class="turn right" data-testid="preview-turn-right" [attr.aria-label]="t('packRooms.decor.act.turnRight')" (click)="stage?.turn(1)"><app-hud-icon name="turn-right" /></button>
        }
    `,
    styles: [
        `
            :host { position: relative; display: block; min-height: 0; --hud-icon-size: var(--ui-icon-md); --lib-game-btn-padding: 4px; --lib-game-btn-min-height: var(--ui-target-min); }
            .stage { position: absolute; inset: 0; overflow: hidden; border-radius: var(--ui-radius-md); background: #26356b; touch-action: pan-y; cursor: grab; }
            canvas { position: absolute; inset: 0; width: 100%; height: 100%; }
            .off { visibility: hidden; }
            img { position: absolute; inset: 8%; width: 84%; height: 84%; object-fit: contain; }
            .said { position: absolute; inset: auto 0 var(--ui-space-2); margin: 0; text-align: center; font-size: max(var(--ui-text-floor, 0px), 11px); line-height: 1.35; }
            .said:empty { display: none; }
            .turn { position: absolute; left: var(--ui-space-2); bottom: var(--ui-space-2); min-width: var(--ui-target-min); }
            .right { left: auto; right: var(--ui-space-2); }
        `,
    ],
})
export class PiecePreviewComponent {
    readonly piece = input.required<{ readonly file: number; readonly name: string }>();
    readonly picture = input.required<string>();

    private readonly load = inject(PIECE_PREVIEW_STAGE_LOADER);
    private readonly still = inject(UiSettingsService).reduceMotion;
    private readonly translations = inject(TranslationService);
    private readonly host = viewChild.required<ElementRef<HTMLElement>>('host');
    private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');

    protected stage: PiecePreviewStage | null = null;
    /** The stage is there, and may be asked for a piece. */
    private readonly here = signal(false);
    private readonly lost = signal(false);
    /** The piece that stands there, or did not come. */
    private readonly shown = signal<{ readonly of: object; readonly came: boolean } | null>(null);
    protected readonly state = computed(() => {
        if (this.lost()) return 'flat';
        const shown = this.shown();
        return shown?.of !== this.piece() ? 'loading' : shown.came ? 'stands' : 'flat';
    });
    protected held: { readonly id: number; readonly x: number } | null = null;

    constructor() {
        const leaving = inject(DestroyRef);
        let gone = false;
        leaving.onDestroy(() => {
            gone = true;
            this.stage?.dispose();
        });
        afterNextRender(async () => {
            try {
                const create = await this.load();
                if (gone) return;
                const host = this.host().nativeElement;
                const stage = create({ canvas: this.canvas().nativeElement, backdrop: BACKDROP, still: this.still(), onLost: () => this.lost.set(true) });
                this.stage = stage;
                const fit = (): void => {
                    const { width, height } = host.getBoundingClientRect();
                    const ratio = window.devicePixelRatio || 1;
                    stage.resize(Math.round(width * ratio), Math.round(height * ratio), ratio);
                };
                fit();
                if (typeof ResizeObserver !== 'undefined') {
                    const watch = new ResizeObserver(fit);
                    watch.observe(host);
                    leaving.onDestroy(() => watch.disconnect());
                }
                this.here.set(true);
            } catch {
                // No 3D here, or its files did not come: the picture is what there is.
                if (!gone) this.lost.set(true);
            }
        });
        effect(() => {
            const piece = this.piece();
            if (!this.here()) return;
            untracked(() => {
                this.stage!.show(piece.file, piece.name).then(
                    came => came && !gone && this.shown.set({ of: piece, came }),
                    () => !gone && piece === this.piece() && this.shown.set({ of: piece, came: false }),
                );
            });
        });
    }

    protected t(key: string): string {
        return this.translations.instant(key) as string;
    }

    protected grab(event: PointerEvent): void {
        if (this.state() === 'stands') this.held = { id: event.pointerId, x: event.clientX };
    }

    protected drag({ pointerId, clientX }: PointerEvent): void {
        if (this.held?.id !== pointerId) return;
        this.stage?.drag(((clientX - this.held.x) / ROUND_PX) * Math.PI * 2);
        this.held = { id: pointerId, x: clientX };
    }
}
