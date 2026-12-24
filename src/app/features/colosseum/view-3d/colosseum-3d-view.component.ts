import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterNextRender, computed, inject, output, viewChild } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';

import { HUD_CHAMPION_PX, HUD_HOP_PANEL_PX, HUD_SCOREBOARD_PX, HUD_SIDE_PANEL_PX, HUD_TOP_PX, PLACEMENT_PANEL_PX } from '../scenes/colosseum.scene';
import { AssetService } from '../../../core/services/asset.service';
import { ColosseumHudStore } from '../services/colosseum-hud.store';
import { ColosseumPlacementStore } from '../services/colosseum-placement.store';
import { Colosseum3dViewService } from '../services/colosseum-3d-view.service';
import { TouchDeviceService } from '../../../core/services/touch-device/touch-device.service';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { UiSettingsService } from '../../../core/services/ui-settings/ui-settings.service';
import { PhaserLoopPark } from '../../../shared/lib/three/phaser-park';
import { ThreeQualitySettingService, type ThreeQuality } from '../../../shared/lib/three/three-quality.service';
import { Colosseum3dScene, type Colosseum3dStage, type Colosseum3dStats } from './colosseum-3d-scene';
import type { ViewRect } from './colosseum-3d-camera';

/** The design space the HUD is laid out in (`ui-scale.config.ts`). */
const DESIGN_W = 1920;
const DESIGN_H = 1080;

/**
 * The Colosseum in 3D (prototype, 2026-10-27): the canvas, its overlay
 * (bars, numbers, marks) and the lifecycle around `Colosseum3dScene`.
 *
 * While it is up the Colosseum's Phaser scene keeps stepping headless
 * (`PhaserLoopPark.simulate`) behind a hidden canvas, so the presenter keeps
 * playing the same sealed bout on the same clock, and the 3D scene draws
 * what it shows. Closing wakes Phaser and shows its canvas again: a switch
 * either way changes the picture only.
 */
