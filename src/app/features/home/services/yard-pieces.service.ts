import { Injectable, InjectionToken, computed, effect, inject, signal, untracked } from '@angular/core';

import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { yardPiecesOn } from '../../../shared/config/pack-assets';
import type { CampStage } from '../view-3d/rooms/yard-camp-stage';
import type * as YardDrawing from '../view-3d/camp/camp-yard';
import type { DecorPiece } from '../view-3d/rooms/pack-room-decor';
import { visitedYard } from '../view-3d/rooms/pack-home-visit';
import { YARD_ID } from '../view-3d/rooms/pack-yard';
import type { YardPiece, YardScenery } from '../view-3d/rooms/pack-yard-plot';
import { Camp3dWalkService } from './camp-3d-walk.service';
import { HomeVisitStore } from './home-visit.store';
import { PackHomeService } from './pack-home.service';

/** What draws the yard: three.js, and only once there is something to draw. A token, so a test stands in for it. */
export const CAMP_YARD_LOADER = new InjectionToken<() => Promise<Pick<typeof YardDrawing, 'CampYard' | 'campAround'>>>('CAMP_YARD_LOADER', {
    providedIn: 'root',
    factory: () => () => import('../view-3d/camp/camp-yard'),
});

const NONE: readonly DecorPiece[] = [];

/**
 * What was put in a yard from the packs, standing in its camp for as long as
 * the camp's 3D view is up, and again after every change of it: the player's
 * own at home, and in someone else's camp what its host sent of theirs.
 */
@Injectable({ providedIn: 'root' })
export class YardPiecesService {
    private readonly drawing = inject(CAMP_YARD_LOADER);
    private readonly walk = inject(Camp3dWalkService);
    private readonly visits = inject(HomeVisitStore);
    private readonly homes = inject(PackHomeService);
    private readonly crashes = inject(CrashReportService);
    private readonly _walls = signal<readonly YardPiece[]>([]);
    /** The ground they stand on, meters from the yard's middle: solid in the camp, and some to sit on. */
    readonly walls = this._walls.asReadonly();
    /** Their list as one text, so that reading the same save again builds nothing. */
    private readonly wanted = computed(() => {
        if (!this.visits.readOnly()) {
            const pieces = this.homes.home().rooms[YARD_ID]?.pieces ?? NONE;
            return { pieces, key: JSON.stringify(pieces) };
        }
        const yard = this.visits.snapshot()?.yard;
        const pieces = yard ? visitedYard(yard) : NONE;
        return { pieces, key: JSON.stringify(pieces) };
    }, { equal: (a, b) => a.key === b.key });
    /** What stands in the camp on show, and in which camp. */
    private standing: { readonly stage: CampStage; readonly yard: YardDrawing.CampYard } | null = null;

    constructor() {
        effect(() => {
            const stage = this.walk.stage();
            const { pieces } = this.wanted();
            if (!yardPiecesOn()) return;
            untracked(() => void this.stand(stage, pieces).catch(this.crashes.reportRejection('YardPieces.stand')));
        });
    }

    /** Read what the save has: on every arrival at the camp. */
    load(): void {
        if (yardPiecesOn()) this.homes.load().catch(this.crashes.reportRejection('YardPieces.load'));
    }

    /** The camp as it looks now, to stand round the yard while it is furnished; null where it is not drawn in 3D, or nothing may stand there. */
    async surroundings(): Promise<(() => YardScenery | null) | null> {
        if (!yardPiecesOn()) return null;
        const { campAround } = await this.drawing();
        const stage = untracked(this.walk.stage);
        return stage && (() => campAround(stage));
    }

    private async stand(stage: CampStage | null, pieces: readonly DecorPiece[]): Promise<void> {
        if (this.standing && this.standing.stage !== stage) {
            this.standing.yard.dispose();
            this.standing = null;
            this._walls.set([]);
        }
        if (!stage || (!this.standing && !pieces.length)) return;
        const { CampYard } = await this.drawing();
        // The camp was left, or the yard changed again, while that loaded.
        if (untracked(this.walk.stage) !== stage || untracked(this.wanted).pieces !== pieces) return;
        this.standing ??= { stage, yard: new CampYard(stage) };
        const walls = await this.standing.yard.show(pieces);
        if (walls && this.standing?.stage === stage) this._walls.set(walls);
    }
}
