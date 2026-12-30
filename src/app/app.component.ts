import { AccountElsewhereService } from './core/services/auth/account-elsewhere.service';
import { AuthFlowHostService } from './core/services/auth/auth-flow-host.service';
import { InputDeviceService } from './core/services/input/input-device.service';
import { PlayNumbersService } from './core/services/play-numbers/play-numbers.service';
import { PlaytimeService } from './core/services/playtime/playtime.service';
import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { Router, RouterModule } from '@angular/router';
import { AssetService } from './core/services/asset.service';
import { DebugToolsService } from './features/dev-tools/services/debug-tools.service';
import { HomeVisitStore } from './features/home/services/home-visit.store';
import { GardenService } from './features/home/services/garden.service';
import { SaveConflictHostService } from './core/services/sync/save-conflict-host.service';
import { SyncService } from './core/services/sync/sync.service';
import { SaveDatabaseFailureHostService } from './core/services/database/save-database-failure-host.service';
import { VaultWithdrawalService } from './features/town/services/vault-withdrawal.service';
import { GiftService } from './core/services/grant/gift.service';
import { ConnectionBannerComponent } from './features/multiplayer/ui/connection-banner/connection-banner.component';
import { ServerNoticeBannerComponent } from './features/multiplayer/ui/server-notice-banner/server-notice-banner.component';
import { BootNoticeComponent } from './shared/components/overlays/boot-notice/boot-notice.component';
import { BootWatchService } from './core/services/boot-watch/boot-watch.service';
import { AppUpdatePromptComponent } from './shared/components/overlays/app-update/app-update-prompt.component';
import { AppUpdateService } from './core/services/app-update/app-update.service';
import { RUN_IN_PLAY } from './core/services/sync/run-in-play';
import { OWNS_BOOT_SPLASH, retireBootSplash } from './core/boot/boot-splash';
import { prefersReducedMotion } from './shared/lib/motion/reduced-motion';
import { UI_SCALE_VARS, computeUiScaleVars } from './shared/config/ui-scale.config';
import { UiSettingsService } from './core/services/ui-settings/ui-settings.service';
import { InstallIdService } from './features/multiplayer/services/install-id.service';
import { PresenceHeartbeatService } from './features/multiplayer/services/presence-heartbeat.service';
import { PlayerNoticesHostService } from './features/player-notices/services/player-notices-host.service';
import { StoragePersistenceService } from './core/services/storage-persistence/storage-persistence.service';

