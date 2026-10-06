import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    ElementRef,
    afterNextRender,
    computed,
    effect,
    inject,
    output,
    signal,
    untracked,
    viewChild,
} from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';

import { AssetService } from '../../core/services/asset.service';
import { DialogService } from '../../core/services/dialog/dialog.service';
import { Home3dOverlayService } from '../../core/services/home/home-3d-overlay.service';
import { HomeEditorStore } from '../../core/services/home/home-editor.store';
import { InputBindingsService } from '../../core/services/input/input-bindings.service';
import { SceneService } from '../../core/services/scene/scene.service';
import { UiSettingsService } from '../../core/services/ui-settings/ui-settings.service';
import { getFurnitureDef } from '../../shared/config/furniture-registry';
import { HOME_3D } from '../../shared/config/home-3d.config';
import { HOME_STYLES, homeStyleTrim, roomSurfaces } from '../../shared/config/home-style.config';
import { INPUT_ACTIONS } from '../../shared/config/input-bindings.config';
import { SheetLoaderService } from '../../shared/lib/dungeon/sheets/sheet-loader.service';
import type { RoomLayout } from '../../shared/lib/home/placement';
import { activeGamepad, padButtonPressed } from '../../shared/lib/input/gamepad-poll';
import { bindOrbitInput } from '../../shared/lib/three/orbit-input';
import { PhaserLoopPark } from '../../shared/lib/three/phaser-park';
import { PmdOrbitCamera, type OrbitConfig } from '../../shared/lib/three/pmd-orbit-camera';
import { ThreeAutoQuality } from '../../shared/lib/three/three-auto-quality';
import { ThreeQualitySettingService, type ThreeQuality } from '../../shared/lib/three/three-quality.service';
import { home3dFurnitureArt, home3dSurfaceArt, type Home3dSheetLookup } from './home-3d-art';
import { home3dShell } from './home-3d-layout';
import { Home3dScene, type Home3dSceneResident } from './home-3d-scene';

/** The camera's keys, for `aria-keyshortcuts` (`LAKE_KEYS`: arrows/WASD orbit, Q/E zoom, R recentres). */
const CAMERA_KEYS = 'ArrowUp ArrowLeft ArrowDown ArrowRight W A S D Q E R';

/**
 * The home's 3D view (ticket #1583, step 2): the room being decorated, drawn
 * in three.js, to look at — nothing is placed from here. It lives in the
 * lazy `features/home-3d` chunk; `Home3dOverlayComponent`'s `@defer` is the
 * only import of it.
 *
 * The lifecycle is the café's (doc 48): Phaser's loop is parked while the
 * renderer runs, and on the way out — Leave, the 2D button, Escape, B, or a
 * lost context — everything is disposed, the context is force-lost, and
 * exactly the loop that was parked is woken.
 *
 * Accessibility: the canvas is focusable, an `img` whose name is a
 * description of the ROOM (its size, what is in it, who lives there) that
 * does not change as the camera moves, with the controls as its
 * description and a two-tone focus ring that reads on any picture.
 */
