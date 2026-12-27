import { DOCUMENT } from '@angular/common';
import { DestroyRef, Injectable, Injector, computed, effect, inject, signal } from '@angular/core';
import { Scenes } from '../../../shared/enums/scenes';
import { PORTRAIT_FILL_SCENES } from '../../components/phaser-game/game-aspect';
import { DEV_TOOLS } from '../dev-state/dev-tools';
import { SceneService } from '../scene/scene.service';
import { UiSettingsService } from '../ui-settings/ui-settings.service';
import { TouchDeckService } from './touch-deck.service';
import { TouchDeviceService } from './touch-device.service';
import { sidewaysView, uprightPlan, type UprightOption, type UprightPlace, type UprightScreen } from './upright-layout';

/** On `:root` while the row stands low: where the game is, which styles.scss turns into the bands' gaps. */
export const UPRIGHT_ROW_ATTR = 'data-upright-row-low';

/**
 * The upright phone previews' ONE answer (`upright-layout.ts`): the game
 * host sizes the picture by it, the chat its log, the dungeon scene its
 * zoom. Null, and every one of them as it was, until a Dev tools switch is on.
 */
@Injectable({ providedIn: 'root' })
export class UprightLayoutService {
    private readonly document = inject(DOCUMENT);
    private readonly destroyRef = inject(DestroyRef);
    private readonly injector = inject(Injector);
    private readonly tools = inject(DEV_TOOLS);
    private readonly touch = inject(TouchDeviceService);
    private readonly deck = inject(TouchDeckService);
    private readonly settings = inject(UiSettingsService);
    private readonly scenes = inject(SceneService);

    private readonly screen = signal<UprightScreen | null>(null, {
        equal: (a, b) => a?.width === b?.width && a?.height === b?.height,
    });
    private started = false;

    private readonly option = computed((): UprightOption | null => {
        if (!this.touch.isPortraitTouch()) return null;
        if (this.tools.isOn('uprightA')) return 'a';
        if (this.tools.isOn('uprightB')) return 'b';
        return this.tools.isOn('uprightC') ? 'c' : null;
    });

    private readonly place = computed((): UprightPlace | null => {
        const key = this.scenes.currentScene()?.scene?.key ?? '';
        if (key === Scenes.Dungeon) return 'floor';
        // The town's row moves only while there is a row.
        return PORTRAIT_FILL_SCENES.has(key) && this.deck.shown() ? 'town' : null;
    });

    readonly plan = computed(() =>
        uprightPlan(this.option(), this.place(), this.screen(), this.settings.chatUi() === 'hide'),
    );

    /** What this phone shows turned on its side; null with no preview on. */
    readonly sideways = computed(() => {
        const screen = this.screen();
        return this.option() && screen ? sidewaysView(screen) : null;
    });

    /** The screen the previews measure, for the game's width; null with none on. */
    readonly stableScreen = computed(() => (this.plan() ? this.screen() : null));

    /** Measures the screen while a preview is on. Called by the game host. */
    start(): void {
        const view = this.document.defaultView;
        if (this.started || !view) return;
        this.started = true;
        // The small viewport has no property to read: a box that tall is measured.
        const probe = this.document.createElement('div');
        probe.setAttribute('aria-hidden', 'true');
        probe.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100vh;height:100svh;visibility:hidden;pointer-events:none';
        const measure = () => this.screen.set({ width: probe.clientWidth, height: probe.clientHeight });
        effect(() => {
            if (this.option()) {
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
        view.addEventListener('resize', measure);
        this.destroyRef.onDestroy(() => {
            view.removeEventListener('resize', measure);
            probe.remove();
            this.document.documentElement.removeAttribute(UPRIGHT_ROW_ATTR);
        });
    }
}
