import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { InteractivityChecker } from '@angular/cdk/a11y';
import { Subject } from 'rxjs';
import {
    LibGamepadInputDevice,
    LibGamepadService,
    pressActivationKey,
    type LibGamepadButtonEvent,
} from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { SceneLoadingCurtainComponent } from './scene-loading-curtain.component';
import {
    SCENE_LOADING_RELOAD,
    SceneLoadingService,
    type BeginLoading,
} from '../../../../core/services/scene/scene-loading.service';
import { CONNECTION_HEALTH } from '../../../../core/services/scene/connection-health';
import { UiSettingsService } from '../../../../core/services/ui-settings/ui-settings.service';
import ES from '../../../../../../public/i18n/es.json';
import { BALANCE } from '../../../config/balance.config';
import { domOwnsKey } from '../../../lib/input/scope-phaser-keyboard';

/**
 * jsdom lays nothing out, so the CDK's checker would call every control
 * invisible and the trap would find no button to focus.
 */
const CHECKER = {
    isDisabled: (el: HTMLElement) => (el as HTMLButtonElement).disabled === true,
    isVisible: () => true,
    isTabbable: (el: HTMLElement) => el.tagName === 'BUTTON' && !(el as HTMLButtonElement).disabled,
    isFocusable: (el: HTMLElement) => el.tagName === 'BUTTON' && !(el as HTMLButtonElement).disabled,
};

/**
 * The curtain is never in the way (the revert of #1172: build-sites run
 * 40656350368 had 47 e2e failures, "click on colosseum-speed-3 blocked by
 * <div class='curtain covering'>"). Whatever state it is in, a click passes
 * through it to the scene under it; only the stall's own buttons take one.
 */
