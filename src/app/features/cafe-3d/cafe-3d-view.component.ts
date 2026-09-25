import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    ElementRef,
    afterNextRender,
    computed,
    inject,
    signal,
    viewChild,
} from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import { LibGamepadButton } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';

import { AssetService } from '../../core/services/asset.service';
import { DialogService } from '../../core/services/dialog/dialog.service';
import { SaveService } from '../../core/services/save/save.service';
import { SceneService } from '../../core/services/scene/scene.service';
import { UiSettingsService } from '../../core/services/ui-settings/ui-settings.service';
import { DEFAULT_BLUEPRINT_ID, getBlueprint } from '../../shared/config/restaurant/blueprints';
import { activeGamepad, padButtonPressed } from '../../shared/lib/input/gamepad-poll';
import { cellOfPos, gridOf, initKitchen, stepKitchen, type KitchenState } from '../../shared/lib/kitchen/kitchen-machine';
import { compileKitchenGrid } from '../../shared/lib/kitchen/kitchen-grid';
import type { KitchenDir, TickInput } from '../../shared/lib/kitchen/kitchen-protocol';
import { PmdOrbitCamera } from '../../shared/lib/three/pmd-orbit-camera';
import { Cafe3dScene } from './cafe-3d-scene';

interface ParkableLoop {
    sleep(): void;
    wake(): void;
}

const TICK_SEC = 1 / 20;
const DIR_DELTA: Readonly<Record<number, readonly [number, number]>> = {
    1: [0, -1], 2: [1, -1], 3: [1, 0], 4: [1, 1],
    5: [0, 1], 6: [-1, 1], 7: [-1, 0], 8: [-1, -1],
};