@Component({
    imports: [RouterModule, ConnectionBannerComponent, ServerNoticeBannerComponent, BootNoticeComponent, AppUpdatePromptComponent],
    selector: 'app-root',
    templateUrl: './app.component.html',
    styleUrl: './app.component.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AppComponent {
    private assetService = inject(AssetService);
    private homeVisits = inject(HomeVisitStore);
    private saveConflicts = inject(SaveConflictHostService);
    private saveDatabaseFailures = inject(SaveDatabaseFailureHostService);
    private router = inject(Router);
    private document = inject(DOCUMENT);
    private bootWatch = inject(BootWatchService);

    title = 'pmd-online';

    constructor() {
        this.publishBootUiScale();
        // The boot watchdog takes over from index.html's inline notice: the
        // loading screen is watched from here to the title (boot-watch.ts).
        this.bootWatch.start();
        // The offline shell's update checks, and its way out of a cached
        // build that can no longer be served (app-update.service.ts).
        const appUpdate = inject(AppUpdateService);
        appUpdate.start();
        inject(InputDeviceService).start();
        // Active play time (#5150): counted from the input above, written
        // to the save at a low cadence (playtime.service.ts).
        const playtime = inject(PlaytimeService);
        playtime.start();
        // An old tab that meets a chunk the deploy removed reloads itself
        // once (PMD-ONLINE-7), after writing the play time it counted, but
        // never in the middle of a dungeon floor: that gets the prompt.
        const runInPlay = inject(RUN_IN_PLAY);
        appUpdate.reloadForStaleChunksWith({
            held: () => runInPlay.inPlay(),
            save: () => playtime.saveNow(),
        });
        // The language packs are initialised before bootstrap, by
        // provideGameLanguage (app.config.ts), so the first frame is
        // already in the player's language.
        inject(AuthFlowHostService).installHost();
        // Another tab signed in to another account or signed out: what this
        // page holds for the old one is reloaded, and the player is told.
        inject(AccountElsewhereService).start();
        // The e2e hook `__pmdTestApi` (doc 11 §1): a lazy chunk, loaded only
        // in a dev or e2e build or for an admin under ?debug (audit PMD-06).
        inject(DebugToolsService).installTestApi();
        // Live home visits (doc 22 §6.1) are hosted app-wide, not by the
        // plot scene: a teammate can walk onto my plot while I am standing
        // in the square, and they should still get the door opened.
        this.homeVisits.installHost();
        // …and a visitor's watering can on my flowers is granted from boot
        // too, by the garden that installHost hands each request to. The
        // garden's growth timer starts beside it (#4607): a bed opens on the
        // server clock wherever the owner stands.
        const garden = inject(GardenService);
        garden.startVisitorWater();
        garden.start();
        // Cloud-save reconciliation (doc 09 §2). Injecting the host is what
        // constructs SyncService at boot — which is what makes the conflict
        // guard run on a SILENTLY restored session, not just on an
        // interactive sign-in — and installHost puts its question on screen.
        this.saveConflicts.installHost();
        // A save the open mended (a Pokémon above level 100, level-cap-repair.ts)
        // could not upload before; it is due one now.
        inject(SyncService).uploadRepairsAtOpen();
        // A save database that will not open (a migration that fails, a
        // stuck tab) is said out loud, with a way out — never a Play button
        // that silently waits forever (2026-09-28).
        this.saveDatabaseFailures.installHost();
        // Trade Post withdrawals claimed but never acked (a reply lost, a tab
        // closed mid-withdrawal) are finished at boot as well as at the Post,
        // once the save reconciliation above has settled (doc 24 §3.5).
        inject(VaultWithdrawalService).recoverOnBoot();
        // Player gifts (#2662): an accept a closed tab left unplaced is
        // finished, and a gift waiting in the mailbox is announced, once the
        // same reconciliation has settled. The offer itself waits for the square.
        inject(GiftService).checkOnBoot();
        // The player counter (#3524): this install's id, minted on the first
        // save and sent once, and the tab's heartbeat once it is past the
        // title screen.
        inject(InstallIdService).start();
        inject(PresenceHeartbeatService).start();
        // How runs end, sent from town (Settings → Account, "Share play data").
        inject(PlayNumbersService).start();
        // What admins told this player (the online standing) and the values the
        // server corrected in a pushed save, put in front of them past the title.
        inject(PlayerNoticesHostService).installHost();
        // Persistent storage, asked once the first save exists (iPhone audit
        // A2/T5): Safari otherwise deletes a guest's save after 7 days away.
        inject(StoragePersistenceService).start();
    }

    /**
     * The magnification model's numbers for the surfaces that are up before
     * the HUD overlay measures its container: the boot notice above all,
     * which shows exactly while the boot is slow, and the update prompt.
     * Both read `--ui-magnification` (screen space), and without this they
     * would read styles.scss's 1080p default of 3 on a phone. The viewport
     * stands in for the canvas container, through the same
     * `computeUiScaleVars`, and the overlay overwrites it with the measured
     * numbers as soon as it is up.
     */
    private publishBootUiScale(): void {
        const root = this.document.documentElement;
        const view = this.document.defaultView;
        if (!view) return;
        const vars = computeUiScaleVars(view.innerWidth, view.innerHeight, inject(UiSettingsService).scale());
        for (const name of UI_SCALE_VARS) root.style.setProperty(name, vars[name]);
        inject(DestroyRef).onDestroy(() => {
            for (const name of UI_SCALE_VARS) root.style.removeProperty(name);
        });
    }

    /**
     * The pre-boot splash is the game's loading screen, and the game's
     * preloader retires it. A first page that is not the game (the wiki)
     * retires it here instead, or it would open underneath it.
     */
    protected onRouteActivate(): void {
        let route = this.router.routerState.snapshot.root;
        while (route.firstChild) route = route.firstChild;
        if (route.data[OWNS_BOOT_SPLASH]) return;
        retireBootSplash(this.document, { reducedMotion: prefersReducedMotion() });
        // …and its boot is over: a page that is not the game has no loading screen to watch.
        this.bootWatch.finish();
    }
}