describe('SceneLoadingCurtainComponent', () => {
    let loading: SceneLoadingService;
    let pad: Subject<LibGamepadButtonEvent>;
    let reloadPage: ReturnType<typeof vi.fn>;

    beforeEach(() => {
        pad = new Subject();
        reloadPage = vi.fn();
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
        vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined }));
        TestBed.configureTestingModule({
            imports: [SceneLoadingCurtainComponent],
            providers: [
                { provide: CONNECTION_HEALTH, useValue: signal('good') },
                { provide: TranslationService, useValue: { instant: (key: string) => key } },
                { provide: LibGamepadService, useValue: {
                    registerAction: vi.fn(), unregisterAction: vi.fn(), buttonEvents: () => pad,
                } },
                { provide: InteractivityChecker, useValue: CHECKER },
                { provide: SCENE_LOADING_RELOAD, useValue: reloadPage },
            ],
        });
        loading = TestBed.inject(SceneLoadingService);
    });

    afterEach(() => {
        loading.clear();
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    function render() {
        const fixture = TestBed.createComponent(SceneLoadingCurtainComponent);
        fixture.detectChanges();
        return fixture.nativeElement as HTMLElement;
    }

    it('takes no pointer input while covering, loading or lifting', () => {
        loading.begin('RestaurantScene', { title: { place: { key: 'story.loading.place.restaurant' } }, cover: true });
        const host = render();
        const curtain = host.querySelector<HTMLElement>('.curtain')!;
        expect(curtain.classList.contains('covering')).toBe(true);
        expect(getComputedStyle(curtain).pointerEvents).toBe('none');
        expect(getComputedStyle(host).pointerEvents).toBe('none');
    });

    it('only the stall buttons take a click', () => {
        loading.begin('ClubScene', { retry: vi.fn(), exit: vi.fn() });
        loading.fail('ClubScene');
        const host = render();
        const actions = host.querySelector<HTMLElement>('.actions')!;
        expect(getComputedStyle(host.querySelector<HTMLElement>('.curtain')!).pointerEvents).toBe('none');
        expect(getComputedStyle(actions).pointerEvents).toBe('auto');
        expect(actions.querySelectorAll('button')).toHaveLength(2);
    });

    describe('with no language pack, on the real page (PMD-ONLINE-HZ)', () => {
        const inline = /<script type="application\/json" id="pmd-boot-notice-text">[\s\S]*?<\/script>/
            .exec(readFileSync('src/index.html', 'utf8'))![0];
        const page = document.createElement('div');

        beforeEach(() => {
            page.innerHTML = inline;
            document.body.append(page);
        });
        afterEach(() => page.remove());

        it("says the boot notice's words in the player's language, and leaves out the button it has none for", () => {
            TestBed.inject(UiSettingsService).setLanguage('es');
            loading.begin('PersonalityQuizScene', { retry: vi.fn(), exit: vi.fn() });
            loading.fail('PersonalityQuizScene');
            const host = render();
            expect(host.querySelector('.line')?.textContent?.trim()).toBe(ES.boot_notice.stuck);
            expect([...host.querySelectorAll('.actions button')].map(button => button.textContent?.trim()))
                .toEqual([ES.boot_notice.retry]);
            expect(host.querySelector('.curtain')?.getAttribute('lang')).toBe('es');
            expect(host.textContent).not.toContain('story.loading');
        });

        it('keeps its own words and both buttons once there is a pack', () => {
            const words = TestBed.inject(TranslationService) as { instant: (key: string) => string };
            words.instant = key => `[${key}]`;
            loading.begin('PersonalityQuizScene', { retry: vi.fn(), exit: vi.fn() });
            loading.fail('PersonalityQuizScene');
            const host = render();
            expect([...host.querySelectorAll('.actions button')].map(button => button.textContent?.trim()))
                .toEqual(['[story.loading.retry]', '[story.loading.exit]']);
            expect(host.querySelector('.curtain')?.hasAttribute('lang')).toBe(false);
        });
    });

    it('renders nothing once the curtain is up', async () => {
        loading.begin('PlotScene');
        const arrived = loading.arrive('PlotScene');
        await vi.advanceTimersByTimeAsync(1_000);
        await arrived;
        expect(render().querySelector('.curtain')).toBeNull();
    });

    it('shows a town place once, on the card, and announces it once with the status (playtest 2026-11-04)', async () => {
        loading.begin('PlotScene', { title: { place: { text: 'West Camp' } } });
        const fixture = TestBed.createComponent(SceneLoadingCurtainComponent);
        fixture.detectChanges();
        await vi.advanceTimersByTimeAsync(BALANCE.sceneLoading.indicatorAfterMs + 1);
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const card = host.querySelector<HTMLElement>('.card')!;
        const status = host.querySelector<HTMLElement>('[role="status"]')!;
        const line = status.querySelector<HTMLElement>('.line')!;
        // On screen: the name on the card, and a status line without it.
        const shown = [...line.childNodes]
            .filter(node => node.nodeType === Node.TEXT_NODE)
            .map(node => node.textContent ?? '').join('').trim();
        expect(card.textContent?.trim()).toBe('West Camp');
        expect(shown).toBe('story.loading.status.loading');
        // To a screen reader: the card is hidden and the live region says it all, once.
        expect(card.getAttribute('aria-hidden')).toBe('true');
        expect(status.textContent?.replace(/\s+/g, ' ').trim()).toBe('West Camp. story.loading.status.loading');
        expect(status.querySelector('.sr-only')?.textContent?.trim()).toBe('West Camp.');
    });

    it("leaves a dungeon floor's name out of the status line: the log announces its card", async () => {
        loading.begin('DungeonScene', { title: { place: { text: 'Tiny Woods' }, detail: { text: 'B2F' } } });
        const fixture = TestBed.createComponent(SceneLoadingCurtainComponent);
        fixture.detectChanges();
        await vi.advanceTimersByTimeAsync(BALANCE.sceneLoading.indicatorAfterMs + 1);
        fixture.detectChanges();
        const status = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('[role="status"]')!;
        expect(status.textContent?.trim()).toBe('story.loading.status.loading');
        expect(status.querySelector('.sr-only')).toBeNull();
    });

    it("puts a region's icon over the card, decorative, only when the title names a region (doc 69 R4)", () => {
        loading.begin('DungeonScene', {
            title: { place: { text: 'Tiny Woods' }, detail: { text: 'B2F' }, regionId: 'the-hometown-wilds' },
        });
        const svg = render().querySelector('.card app-region-icon svg')!;
        expect(svg.getAttribute('data-icon')).toBe('the-hometown-wilds');
        expect(svg.getAttribute('aria-hidden')).toBe('true');
        loading.clear();
        loading.begin('ClubScene', { title: { place: { key: 'story.loading.place.club' } } });
        expect(render().querySelector('.card app-region-icon')).toBeNull();
    });

    it("draws the card in the game's face, not the browser's serif (hub UI audit 2026-11-06)", () => {
        loading.begin('HubWorldScene', { title: { place: { key: 'story.loading.place.hub' } } });
        const curtain = render().querySelector<HTMLElement>('.curtain')!;
        expect(getComputedStyle(curtain).fontFamily).toContain('--ui-font-family');
    });

    it('takes the words off in the opening share of the lift, so no name hangs over the scene', async () => {
        loading.begin('HubWorldScene', { title: { place: { key: 'story.loading.place.hub' } } });
        const fixture = TestBed.createComponent(SceneLoadingCurtainComponent);
        fixture.detectChanges();
        void loading.arrive('HubWorldScene');
        await vi.advanceTimersByTimeAsync(0);
        fixture.detectChanges();
        const curtain = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('.curtain')!;
        expect(curtain.classList.contains('revealing')).toBe(true);
        const fade = BALANCE.sceneLoading.fadeInMs;
        expect(curtain.style.getPropertyValue('--curtain-fade-ms')).toBe(`${fade}ms`);
        expect(curtain.style.getPropertyValue('--curtain-card-lift-ms')).toBe(`${fade * BALANCE.sceneLoading.cardLiftShare}ms`);
        expect(BALANCE.sceneLoading.cardLiftShare).toBeLessThan(1);
    });

    /**
     * The keyboard and controller walk of every state (doc 66 §2, "Input"),
     * against real tab stops on both sides of the curtain: a HUD button the
     * scene under it mounted before it, and a canvas sibling after it (the
     * chat, the touch deck). Tab is walked the way a browser walks it,
     * through every tab stop in document order, so the CDK trap's anchors
     * are crossed exactly as they would be on a page.
     */
    describe('keyboard and pad', () => {
        let hud: HTMLButtonElement;
        let after: HTMLButtonElement;

        beforeEach(() => {
            hud = document.createElement('button');
            hud.textContent = 'HUD under the curtain';
            after = document.createElement('button');
            after.textContent = 'canvas sibling';
            document.body.prepend(hud);
            document.body.append(after);
        });

        afterEach(() => {
            hud.remove();
            after.remove();
        });

        function mount() {
            const fixture = TestBed.createComponent(SceneLoadingCurtainComponent);
            fixture.detectChanges();
            // The tab stop after the curtain stays after it in document order.
            document.body.append(after);
            const host = fixture.nativeElement as HTMLElement;
            const update = () => fixture.detectChanges();
            return { fixture, host, update, buttons: () => [...host.querySelectorAll<HTMLButtonElement>('.actions button')] };
        }

        /** Sequential focus navigation, as the browser does it. */
        function tab(shift = false): void {
            const stops = [...document.querySelectorAll<HTMLElement>('button, [tabindex]')]
                .filter(el => el.tabIndex >= 0 && !(el as HTMLButtonElement).disabled);
            const at = stops.indexOf(document.activeElement as HTMLElement);
            const next = shift ? (at <= 0 ? stops.length - 1 : at - 1) : (at + 1) % stops.length;
            stops[next].focus();
        }

        function press(action: string): void {
            pad.next({ type: 'down', action, button: 0, device: LibGamepadInputDevice.GAMEPAD, timestamp: 0 });
        }

        function stallWith(options: Pick<BeginLoading, 'retry' | 'exit' | 'exitLabel'>, target = 'ClubScene') {
            hud.focus();
            loading.begin(target, { title: { place: { key: 'story.loading.place.club' } }, ...options });
            const view = mount();
            loading.fail(target);
            view.update();
            return view;
        }

        it('normal: a curtain that is only loading takes no focus and offers no tab stop', async () => {
            hud.focus();
            loading.begin('PlotScene', { title: { place: { text: 'West Camp' } }, retry: vi.fn(), exit: vi.fn() });
            const { host, update } = mount();
            for (const ms of [BALANCE.sceneLoading.indicatorAfterMs, BALANCE.sceneLoading.slowAfterMs]) {
                await vi.advanceTimersByTimeAsync(ms);
                update();
                expect(loading.status()).not.toBe('stalled');
                expect(document.activeElement).toBe(hud);
                expect(host.querySelectorAll('button, [tabindex]')).toHaveLength(0);
            }
            // The pad has nothing to walk either.
            press('loadingCurtainRight');
            press('loadingCurtainSelect');
            expect(document.activeElement).toBe(hud);
        });

        it('normal, offline: the copy changes and focus still stays put', () => {
            TestBed.resetTestingModule();
            TestBed.configureTestingModule({
                imports: [SceneLoadingCurtainComponent],
                providers: [
                    { provide: CONNECTION_HEALTH, useValue: signal('offline') },
                    { provide: TranslationService, useValue: { instant: (key: string) => key } },
                    { provide: LibGamepadService, useValue: {
                        registerAction: vi.fn(), unregisterAction: vi.fn(), buttonEvents: () => pad,
                    } },
                    { provide: InteractivityChecker, useValue: CHECKER },
                ],
            });
            loading = TestBed.inject(SceneLoadingService);
            hud.focus();
            loading.begin('PlotScene', { retry: vi.fn(), exit: vi.fn() });
            const { host } = mount();
            expect(loading.status()).toBe('offline');
            expect(document.activeElement).toBe(hud);
            expect(host.querySelector('.actions')).toBeNull();
        });

        it('stalled: focus lands on Try again, the first action, with the game ring', () => {
            const { buttons } = stallWith({ retry: vi.fn(), exit: vi.fn() });
            const [retry, exit] = buttons();
            expect(retry.textContent?.trim()).toBe('story.loading.retry');
            expect(exit.textContent?.trim()).toBe('story.loading.exit');
            expect(document.activeElement).toBe(retry);
            // Visible: a libGameBtn draws the gold inset `:focus` ring itself
            // (dialog-focus-indicator.spec.ts holds the ring), and nothing
            // here opts the button out of it or parks focus on a ringless panel.
            expect(retry.classList.contains('lib-game-btn')).toBe(true);
            expect(retry.closest('[data-lib-focus-target], [aria-hidden="true"]')).toBeNull();
        });

        it('stalled with only the way out (the dungeon): focus lands on Main menu', () => {
            const { buttons } = stallWith({ exit: vi.fn() }, 'DungeonScene');
            expect(buttons()).toHaveLength(1);
            expect(document.activeElement).toBe(buttons()[0]);
            tab();
            expect(document.activeElement).toBe(buttons()[0]);
            tab(true);
            expect(document.activeElement).toBe(buttons()[0]);
        });

        it('stalled: Tab and Shift+Tab stay on the two buttons, never the HUD under or the page after', () => {
            const { buttons } = stallWith({ retry: vi.fn(), exit: vi.fn() });
            const [retry, exit] = buttons();
            const seen: Element[] = [];
            for (let i = 0; i < 6; i++) {
                tab();
                seen.push(document.activeElement!);
            }
            expect(seen).toEqual([exit, retry, exit, retry, exit, retry]);
            seen.length = 0;
            for (let i = 0; i < 4; i++) {
                tab(true);
                seen.push(document.activeElement!);
            }
            expect(seen).toEqual([exit, retry, exit, retry]);
        });

        it('stalled: Enter and Space press the focused button, and the game does not cancel either key', () => {
            const retry = vi.fn();
            const exit = vi.fn();
            const { buttons } = stallWith({ retry, exit });
            for (const key of ['Enter', ' '] as const) {
                const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
                buttons()[0].dispatchEvent(event);
                expect(domOwnsKey(event)).toBe(true);
            }
            tab();
            expect(pressActivationKey(document.activeElement as HTMLElement, ' ')).toBe(true);
            expect(exit).toHaveBeenCalledTimes(1);
            expect(retry).not.toHaveBeenCalled();
        });

        it('stalled: Enter on Try again restarts, and focus returns to where it was once the buttons go', () => {
            const retry = vi.fn();
            const { buttons, update } = stallWith({ retry, exit: vi.fn() });
            expect(pressActivationKey(buttons()[0], 'Enter')).toBe(true);
            expect(retry).toHaveBeenCalledTimes(1);
            update();
            expect(buttons()).toHaveLength(0);
            expect(document.activeElement).toBe(hud);
            // A second failure takes focus again, and gives it back again.
            loading.fail('ClubScene');
            update();
            expect(document.activeElement).toBe(buttons()[0]);
            loading.clear();
            update();
            expect(document.activeElement).toBe(hud);
        });

        it('stalled: Main menu clears the curtain and focus returns', () => {
            const exit = vi.fn();
            const { host, buttons, update } = stallWith({ retry: vi.fn(), exit });
            tab();
            expect(pressActivationKey(document.activeElement as HTMLElement, 'Enter')).toBe(true);
            expect(exit).toHaveBeenCalledTimes(1);
            update();
            expect(host.querySelector('.curtain')).toBeNull();
            expect(buttons()).toHaveLength(0);
            expect(document.activeElement).toBe(hud);
        });

        it('failed and left alone: the time limit lifts the curtain and focus returns', async () => {
            const { host, update } = stallWith({ retry: vi.fn(), exit: vi.fn() });
            loading.markCreated('ClubScene');
            expect(document.activeElement).toBe(host.querySelector('.actions button'));
            await vi.advanceTimersByTimeAsync(BALANCE.sceneLoading.timeLimitMs);
            update();
            expect(host.querySelector('.actions')).toBeNull();
            expect(document.activeElement).toBe(hud);
            await vi.advanceTimersByTimeAsync(BALANCE.sceneLoading.fadeInMs + 1);
            update();
            expect(host.querySelector('.curtain')).toBeNull();
        });

        it("stalled: the way out says the opener's exitLabel instead of Main menu", () => {
            const exit = vi.fn();
            const { buttons } = stallWith({ exit, exitLabel: { key: 'story.loading.exit_town' } }, 'DungeonScene');
            expect(buttons().map(button => button.textContent?.trim())).toEqual(['story.loading.exit_town']);
            expect(pressActivationKey(buttons()[0], 'Enter')).toBe(true);
            expect(exit).toHaveBeenCalledTimes(1);
        });

        it("onExpire 'stall': at the time limit the buttons come up over the live scene, and stay", async () => {
            hud.focus();
            loading.begin('DungeonScene', { exit: vi.fn(), onExpire: 'stall' });
            loading.markCreated('DungeonScene');
            const { host, buttons, update } = mount();
            await vi.advanceTimersByTimeAsync(BALANCE.sceneLoading.timeLimitMs);
            update();
            expect(host.querySelector('.curtain')?.classList.contains('revealing')).toBe(false);
            expect(host.querySelector('.status .line')?.textContent?.trim()).toBe('story.loading.status.stalled');
            expect(buttons().map(button => button.textContent?.trim())).toEqual(['story.loading.exit']);
            expect(document.activeElement).toBe(buttons()[0]);
            await vi.advanceTimersByTimeAsync(BALANCE.sceneLoading.timeLimitMs);
            update();
            expect(buttons()).toHaveLength(1);
        });

        it('a stall while the game loop runs offers no Reload', () => {
            const { buttons } = stallWith({ retry: vi.fn(), exit: vi.fn() });
            expect(buttons().map(button => button.textContent?.trim())).toEqual(['story.loading.retry', 'story.loading.exit']);
        });

        it('the game loop stopped: Reload alone, focused, says why, and reloads by key and by pad', () => {
            hud.focus();
            loading.begin('DungeonScene', { retry: vi.fn(), exit: vi.fn() });
            const { host, buttons, update } = mount();
            expect(buttons()).toHaveLength(0);
            loading.loopStopped();
            update();
            expect(host.querySelector('.status .line')?.textContent?.trim()).toBe('story.loading.status.stopped');
            expect(buttons().map(button => button.textContent?.trim())).toEqual(['story.loading.reload']);
            const [reload] = buttons();
            expect(reload.classList.contains('lib-game-btn')).toBe(true);
            expect(document.activeElement).toBe(reload);
            expect(pressActivationKey(reload, 'Enter')).toBe(true);
            expect(reloadPage).toHaveBeenCalledTimes(1);
            press('loadingCurtainSelect');
            expect(reloadPage).toHaveBeenCalledTimes(2);
        });

        it('pad: the D-pad walks the buttons, A presses the focused one', () => {
            const retry = vi.fn();
            const exit = vi.fn();
            const { buttons } = stallWith({ retry, exit });
            const [first, second] = buttons();
            press('loadingCurtainRight');
            expect(document.activeElement).toBe(second);
            press('loadingCurtainRight');
            expect(document.activeElement).toBe(second);
            press('loadingCurtainLeft');
            expect(document.activeElement).toBe(first);
            press('loadingCurtainLeft');
            expect(document.activeElement).toBe(first);
            press('loadingCurtainSelect');
            expect(retry).toHaveBeenCalledTimes(1);
            expect(exit).not.toHaveBeenCalled();
        });

        it('pad: from focus clicked away under the curtain, A presses nothing and the D-pad brings focus back', () => {
            const retry = vi.fn();
            const exit = vi.fn();
            const { buttons } = stallWith({ retry, exit });
            // A pointer click passes through the curtain (§6) and can focus the HUD.
            hud.focus();
            press('loadingCurtainSelect');
            expect(retry).not.toHaveBeenCalled();
            expect(exit).not.toHaveBeenCalled();
            press('loadingCurtainRight');
            expect(document.activeElement).toBe(buttons()[0]);
        });

        it('pad: Main menu by A, and focus returns', () => {
            const exit = vi.fn();
            const { buttons, update } = stallWith({ retry: vi.fn(), exit });
            press('loadingCurtainRight');
            press('loadingCurtainSelect');
            expect(exit).toHaveBeenCalledTimes(1);
            update();
            expect(buttons()).toHaveLength(0);
            expect(document.activeElement).toBe(hud);
        });
    });
});