@Component({
    selector: 'app-home-3d-view',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <div class="stage">
            <canvas
                #canvas
                tabindex="0"
                role="img"
                [attr.aria-keyshortcuts]="keyShortcuts"
                [attr.aria-label]="description()"
                aria-describedby="home3d-controls"></canvas>
            <div class="stage-tools">
                <button type="button" class="pmd-button" (click)="camera.recentre()">
                    {{ t('story.home.view3d.recentre') }}
                </button>
            </div>
            @if (interrupted()) {
                <div class="interrupted" role="alert">
                    <p>{{ t('story.home.view3d.interrupted') }}</p>
                    <button type="button" class="pmd-button" (click)="close()">
                        {{ t('story.home.view3d.to-2d') }}
                    </button>
                </div>
            }
        </div>
        <p id="home3d-controls" class="controls">{{ t('story.home.view3d.controls') }}</p>
    `,
    styles: [`
        /* Screen space inside the full view's zoom (FullViewComponent):
           lengths that must be real pixels divide by it. */
        :host { display: flex; flex-direction: column; min-width: 0; min-height: 0; }
        .stage { position: relative; flex: 1 1 auto; min-height: calc(132px * var(--ui-dialog-zoom-inv, 0.3333)); background: #0a0c14; overflow: hidden; }
        canvas { display: block; width: 100%; height: 100%; touch-action: none; outline: none; }
        /* The focus ring is two-tone, white over black, so it holds at least
           3:1 against whatever the room behind it is papered with (WCAG
           2.4.7, 1.4.11). The black half is the stage's, drawn over the
           canvas edge, because a canvas paints over its own inset shadow. */
        canvas:focus-visible { outline: calc(3px * var(--ui-dialog-zoom-inv, 0.3333)) solid #fff; outline-offset: calc(-3px * var(--ui-dialog-zoom-inv, 0.3333)); }
        .stage:has(> canvas:focus-visible)::after { content: ''; position: absolute; inset: calc(3px * var(--ui-dialog-zoom-inv, 0.3333)); border: calc(3px * var(--ui-dialog-zoom-inv, 0.3333)) solid #000; pointer-events: none; z-index: 1; }
        .stage-tools { position: absolute; top: calc(8px * var(--ui-dialog-zoom-inv, 0.3333)); right: calc(8px * var(--ui-dialog-zoom-inv, 0.3333)); z-index: 3; display: flex; gap: calc(6px * var(--ui-dialog-zoom-inv, 0.3333)); }
        .stage-tools .pmd-button { min-width: calc(44px * var(--ui-dialog-zoom-inv, 0.3333)); min-height: calc(44px * var(--ui-dialog-zoom-inv, 0.3333)); padding: calc(4px * var(--ui-dialog-zoom-inv, 0.3333)) calc(10px * var(--ui-dialog-zoom-inv, 0.3333)); background: #101722; border: 2px solid #fff; line-height: 1.35; }
        .interrupted { position: absolute; inset: 0; z-index: 4; display: grid; place-content: center; gap: calc(8px * var(--ui-dialog-zoom-inv, 0.3333)); text-align: center; background: #17130f; }
        .interrupted p { margin: 0; line-height: 1.35; }
        .interrupted .pmd-button { min-height: calc(44px * var(--ui-dialog-zoom-inv, 0.3333)); }
        .controls { flex: 0 0 auto; margin: 0; padding: calc(6px * var(--ui-dialog-zoom-inv, 0.3333)) calc(8px * var(--ui-dialog-zoom-inv, 0.3333)); font-size: calc(10px * var(--ui-font-scale, 1)); line-height: 1.35; text-align: center; background: var(--hud-panel-bg, rgba(0, 0, 0, 0.8)); border-top: 1px solid rgba(255, 255, 255, 0.5); }
    `],
})
export class Home3dViewComponent {
    /** Back to the 2D room: the overlay takes the surface down. */
    readonly leave = output<void>();

    private readonly assets = inject(AssetService);
    private readonly dialogs = inject(DialogService);
    private readonly editor = inject(HomeEditorStore);
    private readonly overlay = inject(Home3dOverlayService);
    private readonly bindings = inject(InputBindingsService);
    private readonly scenes = inject(SceneService);
    private readonly sheets = inject(SheetLoaderService);
    private readonly trans = inject(TranslationService);
    private readonly ui = inject(UiSettingsService);
    private readonly qualityService = inject(ThreeQualitySettingService);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');

    protected readonly keyShortcuts = CAMERA_KEYS;
    protected readonly interrupted = signal(false);

    /**
     * The room as it stood when the view opened, and who was in it. Read
     * once: the view is a picture of that moment, and the editor under it
     * cannot change while the full view holds the modal gate.
     */
    private readonly room: RoomLayout | undefined = this.editor.room();
    private readonly facts = this.overlay.sceneFacts();
    private readonly residents: readonly Home3dSceneResident[] = this.facts?.residents ?? [];

    /** The camera: the front arc, pulled back to fit this room. */
    readonly camera = new PmdOrbitCamera({ reducedMotion: this.ui.reduceMotion(), orbit: this.orbitFor(this.room) });

    /** The canvas's name: the room, never the camera — it does not change while you look around. */
    protected readonly description = computed(() => this.describe());

    private readonly quality = computed<ThreeQuality>(() => {
        const mode = this.qualityService.mode();
        return mode === 'auto' ? (this.qualityService.autoPicked() ?? 'full') : mode;
    });

    private scene: Home3dScene | null = null;
    private readonly phaser = new PhaserLoopPark();
    private readonly autoQuality = new ThreeAutoQuality(this.qualityService, HOME_3D.autoQuality);
    private padToggleWas = true; // the press that opened the view may still be down
    private destroyed = false;
    private left = false;

    constructor() {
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
                untracked(() => this.autoQuality.measure(() => this.scene));
            }
        });

        afterNextRender(() => {
            const canvas = this.canvas().nativeElement;
            unbind = bindOrbitInput(canvas, this.camera);
            if (!this.mount(canvas)) return;
            observer = new ResizeObserver(() => this.fit(canvas));
            observer.observe(canvas);
            uninstallProbe = this.installProbe();
            // The surface took focus first so its name was read; the room
            // is where a keyboard player looks around from.
            canvas.focus();
        });

        inject(DestroyRef).onDestroy(() => {
            this.destroyed = true;
            unbind();
            observer?.disconnect();
            this.autoQuality.cancel();
            uninstallProbe();
            this.scene?.dispose();
            this.scene = null;
            this.phaser.wake();
        });
    }

    protected close(): void {
        if (this.left) return;
        this.left = true;
        this.leave.emit();
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }

    /** Build the renderer and park Phaser. False when there is nothing to draw or no context. */
    private mount(canvas: HTMLCanvasElement): boolean {
        const room = this.room;
        if (!room || this.destroyed) {
            this.interrupted.set(true);
            return false;
        }
        const style = HOME_STYLES[this.facts?.style ?? 'house'];
        const surfaces = roomSurfaces(room, style);
        const lookup: Home3dSheetLookup = key => this.sheets.get('objects', key);
        try {
            this.scene = new Home3dScene(canvas, room, this.residents, {
                resolveAssetUrl: rel => this.assets.getAssetUrl(rel),
                camera: { step: dt => this.cameraFrame(dt) },
                onContextLost: () => this.interrupt(),
                reducedMotion: this.ui.reduceMotion(),
                art: {
                    floor: home3dSurfaceArt(surfaces.floor, 'floor', false, lookup),
                    wall: home3dSurfaceArt(surfaces.wall, 'wall', surfaces.wallIsFace, lookup),
                    trim: homeStyleTrim(style.id),
                    furniture: piece => home3dFurnitureArt(piece.sheet, piece.animated, lookup),
                },
            });
        } catch (error) {
            console.error('[Home3D] renderer could not start', error);
            this.interrupt();
            return false;
        }
        this.scene.setQuality(this.quality());
        this.phaser.park(this.scenes.getCurrentScene()?.game);
        this.fit(canvas);
        this.scene.start();
        this.autoQuality.measure(() => this.scene);
        return true;
    }

    /** A lost context: say so, free what is left, and give the game its loop back. */
    private interrupt(): void {
        this.autoQuality.cancel();
        this.scene?.dispose();
        this.scene = null;
        this.interrupted.set(true);
        this.phaser.wake();
    }

    /**
     * One camera frame: the pad, when this surface is the one driving it,
     * and the toggle's own button on it — the "2D view" route for a pad
     * player, as V is the keyboard's (`Home3dOverlayComponent`).
     */
    private cameraFrame(dtSec: number) {
        const pad = this.dialogs.drivesInput(this.host.nativeElement) ? activeGamepad() : null;
        const toggle = this.bindings.buttonsFor(INPUT_ACTIONS.HOME_VIEW_3D).some(button => padButtonPressed(pad, button));
        if (toggle && !this.padToggleWas) this.close();
        this.padToggleWas = toggle;
        return this.camera.step(dtSec, pad);
    }

    private fit(canvas: HTMLCanvasElement): void {
        const rect = canvas.getBoundingClientRect();
        const dpr = window.devicePixelRatio || 1;
        this.scene?.resize(Math.round(rect.width * dpr), Math.round(rect.height * dpr), dpr);
    }

    private orbitFor(room: RoomLayout | undefined): OrbitConfig {
        const orbit = HOME_3D.orbit;
        if (!room) return orbit;
        const fit = home3dShell(room).span * HOME_3D.fitPerWorldUnit;
        const startDistance = Math.min(orbit.maxDistance, Math.max(orbit.startDistance, fit));
        return { ...orbit, startDistance };
    }

    private describe(): string {
        const room = this.room;
        if (!room) return this.t('story.home.view3d.no-room');
        const names = new Map<string, number>();
        for (const item of room.placed) {
            const def = getFurnitureDef(item.furnitureId);
            if (!def) continue;
            const name = this.t(def.nameKey);
            names.set(name, (names.get(name) ?? 0) + 1);
        }
        const residents = this.residents.map(resident => resident.species);
        const list = (items: string[]) => (items.length ? items.join(', ') : this.t('story.home.view3d.none'));
        return this.t('story.home.view3d.description', {
            room: this.t(`story.home.room.${room.id}`),
            w: room.w,
            h: room.h,
            pieces: list([...names].map(([item, count]) =>
                count > 1 ? this.t('story.home.view3d.several', { item, count }) : item,
            )),
            residents: list(residents),
        });
    }

    /** `__pmdTestApi.home3d`: what the live renderer drew, for the e2e seam. */
    private installProbe(): () => void {
        const api = (window as unknown as { __pmdTestApi?: Record<string, unknown> }).__pmdTestApi;
        if (!api) return () => undefined;
        const probe = {
            state: () => ({
                frames: this.scene?.frameCount() ?? 0,
                quality: this.scene?.currentQuality ?? this.quality(),
                interrupted: this.interrupted(),
                roomId: this.room?.id ?? null,
                placed: this.room?.placed.length ?? 0,
                camera: this.scene?.cameraState() ?? null,
                ...(this.scene?.counts() ?? { furniture: 0, cards: 0, floorDecals: 0, wallDecals: 0, residents: 0, residentsShown: 0 }),
            }),
            bench: (ms = 500) => this.scene?.bench(ms) ?? Promise.resolve(null),
        };
        api['home3d'] = probe;
        return () => {
            if (api['home3d'] === probe) delete api['home3d'];
        };
    }
}
