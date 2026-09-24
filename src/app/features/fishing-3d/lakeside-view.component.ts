import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    type ElementRef,
    afterNextRender,
    computed,
    effect,
    inject,
    output,
    signal,
    viewChild,
} from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';

import { AssetService } from '../../core/services/asset.service';
import { SaveService } from '../../core/services/save/save.service';
import { SceneService } from '../../core/services/scene/scene.service';
import { UiSettingsService } from '../../core/services/ui-settings/ui-settings.service';
import { FISHING_3D, LAKE_TIME_MODES, type LakeTimeMode } from '../../shared/config/fishing-3d.config';
import { lakeLightingPhase, lakeNightTarget } from './lake-time';
import { LakeTimeSettingService } from './lake-time-setting.service';
import { LakesideScene } from './lakeside-scene';

/** Explicit, so every key is greppable (validate:story-keys). */
const TIME_LABEL_KEYS: Record<LakeTimeMode, string> = {
    clock: 'story.fishing.ui.lake.time.clock',
    day: 'story.fishing.ui.lake.time.day',
    night: 'story.fishing.ui.lake.time.night',
};

const SCENE_KEYS = {
    day: 'story.fishing.ui.lake.scene.day',
    twilight: 'story.fishing.ui.lake.scene.twilight',
    night: 'story.fishing.ui.lake.scene.night',
} as const;

/** The slice of Phaser's `TimeStep` the lake parks. */
interface ParkableLoop {
    sleep(): void;
    wake(): void;
}

/**
 * The pond dialog's Lakeside 3D tab (doc 44, F3D-1): the lake, on its own
 * three.js canvas, inside the dialog's tab panel.
 *
 * Only ever reached through the pond dialog's `@defer` block, so this file
 * and everything it imports — three.js above all — is one lazy chunk that is
 * requested when the tab is first opened, and never otherwise.
 *
 * Lifecycle (doc 44 §8.3):
 * - **Open:** the renderer is built on the first render after mount, and
 *   the party leader is put on the jetty (F3D-2) once the save answers; and
 *   Phaser's loop is put to sleep while the lake is up, so two WebGL
 *   contexts never both draw at 60 Hz on a phone. `sleep()`/`wake()` is the
 *   pair Phaser itself uses for a backgrounded tab; the walker cannot move
 *   anyway, because the pond dialog already holds the UI capture.
 * - **Resize:** a ResizeObserver on the canvas, in DEVICE pixels. The dialog
 *   is a CDK pane (screen space, zoomed by `--ui-magnification`), so CSS
 *   pixels are not what the canvas covers; `devicePixelContentBoxSize` is,
 *   with the painted rect as the fallback where a browser lacks it.
 * - **Close:** the scene disposes every geometry, material and texture, the
 *   renderer, and the context itself; Phaser wakes.
 * - **Context loss:** "The lake view was interrupted", and a button back to
 *   the 2D pond. No retry loop. A renderer that cannot be built at all
 *   (the gate passed, the driver said no) lands on the same message.
 *
 * Accessibility (§3.4): the canvas is `role="img"` with a name that states
 * the scene. `setSceneDescription()` is the hook later phases use to say
 * what is happening ("the bobber is floating"); it is a name that changes on
 * phase change, never per frame.
 */
