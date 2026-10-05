import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    ElementRef,
    Injector,
    afterNextRender,
    computed,
    effect,
    inject,
    output,
    signal,
    untracked,
    viewChild,
} from '@angular/core';
import { LibGamepadButton } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { firstValueFrom } from 'rxjs';

import { AssetService } from '../../core/services/asset.service';
import { AudioSettingsService } from '../../core/services/audio-settings/audio-settings.service';
import { DialogService } from '../../core/services/dialog/dialog.service';
import { PartySessionService } from '../../core/services/party/party-session.service';
import { RestaurantLobbyService } from '../../core/services/restaurant/restaurant-lobby.service';
import { RestaurantRecordsService } from '../../core/services/restaurant/restaurant-records.service';
import { RestaurantPlanningService } from '../../core/services/restaurant/restaurant-planning.service';
import { RestaurantSessionService } from '../../core/services/restaurant/restaurant-session.service';
import { SaveService } from '../../core/services/save/save.service';
import { SceneService } from '../../core/services/scene/scene.service';
import { UiSettingsService } from '../../core/services/ui-settings/ui-settings.service';
import { AudioSettingsDialogComponent } from '../../shared/components/dialog/audio-settings-dialog/audio-settings-dialog.component';
import { FullViewPanels, type FullViewPanelRef } from '../../shared/components/overlays/full-view/full-view-panels';
import { RestaurantLobbyDialogComponent } from '../../shared/components/restaurant-lobby/restaurant-lobby-dialog.component';
import type { RestaurantLobbyDialogData } from '../../shared/components/restaurant-lobby/restaurant-lobby-dialog.component';
import { RestaurantDayCardComponent } from '../../shared/components/overlays/restaurant/day-card/restaurant-day-card.component';
import type { DayCardDialogData } from '../../shared/components/overlays/restaurant/day-card/restaurant-day-card.component';
import { dayCardOf } from '../../shared/components/overlays/restaurant/day-card/restaurant-day-card.model';
import { RestaurantHudComponent } from '../../shared/components/overlays/restaurant/hud/restaurant-hud.component';
import { RestaurantHudStore } from '../../shared/components/overlays/restaurant/hud/restaurant-hud.store';
import { RestaurantPauseComponent } from '../../shared/components/overlays/restaurant/pause/restaurant-pause.component';
import { pauseConfirmOf, pauseDataOf } from '../../shared/components/overlays/restaurant/pause/restaurant-pause.model';
import type {
    RestaurantPauseChoice,
    RestaurantPauseData,
} from '../../shared/components/overlays/restaurant/pause/restaurant-pause.model';
import { RestaurantPlanningDockComponent } from '../../shared/components/overlays/restaurant/planning/restaurant-planning-dock.component';
import { RestaurantResultsComponent } from '../../shared/components/overlays/restaurant/results/restaurant-results.component';
import { resultsSummary } from '../../shared/components/overlays/restaurant/results/restaurant-results.model';
import type {
    RestaurantResultsChoice,
    RestaurantResultsData,
} from '../../shared/components/overlays/restaurant/results/restaurant-results.model';
import { RestaurantSummaryComponent } from '../../shared/components/overlays/restaurant/summary/restaurant-summary.component';
import { runSummaryOf } from '../../shared/components/overlays/restaurant/summary/restaurant-summary.model';
import type {
    RestaurantSummaryData,
    RestaurantSummaryPay,
} from '../../shared/components/overlays/restaurant/summary/restaurant-summary.model';
import { CAFE_3D } from '../../shared/config/cafe-3d.config';
import { DEFAULT_BLUEPRINT_ID } from '../../shared/config/restaurant/blueprints';
import { getDungeonById } from '../../shared/config/dungeon-registry';
import { atlasSwatch, getSwatchDef } from '../../shared/config/swatch-registry';
import { activeGamepad, padButtonPressed } from '../../shared/lib/input/gamepad-poll';
import {
    peerSpriteVariant,
    spriteVariantFor,
    type SpriteVariant,
} from '../../shared/lib/dungeon/dungeon-player/sprite-variant';
import { cellOfPos, gridOf, type KitchenSetup, type KitchenState } from '../../shared/lib/kitchen/kitchen-machine';
import { compileKitchenGrid } from '../../shared/lib/kitchen/kitchen-grid';
import type { KitchenDir } from '../../shared/lib/kitchen/kitchen-protocol';
import { kitchenRunId } from '../../shared/lib/kitchen/kitchen-protocol';
import type { KitchenRunSetup } from '../../shared/lib/kitchen/kitchen-machine';
import { checkpointOf } from '../../shared/lib/kitchen/kitchen-run';
import type { RestaurantCheckpoint } from '../../shared/lib/kitchen/kitchen-run';
import { cafeLevel, unlockedDishes } from '../../shared/lib/economy/restaurant-records';
import { checkpointEntriesOf, unlocksOfRecord } from '../../core/services/restaurant/restaurant-lobby';
import type { RestaurantStart } from '../../core/services/restaurant/restaurant-lobby';
import { runPlaylist } from '../../core/scenes/restaurant/radio/radio-track';
import { readWorkMode } from '../../core/scenes/restaurant/input/work/work-mode';
import { PmdOrbitCamera } from '../../shared/lib/three/pmd-orbit-camera';
import {
    autoThreeQuality,
    THREE_QUALITY_MODES,
    ThreeQualitySettingService,
    type ThreeQuality,
    type ThreeQualityMode,
} from '../../shared/lib/three/three-quality.service';
import { Cafe3dScene } from './cafe-3d-scene';
import { Cafe3dSessionAdapter } from './cafe-3d-session';
import type { Cafe3dFrame } from './cafe-3d-interpolation';
import { cafe3dFacingCell, cafe3dTargetCue } from './cafe-3d-cues';
import { Cafe3dWorkInput } from './cafe3d-work-input';
import { ServerClock } from '../../core/services/clock/server-clock.service';

interface ParkableLoop {
    sleep(): void;
    wake(): void;
}