@Component({
    selector: 'app-colosseum-3d-view',
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <canvas #canvas class="world" role="img" [attr.aria-label]="label()" data-testid="colosseum-3d-canvas"></canvas>
        <canvas #overlay class="overlay" aria-hidden="true"></canvas>
    `,
    styles: [
        `
            :host {
                position: relative;
                display: block;
                overflow: hidden;
            }
            canvas {
                position: absolute;
                inset: 0;
                width: 100%;
                height: 100%;
                display: block;
            }
            .overlay {
                pointer-events: none;
                image-rendering: pixelated;
            }
        `,
    ],
})
export class Colosseum3dViewComponent {
    readonly lostContext = output<void>();

    private readonly view = inject(Colosseum3dViewService);
    private readonly hud = inject(ColosseumHudStore);
    private readonly portraitTouch = inject(TouchDeviceService).isPortraitTouch;
    private readonly placement = inject(ColosseumPlacementStore);
    private readonly assets = inject(AssetService);
    private readonly crashReports = inject(CrashReportService);
    private readonly ui = inject(UiSettingsService);
    private readonly qualityService = inject(ThreeQualitySettingService);
    private readonly trans = inject(TranslationService);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');
    private readonly overlay = viewChild.required<ElementRef<HTMLCanvasElement>>('overlay');
    private readonly park = new PhaserLoopPark();
    private scene: Colosseum3dScene | null = null;
    private uninstallProbe: () => void = () => undefined;

    protected readonly label = computed(() => {
        const value = this.trans.instant('story.colosseum.view.canvas');
        return typeof value === 'string' ? value : 'story.colosseum.view.canvas';
    });

    private readonly quality = computed<ThreeQuality>(() => {
        const mode = this.qualityService.mode();
        return mode === 'auto' ? (this.qualityService.autoPicked() ?? 'full') : mode;
    });

    constructor() {
        let observer: ResizeObserver | null = null;
        const onMove = (event: PointerEvent) => this.pointer(event, false);
        const onDown = (event: PointerEvent) => this.pointer(event, true);
        afterNextRender(() => {
            if (!this.start()) return;
            const canvas = this.canvas().nativeElement;
            observer = new ResizeObserver(() => this.fit());
            observer.observe(this.host.nativeElement);
            canvas.addEventListener('pointermove', onMove);
            canvas.addEventListener('pointerdown', onDown);
        });
        inject(DestroyRef).onDestroy(() => {
            observer?.disconnect();
            const canvas = this.canvas().nativeElement;
            canvas.removeEventListener('pointermove', onMove);
            canvas.removeEventListener('pointerdown', onDown);
            this.stop();
        });
    }

    private start(): boolean {
        const source = this.view.source();
        if (!source) return false;
        try {
            this.scene = new Colosseum3dScene(this.canvas().nativeElement, this.overlay().nativeElement, {
                source,
                stage: () => this.stage(),
                champion: () => this.championShot(),
                view: () => this.viewRect(),
                placement: () => this.placement.edit(),
                resolveUrl: rel => this.assets.getAssetUrl(rel),
                reducedMotion: () => this.ui.reduceMotion(),
                quality: () => this.quality(),
                onContextLost: () => this.interrupt(),
                onFrameError: error => {
                    this.crashReports.reportRejection('colosseum-3d/frame')(error);
                    this.interrupt();
                },
                onStats: stats => this.publish(stats),
            });
        } catch (error) {
            console.error('[Colosseum3D] renderer could not start', error);
            this.interrupt();
            return false;
        }
        // Phaser keeps stepping (the bout plays on) behind a hidden canvas:
        // two WebGL renderers drawing every frame is what a phone cannot afford.
        // The park shows the canvas again on Phaser's first drawn frame.
        this.park.simulate(source.scene.game, { hideCanvas: true });
        this.fit();
        this.scene.start();
        this.uninstallProbe = this.installProbe();
        return true;
    }

    private stop(): void {
        this.uninstallProbe();
        this.uninstallProbe = () => undefined;
        this.scene?.dispose();
        this.scene = null;
        this.park.wake();
    }

    private interrupt(): void {
        this.stop();
        this.lostContext.emit();
    }

    private fit(): void {
        const el = this.host.nativeElement;
        const w = el.clientWidth;
        const h = el.clientHeight;
        if (w <= 0 || h <= 0) return;
        this.scene?.resize(w, h, Math.min(2, window.devicePixelRatio || 1));
    }

    private stage(): Colosseum3dStage {
        if (this.placement.edit()) return 'placing';
        const stage = this.hud.stage();
        return stage === 'watching' || stage === 'ready' || stage === 'settled' || stage === 'loading' ? stage : 'ready';
    }

    /** The camera is on the gong, as the 2D one is (`ColosseumScene.championShot`). */
    private championShot(): boolean {
        return this.hud.champion() && this.hud.panel() === null;
    }

    /**
     * The room the HUD leaves the picture, as the 2D camera reads it
     * (`ColosseumScene.view`), in fractions of the canvas. The HUD's design
     * space is the whole canvas scaled to fit, centred, so a design rect maps
     * through the same fit.
     */
    private viewRect(): ViewRect {
        const stage = this.stage();
        let rect: { x: number; y: number; w: number; h: number };
        if (stage === 'placing') {
            rect = { x: 0, y: HUD_TOP_PX, w: DESIGN_W - PLACEMENT_PANEL_PX, h: DESIGN_H - HUD_TOP_PX - 16 };
        } else {
            const watching = stage === 'watching';
            const champion = this.championShot();
            const side = (!watching && !champion) || this.hud.panel() !== null ? HUD_SIDE_PANEL_PX : 0;
            const bottom = watching
                ? HUD_SCOREBOARD_PX + (this.hud.hop() ? HUD_HOP_PANEL_PX : 0)
                : champion && !this.portraitTouch() ? HUD_CHAMPION_PX : 16;
            rect = { x: 0, y: HUD_TOP_PX, w: DESIGN_W - side, h: DESIGN_H - HUD_TOP_PX - bottom };
        }
        const el = this.host.nativeElement;
        const cw = Math.max(1, el.clientWidth);
        const ch = Math.max(1, el.clientHeight);
        const k = Math.min(cw / DESIGN_W, ch / DESIGN_H);
        const ox = (cw - DESIGN_W * k) / 2;
        const oy = (ch - DESIGN_H * k) / 2;
        // Where the design space is narrower than the canvas, the margin is
        // picture too (the HUD's edges are anchored to the design box).
        const x0 = rect.x === 0 ? 0 : ox + rect.x * k;
        const y0 = oy + rect.y * k;
        const x1 = rect.x + rect.w >= DESIGN_W ? cw : ox + (rect.x + rect.w) * k;
        const y1 = oy + (rect.y + rect.h) * k;
        return { x: x0 / cw, y: y0 / ch, w: (x1 - x0) / cw, h: (y1 - y0) / ch };
    }

    /** The pointer over the pit while placing: the same hover and click the 2D scene sends. */
    private pointer(event: PointerEvent, down: boolean): void {
        const pit = this.scene?.pitOrigin;
        if (!this.scene || !pit || !this.placement.edit()) return;
        const rect = this.canvas().nativeElement.getBoundingClientRect();
        const hit = this.scene.groundAt(event.clientX - rect.left, event.clientY - rect.top, rect.width, rect.height);
        if (!hit) return;
        const tile = { x: Math.floor(hit.x) - pit.x, y: Math.floor(hit.z) - pit.y };
        if (down) this.placement.click(tile);
        else this.placement.hover(tile);
    }

    /**
     * `__pmdTestApi.colosseum3d`, where the test API is (debugHooks, the dev
     * server): the frames drawn, the quality, and doc 79's look switches
     * (`colosseum-3d-probe.ts`, a dynamic import no player fetches).
     */
    private installProbe(): () => void {
        const api = (window as unknown as { __pmdTestApi?: Record<string, unknown> }).__pmdTestApi;
        if (!api) return () => undefined;
        const probe = {
            state: () => ({ frames: this.scene?.['frameNo'] ?? 0, quality: this.quality(), stats: this.scene?.stats() ?? null }),
            look: async () => (await import('./colosseum-3d-probe')).colosseumLook(this.scene),
        };
        api['colosseum3d'] = probe;
        return () => {
            if (api['colosseum3d'] === probe) delete api['colosseum3d'];
        };
    }

    /** The probe's numbers, on the host element (read by the frame-time probe). */
    private publish(stats: Colosseum3dStats): void {
        const el = this.host.nativeElement;
        el.dataset['cpuP50'] = stats.cpuP50.toFixed(2);
        el.dataset['cpuP95'] = stats.cpuP95.toFixed(2);
        el.dataset['frames'] = String(stats.frames);
        el.dataset['draws'] = String(stats.draws);
        el.dataset['triangles'] = String(stats.triangles);
        el.dataset['fighters'] = String(stats.fighters);
        el.dataset['crowd'] = String(stats.crowd);
        el.dataset['scale'] = String(stats.scale);
    }
}
