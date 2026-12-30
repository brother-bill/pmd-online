import { Injectable, InjectionToken, computed, effect, inject, untracked } from '@angular/core';

import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { GATE_BANNER_SPOTS } from '../config/gate-banner.config';
import type * as BannerDrawing from '../view-3d/camp/camp-gate-banner';
import type { CampStage } from '../view-3d/rooms/yard-camp-stage';
import { Camp3dWalkService } from './camp-3d-walk.service';
import { GATE_BANNERS, type GateBanner } from './gate-banner';
import { HomeVisitStore } from './home-visit.store';

/** What draws it in 3D: three.js, and only once there is a banner to draw. A token, so a test stands in for it. */
export const CAMP_GATE_BANNER_LOADER = new InjectionToken<() => Promise<Pick<typeof BannerDrawing, 'CampGateBanner'>>>('CAMP_GATE_BANNER_LOADER', {
    providedIn: 'root',
    factory: () => () => import('../view-3d/camp/camp-gate-banner'),
});

/**
 * The banner at the gate of the home the player is at (`GATE_BANNERS`): what
 * the 2D camp draws (`PlotScene`), and what this stands in the camp's 3D view
 * for as long as that is up.
 */
@Injectable({ providedIn: 'root' })
export class GateBannerService {
    private readonly banners = inject(GATE_BANNERS);
    private readonly visits = inject(HomeVisitStore);
    private readonly walk = inject(Camp3dWalkService);
    private readonly drawing = inject(CAMP_GATE_BANNER_LOADER);
    private readonly crashes = inject(CrashReportService);

    /** The banner here now; null for none. While a door is knocked on, and when nobody answers, the player is still at home. */
    readonly shown = computed<GateBanner | null>(() => {
        const visit = this.visits.visit();
        return this.banners.at(visit?.status === 'loading' || visit?.status === 'empty' ? null : visit);
    }, { equal: (a, b) => a?.key === b?.key });

    /** What stands in the camp on show. */
    private standing: { readonly stage: CampStage; readonly banner: GateBanner; readonly drawn: BannerDrawing.CampGateBanner } | null = null;

    constructor() {
        effect(() => {
            const stage = this.walk.stage();
            const banner = this.shown();
            untracked(() => void this.stand(stage, banner).catch(this.crashes.reportRejection('GateBanner.stand')));
        });
    }

    /** Ask whose week it is: on every arrival at the camp. */
    load(): void {
        this.banners.load().catch(this.crashes.reportRejection('GateBanner.load'));
    }

    private async stand(stage: CampStage | null, banner: GateBanner | null): Promise<void> {
        if (this.standing && (this.standing.stage !== stage || this.standing.banner !== banner)) {
            this.standing.drawn.dispose();
            this.standing = null;
        }
        if (!stage || !banner || this.standing) return;
        const { CampGateBanner } = await this.drawing();
        // The camp was left, or the banner changed, while that loaded.
        if (this.standing || untracked(this.walk.stage) !== stage || untracked(this.shown) !== banner) return;
        const terrain = untracked(() => this.walk.plotFacts())?.terrainId;
        if (terrain) this.standing = { stage, banner, drawn: new CampGateBanner(stage, banner.picture, GATE_BANNER_SPOTS[terrain]) };
    }
}