@Component({
    selector: 'app-lakeside-view',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <div class="stage">
            <!-- tabindex 0: the canvas takes focus so F3D-3's keys reach it,
                 and a screen reader can land on the scene to hear its name. -->
            <canvas #canvas class="lake-canvas" tabindex="0" role="img" [attr.aria-label]="description()"></canvas>
            @if (interrupted()) {
                <div class="interrupted" role="alert">
                    <p class="interrupted-text">{{ t('story.fishing.ui.lake.interrupted') }}</p>
                    <button type="button" class="pmd-button action" (click)="leave.emit()">
                        {{ t('story.fishing.ui.lake.back2d') }}
                    </button>
                </div>
            }
        </div>
        <div class="time" role="group" [attr.aria-label]="t('story.fishing.ui.lake.time.label')" aria-describedby="lake-time-hint">
            <span class="time-label" aria-hidden="true">{{ t('story.fishing.ui.lake.time.label') }}</span>
            @for (mode of modes; track mode) {
                <button
                    type="button"
                    class="pmd-button time-button"
                    [attr.aria-pressed]="lakeTime.mode() === mode"
                    (click)="lakeTime.setMode(mode)">
                    {{ t(timeLabelKeys[mode]) }}
                </button>
            }
        </div>
        <p id="lake-time-hint" class="time-hint">{{ t('story.fishing.ui.lake.time.hint') }}</p>
    `,
    styles: [
        `
            /* Screen space: this lives in a CDK pane, so lengths are real
               authored px and text sizes are explicit, with an explicit
               unitless line-height (the pane zoom re-rounds normal). */
            :host {
                display: flex;
                flex-direction: column;
                gap: 6px;
                height: 100%;
                min-height: 0;
            }
            .stage {
                position: relative;
                flex: 1;
                min-height: 0;
                background: #0b1422;
                border: 1px solid var(--pmd-menu-border, rgba(255, 255, 255, 0.25));
            }
            .lake-canvas {
                display: block;
                width: 100%;
                height: 100%;
                touch-action: none;
            }
            .lake-canvas:focus-visible {
                outline: 2px solid var(--pmd-gold, #ffd54a);
                outline-offset: -2px;
            }
            .interrupted {
                position: absolute;
                inset: 0;
                display: flex;
                flex-direction: column;
                align-items: center;
                justify-content: center;
                gap: 8px;
                padding: 8px;
                background: rgba(8, 14, 28, 0.88);
                text-align: center;
            }
            .interrupted-text {
                margin: 0;
                font-size: calc(11px * var(--ui-font-scale, 1));
                line-height: 1.35;
            }
            .time {
                display: flex;
                align-items: center;
                flex-wrap: wrap;
                gap: 6px;
            }
            .time-label {
                font-size: calc(10px * var(--ui-font-scale, 1));
                line-height: 1.35;
                color: var(--pmd-gold);
            }
            .time-button,
            .action {
                font-size: calc(10px * var(--ui-font-scale, 1));
                line-height: 1.35;
                padding: 4px 10px;
                min-height: 24px;
            }
            .time-button[aria-pressed='true'] {
                outline: 1px solid var(--pmd-gold, #ffd54a);
            }
            .time-hint {
                margin: 0;
                font-size: calc(9px * var(--ui-font-scale, 1));
                line-height: 1.35;
                opacity: 0.75;
            }
        `,
    ],
})
export class LakesideViewComponent {
    /** The player asked for the 2D pond back (after the context was lost). */
    readonly leave = output<void>();

    protected readonly lakeTime = inject(LakeTimeSettingService);
    private readonly uiSettings = inject(UiSettingsService);
    private readonly scenes = inject(SceneService);
    private readonly save = inject(SaveService);
    private readonly assets = inject(AssetService);
    private readonly trans = inject(TranslationService);
    private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');

    protected readonly modes = LAKE_TIME_MODES;
    protected readonly timeLabelKeys = TIME_LABEL_KEYS;
    protected readonly interrupted = signal(false);

    /** Re-read every `clockCheckMs`, so dusk arrives while the tab is open. */
    private readonly now = signal(new Date());
    private readonly nightTarget = computed(() => lakeNightTarget(this.lakeTime.mode(), this.now()));
    private readonly sceneLine = signal<string | null>(null);

    /** The canvas's accessible name: what later phases say, else the setting. */
    protected readonly description = computed(
        () => this.sceneLine() ?? this.t(SCENE_KEYS[lakeLightingPhase(this.nightTarget())]),
    );

    private scene: LakesideScene | null = null;
    private parkedLoop: ParkableLoop | null = null;

    constructor() {
        const destroyRef = inject(DestroyRef);
        const clock = setInterval(() => this.now.set(new Date()), FISHING_3D.clockCheckMs);

        effect(() => {
            const target = this.nightTarget();
            this.scene?.setNightTarget(target);
        });

        let observer: ResizeObserver | null = null;
        afterNextRender(() => {
            const canvas = this.canvas().nativeElement;
            try {
                this.scene = new LakesideScene(canvas, {
                    night: this.nightTarget(),
                    reducedMotion: this.uiSettings.reduceMotion(),
                    onContextLost: () => this.interrupt(),
                    resolveAssetUrl: rel => this.assets.getAssetUrl(rel),
                });
            } catch (error) {
                console.error('[Lakeside] renderer could not start', error);
                this.interrupt();
                return;
            }
            this.parkPhaser();
            this.fit(canvas);
            if (typeof ResizeObserver !== 'undefined') {
                observer = new ResizeObserver(entries => this.fit(canvas, entries[0]));
                observer.observe(canvas);
            }
            this.scene.start();
            void this.showLeader();
        });

        destroyRef.onDestroy(() => {
            clearInterval(clock);
            observer?.disconnect();
            this.scene?.dispose();
            this.scene = null;
            this.wakePhaser();
        });
    }

    /**
     * Name the scene for a screen reader — the §3.4 hook. Pass `null` to go
     * back to the time-of-day description. Call on phase change only.
     */
    setSceneDescription(line: string | null): void {
        this.sceneLine.set(line);
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }

    /** The leader on the jetty; the partner stays home (doc 44 §1.2). */
    private async showLeader(): Promise<void> {
        try {
            const leader = await this.save.getLeader();
            if (!leader) return;
            await this.scene?.showLeader({ dexId: String(leader.dexNo), shiny: leader.shiny });
        } catch (error) {
            console.error('[Lakeside] leader could not be read', error);
        }
    }

    private interrupt(): void {
        this.scene?.dispose();
        this.scene = null;
        this.interrupted.set(true);
        // Nothing of ours is drawing any more; the square may as well.
        this.wakePhaser();
    }

    private fit(canvas: HTMLCanvasElement, entry?: ResizeObserverEntry): void {
        const dpr = window.devicePixelRatio || 1;
        const device = entry?.devicePixelContentBoxSize?.[0];
        if (device) {
            this.scene?.resize(device.inlineSize, device.blockSize, dpr);
            return;
        }
        const rect = canvas.getBoundingClientRect();
        this.scene?.resize(rect.width * dpr, rect.height * dpr, dpr);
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
}
