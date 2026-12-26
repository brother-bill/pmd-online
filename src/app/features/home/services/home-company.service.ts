import {
    Injectable,
    Injector,
    computed,
    effect,
    inject,
    makeEnvironmentProviders,
    provideAppInitializer,
    type EnvironmentProviders,
} from '@angular/core';
import { SceneService } from '../../../core/services/scene/scene.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { presenceForScene } from '../../../shared/config/scene-registry';
import { GUILD_NIGHT_REPORT } from '../../multiplayer/services/guild-night-report';
import { PartySessionService } from '../../multiplayer/services/party-session.service';
import { HomeVisitStore } from './home-visit.store';

const MINUTE_MS = 60_000;

/**
 * The minutes a player spends at a home with somebody else, for guild night
 * (doc 107 §2): the owner with a visitor, a visitor with the owner, or two
 * guests of one home.
 *
 * - Each full minute in company is told once (`GUILD_NIGHT_REPORT`), which
 *   does the counting.
 * - Being alone, or leaving the home, starts the minute again. The yard and
 *   the rooms are one home.
 * - A model home is nobody's, so it never counts. Neither does a visit still
 *   knocking, or one whose host has gone.
 *
 * It stands beside `HomeVisitStore` rather than in it: the store says whose
 * home this is, and knows nothing of guild nights.
 */
@Injectable({ providedIn: 'root' })
export class HomeCompanyService {
    private readonly injector = inject(Injector);
    private readonly report = inject(GUILD_NIGHT_REPORT);
    private readonly scenes = inject(SceneService);
    private readonly session = inject(PartySessionService);
    private readonly visits = inject(HomeVisitStore);

    /**
     * The home the player is standing at, by its plot key; null for none that
     * counts. The scene decides, because `plotKey` is our own plot wherever we
     * are, and a visitor may be there without us.
     */
    private readonly home = computed(() => {
        const scene = this.scenes.currentScene()?.scene?.key;
        if (scene === undefined || presenceForScene(scene) !== 'plot') return null;
        const visit = this.visits.visit();
        if (visit && (visit.kind === 'model' || visit.status !== 'ready')) return null;
        return this.visits.plotKey();
    });

    private started = false;

    /** Called once at boot (`provideHomeCompany`). */
    start(): void {
        if (this.started) return;
        this.started = true;
        effect(onCleanup => {
            const home = this.home();
            if (home === null) return;
            /** How long the company has lasted; null while alone. */
            let together: number | null = null;
            const timer = setInterval(() => {
                if (this.session.peersOnPlot(home).length === 0) {
                    together = null;
                    return;
                }
                together = together === null ? 0 : together + BALANCE.guildNight.companyMs;
                if (together < MINUTE_MS) return;
                together = 0;
                this.report.did('home-visit');
            }, BALANCE.guildNight.companyMs);
            onCleanup(() => clearInterval(timer));
        }, { injector: this.injector });
    }
}

/** Listens from boot. Provided once, in `app.config.ts`. */
export function provideHomeCompany(): EnvironmentProviders {
    return makeEnvironmentProviders([provideAppInitializer(() => inject(HomeCompanyService).start())]);
}