@Component({
    selector: 'app-cafe-3d-view',
    standalone: true,
    imports: [
        RestaurantHudComponent,
        RestaurantPlanningDockComponent,
    ],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <div class="stage">
            <canvas
                #canvas
                tabindex="0"
                role="img"
                aria-keyshortcuts="W A S D ArrowUp ArrowLeft ArrowDown ArrowRight Space Enter Q E R C Escape"
                [attr.aria-label]="description()"
                aria-describedby="cafe3d-controls cafe3d-target cafe3d-cues"></canvas>
            <!-- These are the same DOM surfaces used by the Phaser café.
                 The renderer owns only the canvas below them; the HUD and
                 planning dock read the shared services published from the
                 same KitchenState. -->
            <app-restaurant-hud class="cafe3d-hud"></app-restaurant-hud>
            <app-restaurant-planning-dock></app-restaurant-planning-dock>
            @if (interrupted()) {
                <div class="interrupted" role="alert">
                    <p>{{ t('story.restaurant.cafe3d.interrupted') }}</p>
                    <button type="button" class="pmd-button" (click)="close()">
                        {{ t('story.restaurant.cafe3d.leave') }}
                    </button>
                </div>
            }
            <div class="stage-tools">
                <button type="button" class="pmd-button" (click)="camera.recentre()">
                    {{ t('story.restaurant.cafe3d.recentre') }}
                </button>
                <button type="button" class="pmd-button" [attr.aria-pressed]="night()" (click)="toggleNight()">
                    {{ t(night() ? 'story.restaurant.cafe3d.day' : 'story.restaurant.cafe3d.night') }}
                </button>
            </div>
            <p id="cafe3d-target" class="interaction-target" role="status" aria-live="polite">
                <span aria-hidden="true">{{ targetCue()?.prompt?.mark ?? '' }}</span>
                {{ targetDescription() }}
            </p>
        </div>

        <!-- The deck under the kitchen: movement on the left, the two verbs
             on the right, and the detail switch and the help text between.
             It scrolls on its own at 200% text rather than squeezing the
             kitchen shut. -->
        <div class="deck">
            <div class="dpad" role="group" [attr.aria-label]="t('story.restaurant.cafe3d.move')"
                aria-describedby="cafe3d-controls">
                <button type="button" class="pmd-button up" [attr.aria-label]="t('story.restaurant.cafe3d.moveUp')"
                    (pointerdown)="touchMove(1, $event)" (pointerup)="touchStop($event)" (pointercancel)="touchStop($event)"
                    (lostpointercapture)="touchStop($event)" (click)="tapMove(1)">▲</button>
                <button type="button" class="pmd-button left" [attr.aria-label]="t('story.restaurant.cafe3d.moveLeft')"
                    (pointerdown)="touchMove(7, $event)" (pointerup)="touchStop($event)" (pointercancel)="touchStop($event)"
                    (lostpointercapture)="touchStop($event)" (click)="tapMove(7)">◀</button>
                <button type="button" class="pmd-button down" [attr.aria-label]="t('story.restaurant.cafe3d.moveDown')"
                    (pointerdown)="touchMove(5, $event)" (pointerup)="touchStop($event)" (pointercancel)="touchStop($event)"
                    (lostpointercapture)="touchStop($event)" (click)="tapMove(5)">▼</button>
                <button type="button" class="pmd-button right" [attr.aria-label]="t('story.restaurant.cafe3d.moveRight')"
                    (pointerdown)="touchMove(3, $event)" (pointerup)="touchStop($event)" (pointercancel)="touchStop($event)"
                    (lostpointercapture)="touchStop($event)" (click)="tapMove(3)">▶</button>
            </div>
            <div class="deck-info">
                <div class="quality" role="group" [attr.aria-label]="t('story.restaurant.cafe3d.quality.label')"
                    aria-describedby="cafe3d-quality-hint">
                    <span class="quality-label" aria-hidden="true">{{ t('story.restaurant.cafe3d.quality.label') }}</span>
                    @for (mode of qualityModes; track mode) {
                        <button type="button" class="pmd-button" [attr.aria-pressed]="qualityService.mode() === mode"
                            (click)="qualityService.setMode(mode)">
                            {{ t(qualityLabelKeys[mode]) }}
                        </button>
                    }
                </div>
                <p id="cafe3d-quality-hint" class="hint">{{ qualityHint() }}</p>
                <p id="cafe3d-controls" class="hint">{{ t('story.restaurant.cafe3d.controls') }}</p>
                <p id="cafe3d-cues" class="hint scene-cues">{{ sceneCue() }}</p>
                <p class="status" role="status" aria-live="polite">{{ announcement() }}</p>
            </div>
            <div class="verbs">
                <button type="button" class="pmd-button work" aria-describedby="cafe3d-controls"
                    (pointerdown)="touchWorkDown($event)" (pointerup)="touchWorkStop($event)"
                    (pointercancel)="touchWorkStop($event)" (lostpointercapture)="touchWorkStop($event)"
                    (click)="tapWork($event)">
                    {{ t('story.restaurant.cafe3d.work') }}
                </button>
                <button type="button" class="pmd-button interact" aria-describedby="cafe3d-controls" (click)="interact()">
                    {{ t('story.restaurant.cafe3d.interact') }}
                </button>
            </div>
        </div>
    `,
    styles: [`
        /* Mounted in Cafe3dOverlayComponent, inside the full-view chrome:
           screen space at the pane's zoom, so px lengths read as they did in
           the dialog and every touch floor is divided by that zoom. The
           kitchen takes whatever the deck leaves. */
        :host { display: flex; flex-direction: column; min-width: 0; min-height: 0; }
        .hint, .status { margin: calc(4px * var(--ui-dialog-zoom-inv, 0.3333)) 0 0; font-size: calc(10px * var(--ui-font-scale, 1)); line-height: 1.35; }
        .stage { position: relative; flex: 1 1 auto; min-height: calc(132px * var(--ui-dialog-zoom-inv, 0.3333)); background: #101722; overflow: hidden; }
        canvas { display: block; width: 100%; height: 100%; touch-action: none; outline-offset: -2px; }
        canvas:focus-visible { outline: 2px solid var(--pmd-gold, #ffd54a); }
        /* RestaurantHudComponent is authored in the game's design space. The
           full view is screen space and already zoomed, so give the shared
           HUD its design-sized box and undo that zoom exactly once. */
        .cafe3d-hud {
            position: absolute;
            inset: 0;
            z-index: 1;
            width: calc(100% / var(--ui-dialog-zoom-inv, 0.3333));
            height: calc(100% / var(--ui-dialog-zoom-inv, 0.3333));
            --ui-box-h: calc(100% / var(--ui-dialog-zoom-inv, 0.3333));
            transform: scale(var(--ui-dialog-zoom-inv, 0.3333));
            transform-origin: top left;
        }
        .stage-tools { position: absolute; top: calc(8px * var(--ui-dialog-zoom-inv, 0.3333)); right: calc(8px * var(--ui-dialog-zoom-inv, 0.3333)); z-index: 3; display: flex; flex-wrap: wrap; justify-content: flex-end; gap: calc(6px * var(--ui-dialog-zoom-inv, 0.3333)); max-width: calc(100% - 12px); }
        .stage-tools .pmd-button { min-width: calc(44px * var(--ui-dialog-zoom-inv, 0.3333)); min-height: calc(44px * var(--ui-dialog-zoom-inv, 0.3333)); padding: calc(4px * var(--ui-dialog-zoom-inv, 0.3333)) calc(10px * var(--ui-dialog-zoom-inv, 0.3333)); background: #101722; border: 2px solid #fff; line-height: 1.35; }
        .interaction-target { position: absolute; left: calc(8px * var(--ui-dialog-zoom-inv, 0.3333)); right: calc(8px * var(--ui-dialog-zoom-inv, 0.3333)); bottom: calc(8px * var(--ui-dialog-zoom-inv, 0.3333)); z-index: 2; margin: 0; padding: calc(5px * var(--ui-dialog-zoom-inv, 0.3333)) calc(8px * var(--ui-dialog-zoom-inv, 0.3333)); color: #fff; background: #101722; border: 2px solid #fff; text-align: center; line-height: 1.35; pointer-events: none; }
        .interaction-target span { color: var(--pmd-gold, #ffd54a); font-weight: bold; }
        .interrupted { position: absolute; inset: 0; z-index: 4; display: grid; place-content: center; text-align: center; background: #17130f; }
        .interrupted .pmd-button { min-height: calc(44px * var(--ui-dialog-zoom-inv, 0.3333)); }
        .deck { flex: 0 1 auto; max-height: 45%; overflow-y: auto; display: flex; flex-wrap: wrap; justify-content: center; align-items: center; gap: calc(12px * var(--ui-dialog-zoom-inv, 0.3333)); padding: calc(6px * var(--ui-dialog-zoom-inv, 0.3333)) calc(8px * var(--ui-dialog-zoom-inv, 0.3333)); background: var(--hud-panel-bg, rgba(0, 0, 0, 0.8)); border-top: 1px solid rgba(255, 255, 255, 0.5); }
        /* The deck's rule line (UI audit 2026-09-11 #6). It used to read
           var(--pmd-menu-border), which is a border-IMAGE value (url(...) 8):
           inside a border shorthand the declaration is invalid at
           computed-value time, so the line vanished once the CDN asset
           loaded. Not var(--hud-panel-border) either: its white at 0.28
           alpha is only about 2.3:1 over --hud-panel-bg, under the 3:1 a
           visible boundary needs (WCAG 1.4.11). White at 0.5 alpha is 4.4:1
           or better over that panel whatever the stage behind it shows. */
        .deck-info { flex: 1 1 calc(220px * var(--ui-dialog-zoom-inv, 0.3333)); min-width: 0; }
        .verbs { display: flex; flex-wrap: wrap; justify-content: center; gap: calc(8px * var(--ui-dialog-zoom-inv, 0.3333)); }
        .quality { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: calc(6px * var(--ui-dialog-zoom-inv, 0.3333)); }
        .quality-label { margin-inline-end: calc(4px * var(--ui-dialog-zoom-inv, 0.3333)); }
        .quality .pmd-button { min-height: calc(44px * var(--ui-dialog-zoom-inv, 0.3333)); padding: calc(6px * var(--ui-dialog-zoom-inv, 0.3333)) calc(12px * var(--ui-dialog-zoom-inv, 0.3333)); line-height: 1.35; }
        .dpad { display: grid; grid-template: repeat(3, calc(44px * var(--ui-dialog-zoom-inv, 0.3333))) / repeat(3, calc(44px * var(--ui-dialog-zoom-inv, 0.3333))); gap: calc(3px * var(--ui-dialog-zoom-inv, 0.3333)); }
        .dpad button { min-width: calc(44px * var(--ui-dialog-zoom-inv, 0.3333)); min-height: calc(44px * var(--ui-dialog-zoom-inv, 0.3333)); padding: 0; }
        .up { grid-area: 1 / 2; } .left { grid-area: 2 / 1; } .down { grid-area: 3 / 2; } .right { grid-area: 2 / 3; }
        .work, .interact { min-height: calc(48px * var(--ui-dialog-zoom-inv, 0.3333)); min-width: calc(90px * var(--ui-dialog-zoom-inv, 0.3333)); }
        .hint, .status { text-align: center; }
        .status { min-height: 1.35em; color: var(--pmd-gold, #ffd54a); }
    `],
})
export class Cafe3dViewComponent {
    /** Leave the café: the overlay takes the surface down (`Cafe3dOverlayService.close`). */
    readonly leave = output<void>();
    /** The surface's panels — lobby, day card, results, summary, pause, settings, yes/no. */
    private readonly panels = inject(FullViewPanels);
    private readonly assets = inject(AssetService);
    private readonly lobby = inject(RestaurantLobbyService);
    private readonly records = inject(RestaurantRecordsService);
    private readonly serverClock = inject(ServerClock);
    private readonly planning = inject(RestaurantPlanningService);
    private readonly hud = inject(RestaurantHudStore);
    private readonly party = inject(PartySessionService);
    private readonly restaurant = inject(RestaurantSessionService);
    private readonly save = inject(SaveService);
    private readonly scenes = inject(SceneService);
    private readonly audio = inject(AudioSettingsService);
    private readonly ui = inject(UiSettingsService);
    protected readonly qualityService = inject(ThreeQualitySettingService);
    private readonly dialogs = inject(DialogService);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly trans = inject(TranslationService);
    private readonly injector = inject(Injector);
    private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');

    readonly camera = new PmdOrbitCamera({ reducedMotion: this.ui.reduceMotion() });
    protected readonly night = signal(false);
    protected readonly interrupted = signal(false);
    protected readonly announcement = signal('');
    protected readonly qualityModes = THREE_QUALITY_MODES;
    protected readonly qualityLabelKeys: Record<ThreeQualityMode, string> = {
        auto: 'story.restaurant.cafe3d.quality.auto',
        full: 'story.restaurant.cafe3d.quality.full',
        light: 'story.restaurant.cafe3d.quality.light',
    };
    private readonly state = signal<KitchenState | null>(null);
    /** The leader's coat, for our own chef (`chefCoat`). */
    private leaderVariant: SpriteVariant = {};
    private readonly workMode = readWorkMode();
    protected readonly targetCue = computed(() => {
        const state = this.state();
        if (!state || (state.phase !== 'service' && state.phase !== 'lastOrders')) return null;
        const grid = gridOf(state);
        const target = cafe3dFacingCell(state, grid);
        return cafe3dTargetCue(state, grid, target, this.workMode);
    });
    protected readonly description = computed(() => {
        const chef = this.state()?.chefs[0];
        const held = !chef || chef.held === -1
            ? this.t('story.restaurant.cafe3d.handsEmpty')
            : this.t('story.restaurant.cafe3d.holdingIngredient');
        const light = this.t(this.night() ? 'story.restaurant.cafe3d.sceneNight' : 'story.restaurant.cafe3d.sceneDay');
        return `${light} ${held} ${this.targetDescription()} ${this.sceneCue()}`;
    });
    protected readonly targetDescription = computed(() => {
        const cue = this.targetCue();
        if (!cue) return this.t('story.restaurant.cafe3d.target.floor');
        if (!cue.station) return this.t('story.restaurant.cafe3d.target.floor');
        const station = cue.station.nameKey === 'story.restaurant.station.stoveOf'
            ? this.t(cue.station.nameKey, {
                vessel: cue.station.params?.['vessel']
                    ? this.t(cue.station.params['vessel'])
                    : this.t('story.restaurant.station.tag.stove'),
            })
            : this.t(cue.station.nameKey, cue.station.params ? { ...cue.station.params } : undefined);
        if (!cue.prompt) return this.t('story.restaurant.cafe3d.target.stationIdle', { station });
        const prompt = cue.prompt;
        const progress = prompt.notches
            ? ` ${this.t('story.restaurant.cafe3d.target.progress', prompt.notches)}`
            : '';
        if (prompt.verb) {
            const verb = prompt.verb === 'work'
                ? this.t('story.restaurant.a11y.assists.work')
                : this.t('story.restaurant.cafe3d.interact');
            if (prompt.word) {
                return this.t('story.restaurant.cafe3d.target.stationAction', {
                    station,
                    verb,
                    detail: this.t(`story.restaurant.prompt.${prompt.word}`),
                }) + progress;
            }
            return this.t('story.restaurant.cafe3d.target.station', { station, action: verb }) + progress;
        }
        const stateWord = prompt.word ?? (prompt.mark === '↑↓' ? 'workInProgress' : null);
        if (!stateWord) return this.t('story.restaurant.cafe3d.target.stationIdle', { station });
        return this.t('story.restaurant.cafe3d.target.stationState', {
            station,
            state: stateWord === 'workInProgress'
                ? this.t('story.restaurant.cafe3d.target.workInProgress')
                : this.t(`story.restaurant.prompt.${stateWord}`),
        }) + progress;
    });
    protected readonly sceneCue = computed(() => {
        const state = this.state();
        if (!state) return this.t('story.restaurant.cafe3d.cue.none');
        const chef = state.chefs[0];
        if (chef?.work >= 0) {
            const grid = gridOf(state);
            const stationIndex = grid.stationAt[chef.work] ?? -1;
            const station = stationIndex >= 0 ? grid.stations[stationIndex] : undefined;
            if (station) return this.t('story.restaurant.cafe3d.cue.work', { station: this.t(`story.restaurant.station.${station.kind}`) });
        }
        const urgent = state.customers.filter(group => group.phase === 'waiting' || group.phase === 'ordered').length;
        return urgent > 0
            ? this.t('story.restaurant.cafe3d.cue.customers', { count: urgent })
            : this.t('story.restaurant.cafe3d.cue.none');
    });
    private readonly quality = computed<ThreeQuality>(() => {
        const mode = this.qualityService.mode();
        return mode === 'auto' ? (this.qualityService.autoPicked() ?? 'full') : mode;
    });
    protected readonly qualityHint = computed(() => {
        const hint = this.t('story.restaurant.cafe3d.quality.hint');
        const picked = this.qualityService.mode() === 'auto' ? this.qualityService.autoPicked() : null;
        return picked
            ? `${hint} ${this.t('story.restaurant.cafe3d.quality.autoPicked', { mode: this.t(this.qualityLabelKeys[picked]) })}`
            : hint;
    });

    private scene: Cafe3dScene | null = null;
    private publishedUiState: KitchenState | null = null;
    private readonly kitchen = new Cafe3dSessionAdapter(this.restaurant);
    private readonly workInput = new Cafe3dWorkInput(this.workMode);
    private parkedLoop: ParkableLoop | null = null;
    private lobbyRef: FullViewPanelRef | null = null;
    private dayCardRef: FullViewPanelRef | null = null;
    private detachPlanning: (() => void) | null = null;
    private initialSetup: KitchenSetup | null = null;
    private savedCheckpoint: RestaurantCheckpoint | null = null;
    private checkpointWrite: { key: string; promise: Promise<void> } | null = null;
    private startPalette = 'tiny-woods';
    private serviceKey = '';
    private soloService = false;
    private settledKey: string | null = null;
    private dayCardKey: string | null = null;
    private leaveAfterPlanning = false;
    private pauseBusy = false;
    private move: KitchenDir = 0;
    private touchDirection: KitchenDir = 0;
    private padAWas = false;
    private padStartWas = false;
    private ownsSession = false;
    private destroyed = false;
    private left = false;
    private autoQualityTimer: ReturnType<typeof setTimeout> | null = null;
    private autoMeasuring = false;

    constructor() {
        this.camera.setWrangling(true); // left stick / WASD drive the chef; right stick / drag orbit.
        const destroyRef = inject(DestroyRef);
        let unbind = (): void => undefined;
        let observer: ResizeObserver | null = null;
        let uninstallProbe = (): void => undefined;

        effect(() => {
            const quality = this.quality();
            this.scene?.setQuality(quality);
        });
        effect(() => {
            const reducedMotion = this.ui.reduceMotion();
            this.camera.setReducedMotion(reducedMotion);
            this.scene?.setReducedMotion(reducedMotion);
        });
        effect(() => {
            if (this.qualityService.mode() === 'auto' && this.qualityService.autoPicked() === null) {
                untracked(() => this.measureAuto());
            }
        });
        // A modal panel (the lobby, the day card, the results, the pause)
        // has gone: back to the kitchen, ready to cook — which is where the
        // CDK dialogs these used to be handed focus back to.
        effect(() => {
            if (this.panels.blocking()) return;
            untracked(() => this.focusKitchen());
        });

        afterNextRender(() => {
            const canvas = this.canvas().nativeElement;
            unbind = this.bindInput(canvas);
            void this.mount(canvas, () => {
                observer = new ResizeObserver(() => this.fit(canvas));
                observer.observe(canvas);
            }).then(() => {
                if (this.destroyed || !this.scene) return;
                uninstallProbe = this.installProbe();
                this.focusKitchen();
            });
        });

        destroyRef.onDestroy(() => {
            this.destroyed = true;
            unbind();
            observer?.disconnect();
            if (this.autoQualityTimer !== null) clearTimeout(this.autoQualityTimer);
            this.autoQualityTimer = null;
            uninstallProbe();
            this.lobbyRef?.close();
            this.dayCardRef?.close();
            this.detachPlanning?.();
            this.detachPlanning = null;
            this.planning.clear();
            this.hud.clear();
            this.records.showRunSign(undefined);
            this.scene?.dispose();
            this.scene = null;
            if (this.ownsSession) {
                this.restaurant.stop();
                this.ownsSession = false;
            }
            this.wakePhaser();
        });
    }

    protected close(): void {
        if (this.left) return;
        this.left = true;
        this.leave.emit();
    }

    /**
     * Put focus on the kitchen canvas once the surface has settled — after
     * the next render, because a panel that has just closed leaves the
     * kitchen `inert` until change detection lifts it, and focus() on an
     * inert canvas does nothing. Only when focus is resting (on the page,
     * on a dialog's own container, or nowhere): a control the player moved
     * to keeps it.
     */
    private focusKitchen(): void {
        if (!this.scene || this.destroyed) return;
        afterNextRender(
            () => {
                if (!this.scene || this.destroyed || this.panels.blocking()) return;
                const canvas = this.canvas().nativeElement;
                const active = canvas.ownerDocument.activeElement as HTMLElement | null;
                const resting = !active || !active.isConnected || active === canvas.ownerDocument.body ||
                    active.getAttribute('role') === 'dialog';
                if (resting) canvas.focus();
            },
            { injector: this.injector },
        );
    }

    protected toggleNight(): void {
        this.night.update(on => !on);
        this.scene?.setNight(this.night());
    }

    protected touchMove(direction: KitchenDir, event: PointerEvent): void {
        event.preventDefault();
        this.touchDirection = direction;
        (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
    }

    protected touchStop(event: PointerEvent): void {
        event.preventDefault();
        this.touchDirection = 0;
    }

    protected touchWorkDown(event: PointerEvent): void {
        event.preventDefault();
        this.workInput.press('touch');
        (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
    }

    protected touchWorkStop(event: PointerEvent): void {
        event.preventDefault();
        this.workInput.release('touch');
    }

    /** Keyboard and screen-reader activation of the native Work button. */
    protected tapWork(event: MouseEvent): void {
        if (event.detail === 0) this.workInput.tap('touch');
    }

    /** A native button click is the keyboard and screen-reader movement path. */
    protected tapMove(direction: KitchenDir): void {
        this.move = direction;
        this.kitchen.move(direction);
    }

    protected interact(): void {
        const state = this.state();
        const chef = state?.chefs[0];
        if (!chef) return;
        this.workInput.releaseAll();
        this.submitWorkInput(state, performance.now(), true);
        this.kitchen.interact(facedKitchenCell(state));
    }

    protected t(key: string, params?: Readonly<Record<string, string | number>>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }

    private async loadChef(): Promise<void> {
        try {
            const leader = await this.save.getLeader();
            if (!leader) return;
            this.leaderVariant = spriteVariantFor(leader);
            await this.scene?.showChef(String(leader.dexNo));
        } catch (error) {
            console.error('[Cafe3D] leader could not be read', error);
        }
    }

    /**
     * A chef's coat: ours off the roster, a teammate's off their presence —
     * town rules both ways, so shiny and never mega (`MegaRule`).
     */
    private chefCoat(peer: string): SpriteVariant {
        if (peer === this.party.selfId) return this.leaderVariant;
        const presence = this.party.peers().find(p => p.peerId === peer);
        return presence ? peerSpriteVariant(presence, 'town') : {};
    }

    /**
     * Once per animation frame: the two ticks to draw between
     * (`Cafe3dFrame`), and the DOM surfaces published from the newer one.
     */
    private advance(): Cafe3dFrame {
        const frame = this.kitchen.frame();
        if (!frame) throw new Error('Café 3D rendered without a kitchen session');
        const next = frame.state;
        const before = this.state();
        this.state.set(next);
        this.publishRestaurantUi(next);
        this.followPhase(next);
        const wasHeld = before?.chefs[0]?.held ?? -1;
        const nowHeld = next.chefs[0]?.held ?? -1;
        if (nowHeld !== wasHeld) {
            this.announcement.set(this.t(nowHeld < 0 ? 'story.restaurant.cafe3d.putDown' : 'story.restaurant.cafe3d.pickedUp'));
        }
        return frame;
    }

    /** The shared DOM surfaces consume this projection in both renderers. */
    private publishRestaurantUi(state: KitchenState): void {
        if (this.publishedUiState === state) return;
        this.publishedUiState = state;
        this.records.showRunSign(state.run ? (state.run.sign ?? null) : undefined);
        const stats = this.restaurant.stats();
        const names: Record<string, string> = {};
        for (const peer of this.party.peers()) names[peer.peerId] = peer.name;
        const self = this.restaurant.me;
        const host = state.chefs.findIndex(chef => chef.peer === this.restaurant.hostId);
        this.hud.publish({
            state,
            self,
            tables: gridOf(state).tables,
            names,
            host,
            watching: self < 0 ? 'spectator' : state.chefs[self]?.parked ? 'parked' : undefined,
            sync: this.soloService || !stats
                ? undefined
                : { trouble: stats.syncTrouble, desyncs: stats.desyncs, rttMs: stats.rttMs },
        });

        if (state.phase === 'planning' && state.run?.status === 'on') {
            this.planning.publish({
                state,
                host: this.restaurant.isHost,
                cafeLevel: cafeLevel(this.records.record().xp),
            });
            const alreadySaved = this.savedCheckpoint?.runId === state.run.id && this.savedCheckpoint.day === state.run.day;
            if (this.leaveAfterPlanning) {
                this.leaveAfterPlanning = false;
                void this.persistPlanningCheckpoint(state, true).then(() => {
                    if (!this.destroyed) this.close();
                });
            } else if (this.restaurant.me >= 0 && !alreadySaved) {
                void this.persistPlanningCheckpoint(state);
            }
        } else if (this.planning.state()) {
            this.planning.clear();
        }
    }

    /** Open the same day card and settle path used by the Phaser café. */
    private followPhase(state: KitchenState): void {
        if (state.phase !== 'countdown') {
            this.dayCardRef?.close();
            this.dayCardRef = null;
        } else if (state.run) {
            const key = `${state.run.id}:${state.run.day}`;
            if (this.dayCardKey !== key) {
                this.dayCardKey = key;
                const card = dayCardOf(state);
                if (card) void this.showDayCard(card);
            }
        }

        if (state.phase === 'over') {
            const key = state.run ? `retired:${state.run.id}` : this.serviceKey;
            if (this.settledKey === key) return;
            this.settledKey = key;
            if (state.run?.status === 'retired' && this.restaurant.me >= 0) {
                void this.showRetiredRun(state);
            } else {
                this.close();
            }
            return;
        }

        if (state.phase !== 'ended') return;
        const key = state.run ? `${state.run.id}:${state.run.day}` : this.serviceKey;
        if (this.settledKey === key) return;
        this.settledKey = key;
        void this.showResults(state);
    }

    private async showDayCard(card: NonNullable<ReturnType<typeof dayCardOf>>): Promise<void> {
        if (this.destroyed || this.dayCardRef) return;
        if (this.soloService) this.restaurant.setPaused(true);
        const ref = this.panels.open<RestaurantDayCardComponent, DayCardDialogData>(RestaurantDayCardComponent, {
            data: { ...card, party: !this.soloService },
        });
        this.dayCardRef = ref;
        await firstValueFrom(ref.closed);
        if (this.dayCardRef === ref) this.dayCardRef = null;
        if (!this.destroyed && this.soloService && this.restaurant.active) this.restaurant.setPaused(false);
    }

    private async showResults(state: KitchenState): Promise<void> {
        if (this.destroyed) return;
        // A spectator has no local payout or result dialog. Live runs still
        // need this view through planning; a terminal day returns them to the
        // room they entered from, just like the Phaser renderer.
        if (this.restaurant.me < 0) {
            if (state.run?.status !== 'on') this.close();
            return;
        }
        let payout;
        try {
            payout = await this.records.settle(state, this.serviceKey);
        } catch (error) {
            console.error('[Cafe3D] settling the café day failed', error);
            payout = {
                share: 0,
                capped: 0,
                fresh: false,
                paid: 0,
                bank: null,
                run: null,
                stale: 0,
                starItem: null,
                levelBefore: 0,
                levelAfter: 0,
                newBest: false,
            };
        }
        if (this.destroyed || !this.restaurant.active) return;
        const data: RestaurantResultsData = {
            mode: state.run ? 'run' : 'service',
            summary: resultsSummary(state, gridOf(state).blueprint.nameKey),
            payout,
            host: this.restaurant.isHost,
        };
        const ref = this.panels.open<RestaurantResultsComponent, RestaurantResultsData>(RestaurantResultsComponent, {
            data,
            disableClose: true,
        });
        const choice = ((await firstValueFrom(ref.closed)) as RestaurantResultsChoice | undefined) ?? 'continue';
        if (this.destroyed || !this.restaurant.active) return;
        if (state.run?.status === 'on') {
            this.leaveAfterPlanning = choice === 'leave';
            this.restaurant.host({ kind: 'next' });
            return;
        }
        if (state.run && (state.run.status === 'lost' || state.run.status === 'complete')) {
            await this.showRunSummary(state, {
                pay: payout.run?.pay ?? 0,
                banked: payout.run?.banked ?? 0,
                mult: payout.run?.mult ?? 1,
                newBestRun: payout.run?.newBestRun ?? false,
            });
        }
        // A one-day service, or a run that reached its terminal result, has no
        // further 3D room phase to render. Closing returns to the second door.
        this.close();
    }

    private async showRetiredRun(state: KitchenState): Promise<void> {
        let payout: RestaurantSummaryPay = { pay: 0, banked: 0, mult: 1, newBestRun: false };
        try {
            const retired = await this.records.settleRetired(state);
            payout = {
                pay: retired.pay,
                banked: retired.banked,
                mult: retired.mult,
                newBestRun: retired.newBestRun,
            };
        } catch (error) {
            console.error('[Cafe3D] settling the retired café run failed', error);
        }
        if (this.destroyed || !this.restaurant.active) return;
        await this.showRunSummary(state, payout);
        if (!this.destroyed) this.close();
    }

    private async showRunSummary(state: KitchenState, pay: RestaurantSummaryPay): Promise<void> {
        const run = state.run;
        if (!run) return;
        const data = runSummaryOf(
            state,
            pay,
            this.records.runNotesFor(run.id),
            this.records.record(),
            this.serverClock.gameDay(),
        );
        if (!data) return;
        const ref = this.panels.open<RestaurantSummaryComponent, RestaurantSummaryData>(RestaurantSummaryComponent, {
            data,
            disableClose: true,
        });
        await firstValueFrom(ref.closed);
    }

    /** The solo pause menu is on offer: a solo service, not already paused, doors still open. */
    private canPause(): boolean {
        const state = this.state();
        return !this.pauseBusy && !!state && this.soloService && state.phase !== 'ended' && state.phase !== 'over';
    }

    private async openPause(): Promise<void> {
        if (!this.canPause()) return;
        this.pauseBusy = true;
        this.restaurant.setPaused(true);
        try {
            for (;;) {
                const current = this.state();
                if (!current) return;
                const savedDay = current.run && this.savedCheckpoint?.runId === current.run.id
                    ? this.savedCheckpoint.day
                    : null;
                const pauseData = pauseDataOf(current, savedDay);
                const data = this.initialSetup ? pauseData : { ...pauseData, canRestart: false };
                const ref = this.panels.open<RestaurantPauseComponent, RestaurantPauseData>(RestaurantPauseComponent, { data });
                const choice = ((await firstValueFrom(ref.closed)) as RestaurantPauseChoice | undefined) ?? 'resume';
                if (this.destroyed || !this.restaurant.active) return;
                if (choice === 'resume') return;
                if (choice === 'settings') {
                    const settings = this.panels.open(AudioSettingsDialogComponent);
                    await firstValueFrom(settings.closed);
                    continue;
                }
                const ask = pauseConfirmOf(choice, data);
                const yes = await this.panels.confirm({
                    title: this.t(ask.titleKey),
                    body: this.t(ask.bodyKey, ask.params),
                    confirmLabel: this.t(ask.confirmKey),
                    cancelLabel: this.t('story.restaurant.pause.no'),
                    defaultTo: 'cancel',
                });
                if (!yes) continue;
                if (choice === 'restart') {
                    this.restartService();
                } else if (current.phase === 'planning' && current.run?.status === 'on') {
                    await this.persistPlanningCheckpoint(current, true);
                    this.close();
                } else {
                    this.close();
                }
                return;
            }
        } finally {
            this.pauseBusy = false;
            if (!this.destroyed && this.restaurant.active) this.restaurant.setPaused(false);
        }
    }

    private restartService(): void {
        if (!this.initialSetup) return;
        const setup = this.savedCheckpoint
            ? { ...this.initialSetup, resume: this.savedCheckpoint }
            : this.initialSetup;
        this.restaurant.stop();
        this.settledKey = null;
        this.dayCardKey = null;
        this.restaurant.start(setup, { solo: true });
        this.publishRestaurantUi(this.restaurant.current()!);
        if (this.savedCheckpoint && this.restaurant.current()?.phase === 'planning') {
            this.restaurant.host({
                kind: 'open',
                roster: setup.chefs.map(chef => ({ ...chef })),
            });
        }
    }

    private persistPlanningCheckpoint(state: KitchenState, force = false): Promise<void> {
        const run = state.run;
        if (!run || state.phase !== 'planning' || run.status !== 'on' || this.restaurant.me < 0) {
            return Promise.resolve();
        }
        const key = `${run.id}:${run.day}`;
        if (!force && this.savedCheckpoint?.runId === run.id && this.savedCheckpoint.day === run.day) {
            return this.checkpointWrite?.key === key ? this.checkpointWrite.promise : Promise.resolve();
        }
        const checkpoint = checkpointOf(state, this.checkpointMeta());
        if (!checkpoint) return Promise.resolve();
        this.savedCheckpoint = checkpoint;
        const promise = this.records.saveCheckpoint(checkpoint).catch(error => {
            console.error('[Cafe3D] saving the café checkpoint failed', error);
        });
        this.checkpointWrite = { key, promise };
        return promise;
    }

    private checkpointMeta(): { savedAt: number; palette: { tileset: string; variant: string }; names: Record<string, string> } {
        const dungeon = getDungeonById(this.startPalette);
        const swatch = dungeon
            ? atlasSwatch(getSwatchDef(`swatch_wall_${dungeon.tileset.toLowerCase()}`)?.art)
            : undefined;
        const names: Record<string, string> = {};
        for (const peer of this.party.peers()) names[peer.peerId] = peer.name;
        names[this.party.selfId] = this.t('story.restaurant.hud.you');
        return {
            savedAt: Date.now(),
            palette: swatch ?? { tileset: dungeon?.tileset ?? 'tiny-woods', variant: '0' },
            names,
        };
    }

    private cameraFrame(dtSec: number) {
        const pad = this.dialogs.drivesInput(this.host.nativeElement) ? activeGamepad() : null;
        const pose = this.camera.step(dtSec, pad);
        const pull = this.camera.pull();
        const direction = this.touchDirection || directionFor(pull.x, pull.y);
        if (direction !== this.move) {
            this.move = direction;
            this.kitchen.move(direction);
        }
        const state = this.state();
        const x = padButtonPressed(pad, LibGamepadButton.X);
        this.workInput.setHeld('gamepad', x);
        if (state) this.submitWorkInput(state, performance.now());
        const a = padButtonPressed(pad, LibGamepadButton.A);
        if (a && !this.padAWas) this.interact();
        const start = padButtonPressed(pad, LibGamepadButton.START);
        if (start && !this.padStartWas) void this.openPause();
        this.padStartWas = start;
        this.padAWas = a;
        return pose;
    }

    private submitWorkInput(state: KitchenState, nowMs: number, interacted = false): void {
        const grid = gridOf(state);
        const target = cafe3dFacingCell(state, grid);
        for (const intent of this.workInput.step(state, grid, target, nowMs, interacted)) {
            this.kitchen.submit(intent);
        }
    }

    private bindInput(canvas: HTMLCanvasElement): () => void {
        const win = canvas.ownerDocument.defaultView ?? window;
        const down = (event: PointerEvent) => {
            if (event.pointerType === 'mouse' && event.button !== 0) return;
            canvas.setPointerCapture?.(event.pointerId);
            this.camera.pointerDown(event.pointerId, event.clientX, event.clientY);
        };
        const move = (event: PointerEvent) => this.camera.pointerMove(event.pointerId, event.clientX, event.clientY);
        const up = (event: PointerEvent) => this.camera.pointerUp(event.pointerId);
        const wheel = (event: WheelEvent) => {
            event.preventDefault();
            this.camera.wheel(event.deltaY);
        };
        const keydown = (event: KeyboardEvent) => {
            if (event.target !== canvas || event.repeat || event.isComposing) return;
            if (event.key === 'Escape') {
                // The solo pause; anywhere it is not on offer (a party, the
                // doors shut) Escape falls through to the surface: leave.
                if (!this.canPause()) return;
                event.preventDefault();
                event.stopPropagation();
                void this.openPause();
                return;
            }
            if (isCafe3dWorkKey(event.key)) {
                event.preventDefault();
                event.stopPropagation();
                this.workInput.press('keyboard');
                return;
            }
            if (isCafe3dInteractKey(event.key)) {
                event.preventDefault();
                event.stopPropagation();
                this.interact();
                return;
            }
            if (!this.camera.keyDown(event.key)) return;
            event.preventDefault();
            event.stopPropagation();
        };
        const keyup = (event: KeyboardEvent) => {
            this.camera.keyUp(event.key);
            if (isCafe3dWorkKey(event.key)) this.workInput.release('keyboard');
        };
        const release = () => {
            this.camera.releaseKeys();
            this.workInput.releaseAll();
        };
        canvas.addEventListener('pointerdown', down);
        canvas.addEventListener('pointermove', move);
        canvas.addEventListener('pointerup', up);
        canvas.addEventListener('pointercancel', up);
        canvas.addEventListener('wheel', wheel, { passive: false });
        canvas.addEventListener('blur', release);
        win.addEventListener('keydown', keydown, true);
        win.addEventListener('keyup', keyup, true);
        win.addEventListener('blur', release);
        return () => {
            canvas.removeEventListener('pointerdown', down);
            canvas.removeEventListener('pointermove', move);
            canvas.removeEventListener('pointerup', up);
            canvas.removeEventListener('pointercancel', up);
            canvas.removeEventListener('wheel', wheel);
            canvas.removeEventListener('blur', release);
            win.removeEventListener('keydown', keydown, true);
            win.removeEventListener('keyup', keyup, true);
            win.removeEventListener('blur', release);
        };
    }

    private installProbe(): () => void {
        const api = (window as unknown as { __pmdTestApi?: Record<string, unknown> }).__pmdTestApi;
        if (!api) return () => undefined;
        const probe = {
            state: () => {
                const state = this.state();
                if (!state) return null;
                const grid = compileKitchenGrid(state.blueprintId, state.appliances, state.menu, state.layout);
                const chef = state.chefs[0];
                return {
                    frames: this.scene?.frameCount() ?? 0,
                    tick: state.tick,
                    x: chef?.x ?? -1,
                    y: chef?.y ?? -1,
                    face: chef?.face ?? 0,
                    cell: chef ? cellOfPos(grid, chef.x, chef.y) : -1,
                    held: chef?.held ?? -1,
                    night: this.night(),
                    quality: this.scene?.currentQuality ?? this.quality(),
                };
            },
            bench: (ms = 5_000) => this.scene?.bench(ms) ?? Promise.resolve(null),
            view: (azimuth: number, night: boolean) => {
                this.camera.goal.az = Number.isFinite(azimuth) ? azimuth : this.camera.goal.az;
                this.night.set(night === true);
                this.scene?.setNight(this.night());
            },
        };
        api['cafe3d'] = probe;
        return () => { if (api['cafe3d'] === probe) delete api['cafe3d']; };
    }

    private interrupt(): void {
        if (this.autoQualityTimer !== null) clearTimeout(this.autoQualityTimer);
        this.autoQualityTimer = null;
        this.autoMeasuring = false;
        this.scene?.dispose();
        this.scene = null;
        this.interrupted.set(true);
        this.planning.clear();
        this.hud.clear();
        if (this.ownsSession) {
            this.restaurant.stop();
            this.ownsSession = false;
        }
        this.wakePhaser();
    }

    private async mount(canvas: HTMLCanvasElement, onMounted: () => void): Promise<void> {
        let state: KitchenState | null;
        try {
            state = await this.attachSession();
        } catch (error) {
            console.error('[Cafe3D] restaurant session could not start', error);
            this.interrupt();
            return;
        }
        if (this.destroyed) return;
        if (!state) {
            this.close();
            return;
        }
        this.publishRestaurantUi(state);
        try {
            this.scene = new Cafe3dScene(canvas, state, {
                resolveAssetUrl: rel => this.assets.getAssetUrl(rel),
                camera: { step: dt => this.cameraFrame(dt) },
                onFrame: () => this.advance(),
                onContextLost: () => this.interrupt(),
                onSound: (cue, pan) => this.playSound(cue.key, cue.volume, pan),
                reducedMotion: this.ui.reduceMotion(),
                coatFor: peer => this.chefCoat(peer),
            });
        } catch (error) {
            console.error('[Cafe3D] renderer could not start', error);
            this.interrupt();
            return;
        }
        this.scene.setQuality(this.quality());
        this.parkPhaser();
        this.fit(canvas);
        onMounted();
        this.scene.start();
        this.measureAuto();
        // The probe is installed after the session is mounted so it never
        // reports a private pre-session state.
        void this.loadChef();
    }

    /** Auto measures the Full renderer once per session before stepping down. */
    private measureAuto(): void {
        if (!this.scene || this.autoMeasuring || this.qualityService.mode() !== 'auto' || this.qualityService.autoPicked() !== null) return;
        this.autoMeasuring = true;
        const { warmupMs, sampleMs } = CAFE_3D.autoQuality;
        this.autoQualityTimer = setTimeout(() => {
            this.autoQualityTimer = null;
            const scene = this.scene;
            if (!scene || this.destroyed || this.qualityService.mode() !== 'auto' || this.qualityService.autoPicked() !== null) {
                this.autoMeasuring = false;
                return;
            }
            void scene.bench(sampleMs).then(bench => {
                this.autoMeasuring = false;
                if (bench && this.qualityService.mode() === 'auto') {
                    this.qualityService.recordAuto(autoThreeQuality(bench, CAFE_3D.autoQuality.minFps));
                }
            });
        }, warmupMs);
    }

    private async attachSession(): Promise<KitchenState | null> {
        if (this.restaurant.active) {
            const stats = this.restaurant.stats();
            this.serviceKey = stats?.run ?? '';
            this.soloService = stats?.solo ?? false;
            this.attachPlanningSink();
            return this.waitForState();
        }

        const running = this.party.isActive() ? await this.restaurant.findRunning(500) : null;
        if (this.destroyed) return null;
        if (running) {
            this.restaurant.spectate(running);
            this.ownsSession = true;
            this.soloService = false;
            this.serviceKey = running;
            this.attachPlanningSink();
            return this.waitForState();
        }

        const start = await this.openLobby();
        if (!start) return null;
        if (this.destroyed) return null;
        const setup = start.setup;
        this.initialSetup = setup;
        this.savedCheckpoint = setup.resume ?? null;
        this.startPalette = start.palette;
        this.soloService = setup.chefs.length <= 1 && setup.chefs.every(chef => chef.peer === this.party.selfId);
        this.serviceKey = kitchenRunId(setup.seed);
        this.restaurant.start(setup, { solo: this.soloService });
        this.ownsSession = true;
        this.attachPlanningSink();
        return this.restaurant.current();
    }

    private attachPlanningSink(): void {
        this.detachPlanning?.();
        this.detachPlanning = this.planning.attach(input => {
            this.restaurant.host(input);
        });
    }

    private async openLobby(): Promise<RestaurantStart | null> {
        const record = await this.records.load().catch(() => this.records.record());
        if (this.destroyed) return null;
        this.lobby.setUnlocks(unlocksOfRecord(record));
        this.lobby.setCheckpoints(checkpointEntriesOf(record.runs));
        let species = '0252';
        try {
            const leader = await this.save.getLeader();
            if (leader) species = String(leader.dexNo);
        } catch (error) {
            console.error('[Cafe3D] leader could not be read for the café lobby', error);
        }
        const ref = this.panels.open<RestaurantLobbyDialogComponent, RestaurantLobbyDialogData>(
            RestaurantLobbyDialogComponent,
            {
                data: {
                    selfSpecies: species,
                    blueprintId: DEFAULT_BLUEPRINT_ID,
                    palette: 'tiny-woods',
                    run: this.runFacts(),
                },
                ariaLabel: this.t('story.restaurant.lobby.title'),
            },
        );
        this.lobbyRef = ref;
        const start = (await firstValueFrom(ref.closed)) as RestaurantStart | undefined;
        if (this.lobbyRef === ref) this.lobbyRef = null;
        return start ?? null;
    }

    private runFacts(): KitchenRunSetup {
        const record = this.records.record();
        const facts: KitchenRunSetup = {
            dishes: unlockedDishes(record),
            playlist: runPlaylist(record.records ?? []),
        };
        if (record.cafeName) facts.sign = record.cafeName;
        return facts;
    }

    private waitForState(timeoutMs = 10_000): Promise<KitchenState | null> {
        const current = this.restaurant.current();
        if (current) return Promise.resolve(current);
        return new Promise(resolve => {
            const timer = setTimeout(() => finish(this.restaurant.current()), timeoutMs);
            let detach = (): void => undefined;
            const finish = (state: KitchenState | null): void => {
                clearTimeout(timer);
                detach();
                resolve(state);
            };
            detach = this.restaurant.onEveryApplied(state => finish(state));
        });
    }

    private fit(canvas: HTMLCanvasElement): void {
        const rect = canvas.getBoundingClientRect();
        const dpr = window.devicePixelRatio || 1;
        this.scene?.resize(Math.round(rect.width * dpr), Math.round(rect.height * dpr), dpr);
    }

    private parkPhaser(): void {
        const loop = (this.scenes.getCurrentScene()?.game as { loop?: ParkableLoop } | undefined)?.loop;
        if (!loop) return;
        loop.sleep();
        this.parkedLoop = loop;
    }

    private wakePhaser(): void {
        this.parkedLoop?.wake();
        this.parkedLoop = null;
    }

    private playSound(key: string, volume: number, pan: number): void {
        if (this.audio.sfxGain() <= 0) return;
        this.scenes.getCurrentScene()?.sound.play(key, { volume, pan });
    }
}

export function directionFor(x: number, y: number): KitchenDir {
    if (Math.hypot(x, y) < 0.35) return 0;
    const sx = Math.abs(x) < 0.35 ? 0 : Math.sign(x);
    const sy = Math.abs(y) < 0.35 ? 0 : Math.sign(y);
    const key = `${sx},${sy}`;
    return ({ '0,-1': 1, '1,-1': 2, '1,0': 3, '1,1': 4, '0,1': 5, '-1,1': 6, '-1,0': 7, '-1,-1': 8 } as Record<string, KitchenDir>)[key] ?? 0;
}

/** The scene's keyboard action stays separate from the camera's E zoom key. */
export function isCafe3dInteractKey(key: string): boolean {
    return key.toLowerCase() === 'enter';
}

/** Space is the kitchen's Work press on keyboard. */
export function isCafe3dWorkKey(key: string): boolean {
    return key === ' ';
}

/** The station cell the kitchen machine receives for the chef's interact intent. */
export function facedKitchenCell(state: KitchenState, chefIndex = 0): number {
    return cafe3dFacingCell(state, gridOf(state), chefIndex);
}