@Component({
    selector: 'app-cafe-3d-view',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <section class="cafe3d" aria-labelledby="cafe3d-title">
            <header>
                <div>
                    <h2 id="cafe3d-title">{{ t('story.restaurant.cafe3d.title') }}</h2>
                    <p>{{ t('story.restaurant.cafe3d.intro') }}</p>
                </div>
                <button type="button" class="pmd-button" (click)="close()">
                    {{ t('story.restaurant.cafe3d.leave') }}
                </button>
            </header>

            <div class="stage">
                <canvas
                    #canvas
                    tabindex="0"
                    role="img"
                    [attr.aria-label]="description()"
                    aria-describedby="cafe3d-controls"></canvas>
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
            </div>

            <div class="controls-row">
                <div class="dpad" aria-label="{{ t('story.restaurant.cafe3d.move') }}">
                    <button type="button" class="pmd-button up" [attr.aria-label]="t('story.restaurant.cafe3d.moveUp')"
                        (pointerdown)="touchMove(1, $event)" (pointerup)="touchStop($event)" (pointercancel)="touchStop($event)">▲</button>
                    <button type="button" class="pmd-button left" [attr.aria-label]="t('story.restaurant.cafe3d.moveLeft')"
                        (pointerdown)="touchMove(7, $event)" (pointerup)="touchStop($event)" (pointercancel)="touchStop($event)">◀</button>
                    <button type="button" class="pmd-button down" [attr.aria-label]="t('story.restaurant.cafe3d.moveDown')"
                        (pointerdown)="touchMove(5, $event)" (pointerup)="touchStop($event)" (pointercancel)="touchStop($event)">▼</button>
                    <button type="button" class="pmd-button right" [attr.aria-label]="t('story.restaurant.cafe3d.moveRight')"
                        (pointerdown)="touchMove(3, $event)" (pointerup)="touchStop($event)" (pointercancel)="touchStop($event)">▶</button>
                </div>
                <button type="button" class="pmd-button interact" (click)="interact()">
                    {{ t('story.restaurant.cafe3d.interact') }}
                </button>
            </div>
            <p id="cafe3d-controls" class="hint">{{ t('story.restaurant.cafe3d.controls') }}</p>
            <p class="status" role="status" aria-live="polite">{{ announcement() }}</p>
        </section>
    `,
    styles: [`
        :host { display: block; width: min(94vw, 1100px); }
        .cafe3d { color: #fff8df; background: #17130f; border: 2px solid var(--pmd-gold, #ffd54a); padding: 12px; }
        header { display: flex; align-items: start; justify-content: space-between; gap: 16px; }
        h2 { margin: 0; color: var(--pmd-gold, #ffd54a); font-size: calc(18px * var(--ui-font-scale, 1)); line-height: 1.1; }
        header p, .hint, .status { margin: 4px 0 0; font-size: calc(10px * var(--ui-font-scale, 1)); line-height: 1.35; }
        .stage { position: relative; margin-top: 10px; height: min(62vh, 620px); min-height: 300px; background: #101722; overflow: hidden; }
        canvas { display: block; width: 100%; height: 100%; touch-action: none; outline-offset: -3px; }
        canvas:focus-visible { outline: 3px solid #fff; }
        .stage-tools { position: absolute; top: 8px; right: 8px; display: flex; gap: 6px; }
        .interrupted { position: absolute; inset: 0; display: grid; place-content: center; text-align: center; background: #17130fe8; }
        .controls-row { display: flex; justify-content: center; align-items: center; gap: 22px; margin-top: 10px; }
        .dpad { display: grid; grid-template: repeat(3, 36px) / repeat(3, 42px); gap: 3px; }
        .dpad button { min-width: 42px; min-height: 36px; padding: 0; }
        .up { grid-area: 1 / 2; } .left { grid-area: 2 / 1; } .down { grid-area: 3 / 2; } .right { grid-area: 2 / 3; }
        .interact { min-height: 48px; min-width: 120px; }
        .hint, .status { text-align: center; }
        .status { min-height: 1.35em; color: var(--pmd-gold, #ffd54a); }
        @media (pointer: fine) and (min-width: 700px) { .dpad { opacity: .65; } }
    `],
})
export class Cafe3dViewComponent {
    private readonly dialogRef = inject(DialogRef<Cafe3dViewComponent>);
    private readonly assets = inject(AssetService);
    private readonly save = inject(SaveService);
    private readonly scenes = inject(SceneService);
    private readonly ui = inject(UiSettingsService);
    private readonly dialogs = inject(DialogService);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly trans = inject(TranslationService);
    private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');

    readonly camera = new PmdOrbitCamera({ reducedMotion: this.ui.reduceMotion() });
    protected readonly night = signal(false);
    protected readonly interrupted = signal(false);
    protected readonly announcement = signal('');
    private readonly state = signal<KitchenState>(this.createState('0252'));
    protected readonly description = computed(() => {
        const chef = this.state().chefs[0];
        const held = chef?.held === -1 ? this.t('story.restaurant.cafe3d.handsEmpty') : this.t('story.restaurant.cafe3d.holdingIngredient');
        const light = this.t(this.night() ? 'story.restaurant.cafe3d.sceneNight' : 'story.restaurant.cafe3d.sceneDay');
        return `${light} ${held}`;
    });

    private scene: Cafe3dScene | null = null;
    private parkedLoop: ParkableLoop | null = null;
    private pending: TickInput[] = [];
    private seq = 0;
    private accumulator = 0;
    private move: KitchenDir = 0;
    private touchDirection: KitchenDir = 0;
    private padAWas = false;

    constructor() {
        this.camera.setWrangling(true); // left stick / WASD drive the chef; right stick / drag orbit.
        const destroyRef = inject(DestroyRef);
        let unbind = (): void => undefined;
        let observer: ResizeObserver | null = null;
        let uninstallProbe = (): void => undefined;

        afterNextRender(() => {
            const canvas = this.canvas().nativeElement;
            unbind = this.bindInput(canvas);
            try {
                this.scene = new Cafe3dScene(canvas, this.state(), {
                    resolveAssetUrl: rel => this.assets.getAssetUrl(rel),
                    camera: { step: dt => this.cameraFrame(dt) },
                    onFrame: dt => this.advance(dt),
                    onContextLost: () => this.interrupt(),
                });
            } catch (error) {
                console.error('[Cafe3D] renderer could not start', error);
                this.interrupt();
                return;
            }
            this.parkPhaser();
            this.fit(canvas);
            observer = new ResizeObserver(() => this.fit(canvas));
            observer.observe(canvas);
            this.scene.start();
            uninstallProbe = this.installProbe();
            void this.loadChef();
            canvas.focus();
        });

        destroyRef.onDestroy(() => {
            unbind();
            observer?.disconnect();
            uninstallProbe();
            this.scene?.dispose();
            this.scene = null;
            this.wakePhaser();
        });
    }

    protected close(): void {
        this.dialogRef.close();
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

    protected interact(): void {
        const state = this.state();
        const chef = state.chefs[0];
        if (!chef) return;
        this.pending.push({ c: 0, q: ++this.seq, i: { kind: 'ia', c: facedKitchenCell(state) } });
    }

    protected t(key: string): string {
        const value = this.trans.instant(key);
        return typeof value === 'string' ? value : key;
    }

    private createState(species: string): KitchenState {
        const blueprint = getBlueprint(DEFAULT_BLUEPRINT_ID)!;
        return initKitchen({
            seed: 48,
            blueprintId: blueprint.id,
            menu: blueprint.defaultMenu,
            chefs: [{ peer: 'local-cafe3d', species }],
            countdownSeconds: 0,
        });
    }

    private async loadChef(): Promise<void> {
        try {
            const leader = await this.save.getLeader();
            if (!leader) return;
            await this.scene?.showChef(String(leader.dexNo), leader.shiny);
        } catch (error) {
            console.error('[Cafe3D] leader could not be read', error);
        }
    }

    private advance(dtSec: number): KitchenState {
        this.accumulator = Math.min(TICK_SEC * 4, this.accumulator + dtSec);
        while (this.accumulator >= TICK_SEC) {
            const before = this.state();
            const next = stepKitchen(before, this.pending);
            this.pending = [];
            this.state.set(next);
            const wasHeld = before.chefs[0]?.held ?? -1;
            const nowHeld = next.chefs[0]?.held ?? -1;
            if (nowHeld !== wasHeld) {
                this.announcement.set(this.t(nowHeld < 0 ? 'story.restaurant.cafe3d.putDown' : 'story.restaurant.cafe3d.pickedUp'));
            }
            this.accumulator -= TICK_SEC;
        }
        return this.state();
    }

    private cameraFrame(dtSec: number) {
        const pad = this.dialogs.drivesInput(this.host.nativeElement) ? activeGamepad() : null;
        const pose = this.camera.step(dtSec, pad);
        const pull = this.camera.pull();
        const direction = this.touchDirection || directionFor(pull.x, pull.y);
        if (direction !== this.move) {
            this.move = direction;
            const chef = this.state().chefs[0];
            if (chef) this.pending.push({ c: 0, q: ++this.seq, i: { kind: 'mv', d: direction, x: chef.x, y: chef.y } });
        }
        const a = padButtonPressed(pad, LibGamepadButton.A);
        if (a && !this.padAWas) this.interact();
        this.padAWas = a;
        return pose;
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
            if (event.key === ' ' || event.key === 'Enter' || event.key.toLowerCase() === 'e') {
                event.preventDefault();
                event.stopPropagation();
                this.interact();
                return;
            }
            if (!this.camera.keyDown(event.key)) return;
            event.preventDefault();
            event.stopPropagation();
        };
        const keyup = (event: KeyboardEvent) => this.camera.keyUp(event.key);
        const release = () => this.camera.releaseKeys();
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
                };
            },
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
        this.scene?.dispose();
        this.scene = null;
        this.interrupted.set(true);
        this.wakePhaser();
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
}

export function directionFor(x: number, y: number): KitchenDir {
    if (Math.hypot(x, y) < 0.35) return 0;
    const sx = Math.abs(x) < 0.35 ? 0 : Math.sign(x);
    const sy = Math.abs(y) < 0.35 ? 0 : Math.sign(y);
    const key = `${sx},${sy}`;
    return ({ '0,-1': 1, '1,-1': 2, '1,0': 3, '1,1': 4, '0,1': 5, '-1,1': 6, '-1,0': 7, '-1,-1': 8 } as Record<string, KitchenDir>)[key] ?? 0;
}

/** The station cell the kitchen machine receives for the chef's interact intent. */
export function facedKitchenCell(state: KitchenState, chefIndex = 0): number {
    const chef = state.chefs[chefIndex];
    if (!chef) return -1;
    const grid = gridOf(state);
    const here = cellOfPos(grid, chef.x, chef.y);
    const [dx, dy] = DIR_DELTA[chef.face] ?? [0, 1];
    return here + dx + dy * grid.w;
}
