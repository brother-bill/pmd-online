import { DOCUMENT } from '@angular/common';
import { DestroyRef, Injectable, Injector, computed, effect, inject, signal } from '@angular/core';
import { Scenes } from '../../../shared/enums/scenes';
import { PORTRAIT_FILL_SCENES } from '../../components/phaser-game/game-aspect';
import { SceneService } from '../scene/scene.service';
import { UiSettingsService } from '../ui-settings/ui-settings.service';
import { TouchDeckService } from './touch-deck.service';
import { TouchDeviceService } from './touch-device.service';
import { sidewaysView, uprightPlan, type UprightPlace, type UprightScreen } from './upright-layout';

/** On `:root` while the row stands low: where the game is, which styles.scss turns into the bands' gaps. */
export const UPRIGHT_ROW_ATTR = 'data-upright-row-low';

/**
 * On `:root`: the side a phone on its side has its notch on. An iPhone gives
 * both sides the notch's inset; styles.scss gives the free one back.
 */
export const NOTCH_SIDE_ATTR = 'data-notch';

/** The side of a phone's notch by `window.orientation` (90: turned left, its top at the left); null upright or where it is not said. */
export function notchSide(orientation: unknown): 'left' | 'right' | null {
    return orientation === 90 ? 'left' : orientation === -90 ? 'right' : null;
}

/**
 * The upright phone layout's ONE answer (`upright-layout.ts`): the game host
 * sizes the picture by it, the chat places its log, the dungeon scene its zoom. Null
 * on every other screen, and in the scenes it does not cover.
 */
@Injectable({ providedIn: 'root' })
export class UprightLayoutService {
    private readonly document = inject(DOCUMENT);
    private readonly destroyRef = inject(DestroyRef);
    private readonly injector = inject(Injector);
    private readonly touch = inject(TouchDeviceService);
    private readonly deck = inject(TouchDeckService);
    private readonly scenes = inject(SceneService);
    private readonly settings = inject(UiSettingsService);

    private readonly screen = signal<UprightScreen | null>(null, {
        equal: (a, b) => a?.width === b?.width && a?.height === b?.height,
    });
    private started = false;

    private readonly place = computed((): UprightPlace | null => {
        const key = this.scenes.currentScene()?.scene?.key ?? '';
        if (key === Scenes.Dungeon) return 'floor';
        // The town's row moves only while there is a row.
        return PORTRAIT_FILL_SCENES.has(key) && this.deck.shown() ? 'town' : null;
    });

    readonly plan = computed(() =>
        this.touch.isPortraitTouch() ? uprightPlan(this.place(), this.screen(), this.settings.touchButtonSize() / 100) : null,
    );

    /** What this phone shows turned on its side; null while it is not upright. */
    readonly sideways = computed(() => {
        const screen = this.screen();
        return this.touch.isPortraitTouch() && screen ? sidewaysView(screen) : null;
    });

    /** The screen the plan is made on, for the game's width; null with no plan. */
    readonly stableScreen = computed(() => (this.plan() ? this.screen() : null));

    /** Measures the screen while it is held upright. Called by the game host. */
    start(): void {
        const view = this.document.defaultView;
        if (this.started || !view) return;
        this.started = true;
        // The small viewport has no property to read: a box that tall is measured.
        const probe = this.document.createElement('div');
        probe.setAttribute('aria-hidden', 'true');
        probe.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100vh;height:100svh;visibility:hidden;pointer-events:none';
        const measure = () => this.screen.set({ width: probe.clientWidth, height: probe.clientHeight });
        // The box itself is watched too: a browser may settle 100svh after the
        // window's resize event, and the plan would keep the old screen.
        const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => {
            if (probe.isConnected) measure();
        });
        observer?.observe(probe);
        effect(() => {
            if (this.touch.isPortraitTouch()) {
                if (!probe.isConnected) this.document.body.appendChild(probe);
                measure();
            } else probe.remove();
        }, { injector: this.injector });
        effect(() => {
            const plan = this.plan();
            const root = this.document.documentElement;
            if (plan?.rowLow) root.setAttribute(UPRIGHT_ROW_ATTR, plan.place);
            else root.removeAttribute(UPRIGHT_ROW_ATTR);
        }, { injector: this.injector });
        const turned = () => {
            const side = notchSide((view as { orientation?: unknown }).orientation);
            if (side) this.document.documentElement.setAttribute(NOTCH_SIDE_ATTR, side);
            else this.document.documentElement.removeAttribute(NOTCH_SIDE_ATTR);
        };
        turned();
        view.addEventListener('resize', measure);
        view.addEventListener('resize', turned);
        view.addEventListener('orientationchange', turned);
        this.destroyRef.onDestroy(() => {
            view.removeEventListener('resize', measure);
            view.removeEventListener('resize', turned);
            view.removeEventListener('orientationchange', turned);
            this.document.documentElement.removeAttribute(NOTCH_SIDE_ATTR);
            observer?.disconnect();
            probe.remove();
            this.document.documentElement.removeAttribute(UPRIGHT_ROW_ATTR);
        });
    }
}
