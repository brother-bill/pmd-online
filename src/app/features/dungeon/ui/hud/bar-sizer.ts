import { computed, signal, type Signal } from '@angular/core';
import type { LibGameDragDelta, LibGameDragEnd } from '@singularity/ngx-ui';
import { HUD_EM_DESIGN_PX } from '../../../../core/services/ui-settings/hud-piece-prefs';
import type { UiSettingsService } from '../../../../core/services/ui-settings/ui-settings.service';
import { clamp } from '../../../../shared/lib/util/clamp';
import { fitMoves, movesRange, type BarMoves, type MovesFit, type SizedBarShape } from './bar-size';

/** What the sizer reads of the bar as it is drawn. */
export interface BarSizerSource {
    readonly settings: UiSettingsService;
    /** Null where the bar has no handle: a phone, the slim row. */
    readonly shape: Signal<SizedBarShape | null>;
    readonly filled: Signal<readonly boolean[]>;
    /** One CSS px, in design px. */
    readonly realPx: Signal<number>;
    /** What the bar's row leaves the moves, design px; 0 for as much as they want. */
    readonly room: Signal<number>;
}

const OWN: MovesFit = { width: null, shown: 4 };

/**
 * The move bar's width as the player set it, and one drag of its left edge
 * (`libGameDragHandle`). The bar's right edge stays, so its moves take all of
 * a drag. What is stored is the width chosen, never what a small window
 * makes of it.
 */
export class BarSizer {
    /** The width while a drag goes on, design px. */
    private readonly live = signal<number | null>(null);
    private start: number | null = null;

    private readonly moves = computed((): BarMoves | null => {
        const shape = this.source.shape();
        return shape && { shape, filled: this.source.filled(), room: this.source.room() };
    });

    private readonly chosen = computed(() => {
        const widthEm = this.source.settings.hudPiece('move-bar')?.widthEm;
        return this.live() ?? (widthEm === undefined ? null : widthEm * HUD_EM_DESIGN_PX);
    });

    readonly fit = computed(() => {
        const moves = this.moves();
        return moves ? fitMoves(this.chosen(), moves) : OWN;
    });

    private readonly range = computed(() => {
        const moves = this.moves();
        return moves && movesRange(moves);
    });

    /** There is something to give or take, so the handle is drawn. */
    readonly sizable = computed(() => {
        const range = this.range();
        return range !== null && range.most - range.least > 1;
    });

    /** How wide the moves are now, design px; 0 where the bar has no size of its own. */
    readonly width = computed(() => this.fit().width ?? this.range()?.most ?? 0);

    /** That width, and how narrow and how wide it can be: null where there is nothing to choose. */
    readonly size = computed(() => {
        const range = this.range();
        return range && this.sizable() ? { width: this.width(), ...range } : null;
    });

    /** How much narrower than its own size the bar is, design px. */
    readonly given = computed(() => (this.range()?.most ?? 0) - this.width());

    constructor(private readonly source: BarSizerSource) {}

    dragStart(): void {
        this.start = this.width();
    }

    dragMove({ dx }: LibGameDragDelta): void {
        const range = this.range();
        if (this.start === null || !range) return;
        this.live.set(clamp(this.start - dx * this.source.realPx(), range.least, range.most));
    }

    /** Kept, or put back where it was. */
    dragEnd({ committed }: LibGameDragEnd): void {
        const width = this.live();
        const most = this.range()?.most ?? 0;
        // A press that changed nothing keeps what a bigger window shows.
        const changed = width !== null && this.start !== null && Math.abs(width - this.start) > 0.5;
        this.start = null;
        this.live.set(null);
        if (!committed || width === null || !changed) return;
        if (width >= most - 0.5) this.source.settings.setHudPiece('move-bar', { widthEm: undefined });
        else this.source.settings.setHudPiece('move-bar', { widthEm: Math.round((width / HUD_EM_DESIGN_PX) * 10_000) / 10_000 });
    }
}
