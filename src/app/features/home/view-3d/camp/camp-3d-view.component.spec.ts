import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CAMP_3D } from '../../config/camp-3d.config';
import { HOME_3D_WALK } from '../../config/home-3d-walk.config';
import { GRAPHICS } from '../../../../shared/config/graphics.config';
import { DEFAULT_GRAPHICS_LIMITS, graphicsPreset } from '../../../../shared/lib/graphics/graphics-settings';
import { STAGE_SET_CAMERA } from '../../../../shared/config/stage-set-camera.config';
import { campTestField } from '../../../../../testing/camp-3d-field';
import { CAMP_FACTS, campFrame, destroyCamp3dView, renderCamp3dView, type Camp3dViewRig } from '../../../../../testing/camp-3d-view-harness';
import { keyEchoTranslation } from '../../../../../testing/fakes/translation';
import { View3dTouchService } from '../../../../core/services/touch-device/view-3d-touch.service';
import { CAMP_3D_LOT_SIGN_CHIP_LIFT } from './camp-3d-lot-signs';
import { signLabelFade } from '../../ui/view-3d-hint/view-3d-label-placement';
import { campTimeAtMinute, type CampTimeBlend } from './camp-time-of-day';
import { PANEL_DECORATE, PANEL_TO_2D } from './camp-3d-view.component';
import { View3dHudPanelService } from '../../services/view-3d-hud-panel.service';

/**
 * The camp's 3D view (ticket #3303, B3D-10): its mount in place over a
 * simulating Phaser, the chips it projects from the plot's frame, its
 * camera buttons, Settings → Video applied live and Auto's guess, probe and
 * watch (#3531), the lost context's way out, and its probe.
 * The scene is a fake at the GPU boundary (`camp-3d-view-harness.ts`); what
 * the scene draws is `camp-3d-scene.spec.ts`'s.
 */

const start = STAGE_SET_CAMERA.stops.indexOf(STAGE_SET_CAMERA.startAzimuth);

describe('Camp3dViewComponent (ticket #3303, B3D-10)', () => {
    let rig: Camp3dViewRig | undefined;

    beforeEach(() => {
        vi.stubGlobal('ResizeObserver', class {
            observe = vi.fn();
            disconnect = vi.fn();
        });
    });

    afterEach(() => {
        destroyCamp3dView(rig);
        rig = undefined;
        TestBed.resetTestingModule();
        vi.unstubAllGlobals();
        vi.useRealTimers();
        delete (window as unknown as { __pmdTestApi?: unknown }).__pmdTestApi;
    });

    describe('mounting', () => {
        it('builds the camp on its heightmap and the plot\'s facts, with Phaser simulating behind a hidden canvas', async () => {
            rig = await renderCamp3dView({ translation: keyEchoTranslation() });
            // Counted once the view starts (its inputs are in), before anything is built.
            rig.fixture.detectChanges();
            expect(rig.attach).toHaveBeenCalledOnce();
            expect(rig.createScene).not.toHaveBeenCalled();
            await rig.settle();
            expect(rig.attach).toHaveBeenCalledOnce();
            expect(rig.loadField).toHaveBeenCalledWith('forest');
            expect(rig.createScene).toHaveBeenCalledOnce();
            const options = rig.scene().options;
            expect(options.source.facts().terrainId).toBe('forest');
            expect(options.source.frame()).toEqual(campFrame());
            expect(options.field.cols).toBe(campTestField().cols);
            expect(options.gardenDay).toBe('2026-11-02');
            // The settings are asked for once the context exists (High is the chosen preset here).
            expect(rig.scene().currentGraphics).toEqual(graphicsPreset('high'));
            expect(options.limits).toEqual(DEFAULT_GRAPHICS_LIMITS);
            // The library reads the tier manifest and the 2D camp's prefetched bytes through the shared service.
            expect(typeof options.models?.manifest).toBe('function');
            expect(options.models?.prefetched).toBeDefined();
            expect(rig.scene().start).toHaveBeenCalledOnce();
            // The first frame counts as drawn only once the house and the yard
            // have their models (owner 2026-11-05: no 2D-art house before the 3D one).
            expect(rig.scene().propsSettled).toHaveBeenCalledOnce();
            expect(rig.holdFirstFrame).toHaveBeenCalledExactlyOnceWith(rig.scene().propsSettled.mock.results[0]?.value, HOME_3D_WALK.firstFrameSettleMs);
            expect(rig.holdFirstFrame.mock.invocationCallOrder[0]).toBeLessThan(rig.scene().start.mock.invocationCallOrder[0]);
            // Phaser keeps stepping, headless; its canvas is hidden, never destroyed.
            expect(rig.game.loop.callback).not.toBe(rig.ownStep);
            rig.game.loop.callback(0, 16);
            expect(rig.game.headlessStep).toHaveBeenCalled();
            expect(rig.game.canvas.style.visibility).toBe('hidden');
            expect(rig.el.querySelector('.status')).toBeNull();
            expect(rig.lost).not.toHaveBeenCalled();
        });

        it('says it is building until the heightmap lands', async () => {
            let land: (field: ReturnType<typeof campTestField>) => void = () => undefined;
            rig = await renderCamp3dView({ translation: keyEchoTranslation(), field: () => new Promise(resolve => { land = resolve; }) });
            await rig.settle();
            expect(rig.el.querySelector('[role="status"]')?.textContent).toContain('story.home.view3d.camp.loading');
            expect(rig.createScene).not.toHaveBeenCalled();
            land(campTestField());
            await rig.settle();
            expect(rig.createScene).toHaveBeenCalledOnce();
            // Gone: what stays is the step-down notice's region, empty.
            expect(rig.el.querySelector('.status')).toBeNull();
            expect(rig.el.querySelector('[role="status"]')?.textContent?.trim()).toBe('');
        });

        it('takes the town\'s clock as the camp\'s time of day: at 22:00 the night row whole', async () => {
            rig = await renderCamp3dView({ translation: keyEchoTranslation(), phaseHour: 22 });
            await rig.settle();
            expect(rig.scene().options.timeOfDay).toEqual({ day: 0, golden: 0, night: 1 });
        });

        it('on the way out disposes the scene and wakes Phaser BEFORE it reports itself gone', async () => {
            rig = await renderCamp3dView({ translation: keyEchoTranslation() });
            await rig.settle();
            const scene = rig.scene();
            const order: string[] = [];
            scene.dispose.mockImplementation(() => order.push('dispose'));
            rig.detach.mockImplementation(() => {
                order.push(`detach:${rig!.game.loop.callback === rig!.ownStep ? 'awake' : 'headless'}`);
            });
            destroyCamp3dView(rig);
            expect(order).toEqual(['dispose', 'detach:awake']);
            expect(rig.game.canvas.style.visibility).toBe('visible');
            rig = undefined;
        });
    });

    describe('the way back to 2D when it cannot draw', () => {
        it('a lost context disposes, wakes Phaser and says so, once', async () => {
            rig = await renderCamp3dView({ translation: keyEchoTranslation() });
            await rig.settle();
            rig.scene().options.onContextLost();
            rig.scene().options.onContextLost();
            expect(rig.scene().dispose).toHaveBeenCalledOnce();
            expect(rig.game.loop.callback).toBe(rig.ownStep);
            expect(rig.game.canvas.style.visibility).toBe('visible');
            expect(rig.lost).toHaveBeenCalledOnce();
        });

        it('a throwing frame is reported, then takes the same way out', async () => {
            rig = await renderCamp3dView({ translation: keyEchoTranslation() });
            await rig.settle();
            const error = new Error('frame');
            rig.scene().options.onFrameError(error);
            expect(rig.reported).toHaveBeenCalledWith('camp-3d/frame', error);
            expect(rig.lost).toHaveBeenCalledOnce();
        });

        it('a heightmap that will not load is reported, builds nothing and leaves Phaser alone', async () => {
            const error = new Error('404');
            rig = await renderCamp3dView({ translation: keyEchoTranslation(), field: () => Promise.reject(error) });
            await rig.settle();
            expect(rig.reported).toHaveBeenCalledWith('camp-3d/heightmap', error);
            expect(rig.createScene).not.toHaveBeenCalled();
            expect(rig.game.loop.callback).toBe(rig.ownStep);
            expect(rig.lost).toHaveBeenCalledOnce();
        });

        it('a scene that throws while it builds is a lost context too', async () => {
            rig = await renderCamp3dView({ translation: keyEchoTranslation() });
            rig.createScene.mockImplementation(() => { throw new Error('no WebGL'); });
            vi.spyOn(console, 'error').mockImplementation(() => undefined);
            await rig.settle();
            expect(rig.lost).toHaveBeenCalledOnce();
            expect(rig.game.loop.callback).toBe(rig.ownStep);
        });

        it('with no camp to show, it builds nothing and says so', async () => {
            rig = await renderCamp3dView({ translation: keyEchoTranslation(), facts: null });
            await rig.settle();
            expect(rig.loadField).not.toHaveBeenCalled();
            expect(rig.lost).toHaveBeenCalledOnce();
        });
    });

    describe('the frame', () => {
        it('floats the prompt and a chat line over the canvas where the camera drew them, whole px', async () => {
            rig = await renderCamp3dView({ translation: keyEchoTranslation() });
            await rig.settle();
            rig.frame.set(campFrame({
                prompt: { text: '[E] Craft', x: 150, y: 120 },
                chat: [{ speaker: 'self', text: 'hi' }, { speaker: 'friend', text: 'yo' }, { speaker: 'gone', text: 'lost' }],
            }));
            rig.draw();
            const prompt = rig.el.querySelector<HTMLElement>('.prompt-chip')!;
            expect(prompt.querySelector('.words')?.textContent).toBe('Craft');
            expect(prompt.querySelector('lib-game-glyph')?.textContent?.trim()).toBe('E');
            expect(prompt.getAttribute('aria-hidden')).toBe('true');
            expect(rig.scene().plotToCanvas).toHaveBeenCalledWith(150, 120, CAMP_3D.promptLiftWorld, expect.any(Number), expect.any(Number));
            expect(prompt.style.left).toBe('150px');
            // The point (95) is below the leader's head (136 - 87.5): the
            // chip's foot goes over the head instead, never on the walker.
            expect(rig.scene().plotToCanvas).toHaveBeenCalledWith(120, 136, CAMP_3D.chatHeadWorld, expect.any(Number), expect.any(Number));
            expect(prompt.style.top).toBe(`${Math.round(136 - CAMP_3D.chatHeadWorld * 100 - 4)}px`);
            const chips = [...rig.el.querySelectorAll<HTMLElement>('.chat-chip')];
            // A speaker the frame does not carry is skipped.
            expect(chips.map(chip => chip.textContent)).toEqual(['hi', 'yo']);
            expect(chips.every(chip => chip.getAttribute('aria-hidden') === 'true')).toBe(true);
            expect(chips[0].style.left).toBe('120px');
            expect(chips[1].style.left).toBe('200px');
            rig.frame.set(campFrame());
            rig.draw();
            expect(rig.el.querySelector('.prompt-chip')).toBeNull();
            expect(rig.el.querySelectorAll('.chat-chip')).toHaveLength(0);
        });

        it("keeps the camera's black over the camp once the plot's frame is gone: the road home never shows the camp again (owner playtest 2026-11-21)", async () => {
            rig = await renderCamp3dView({ translation: keyEchoTranslation() });
            await rig.settle();
            const shade = rig.el.querySelector<HTMLElement>('.screen-shade')!;
            // The road's fade-out, mirrored over the canvas.
            rig.frame.set(campFrame({ shade: { alpha: 0.5, color: 'rgb(0, 0, 0)' } }));
            rig.draw();
            expect(shade.style.opacity).toBe('0.5');
            rig.frame.set(campFrame({ shade: { alpha: 1, color: 'rgb(0, 0, 0)' } }));
            rig.draw();
            expect(shade.style.opacity).toBe('1');
            // `leavePlot`: the source goes at once, the view a change
            // detection later, and the loop draws in between.
            rig.frame.set(null);
            rig.draw();
            rig.draw();
            expect(shade.style.opacity).toBe('1');
            // A frame whose camera has faded back in is what lifts it.
            rig.frame.set(campFrame());
            rig.draw();
            expect(shade.style.opacity).toBe('0');
        });

        it("lands the road home's fade on black as the plot is left, though no frame it drew carried the last step (camp-3d-default e2e, 2026-11-22)", async () => {
            rig = await renderCamp3dView({ translation: keyEchoTranslation() });
            await rig.settle();
            const shade = rig.el.querySelector<HTMLElement>('.screen-shade')!;
            // The frame order Phaser gives the road: the view draws the fade
            // up to its second-to-last step; the next step sets alpha 1 and
            // emits FADE_OUT_COMPLETE, whose handler leaves the plot before
            // the view draws again. Its next frame is null, and the cover
            // the plot was left under is the camera's 1.
            rig.frame.set(campFrame({ shade: { alpha: 0.97, color: 'rgb(0, 0, 0)' } }));
            rig.draw();
            expect(shade.style.opacity).toBe('0.97');
            rig.frame.set(null);
            rig.parting.set({ shade: { alpha: 1, color: 'rgb(0, 0, 0)' } });
            rig.draw();
            expect(shade.style.opacity).toBe('1');
            rig.draw();
            expect(shade.style.opacity).toBe('1');
        });

        it('with no frame and no cover to leave under, holds the shade where the last frame put it', async () => {
            rig = await renderCamp3dView({ translation: keyEchoTranslation() });
            await rig.settle();
            const shade = rig.el.querySelector<HTMLElement>('.screen-shade')!;
            rig.frame.set(campFrame({ shade: { alpha: 0.4, color: 'rgb(0, 0, 0)' } }));
            rig.draw();
            rig.frame.set(null);
            rig.draw();
            expect(shade.style.opacity).toBe('0.4');
        });

        it('words each standing slot sign over its top, and follows the 2D road as a slot sells (doc 76 P4)', async () => {
            const lotSigns = [
                { slot: 0, x: 60, y: 200, label: 'For sale: plot 1' },
                { slot: 1, x: 100, y: 200, label: null },
                { slot: 2, x: 140, y: 200, label: 'For sale: plot 3' },
            ];
            rig = await renderCamp3dView({ translation: keyEchoTranslation(), facts: { ...CAMP_FACTS, lotSigns } });
            await rig.settle();
            // The leader a cell or so south of slot 1's sign, and slot 3's a
            // good six cells off: only the near sign is worded.
            const leader = (x: number, y: number) => ({ ...campFrame().leader, x, y });
            // A source with no word on them: the facts' words, and a slot not yet standing has none.
            rig.frame.set(campFrame({ leader: leader(60, 260) }));
            rig.draw();
            const words = () => [...rig!.el.querySelectorAll<HTMLElement>('.sign-chip')].map(chip => chip.querySelector('.words')?.textContent);
            expect(words()).toEqual(['For sale: plot 1']);
            const chip = rig.el.querySelector<HTMLElement>('.sign-chip')!;
            expect(chip.getAttribute('aria-hidden')).toBe('true');
            expect(chip.getAttribute('data-kind')).toBe('sign');
            // No key on a sign: it is not a thing to press.
            expect(chip.querySelector('lib-game-glyph')).toBeNull();
            expect(rig.scene().plotToCanvas).toHaveBeenCalledWith(60, 200, CAMP_3D_LOT_SIGN_CHIP_LIFT, expect.any(Number), expect.any(Number));
            expect(chip.style.left).toBe('60px');
            // Over the sign's top, which is already well over the walker's head.
            expect(chip.style.top).toBe(`${Math.round(200 - CAMP_3D_LOT_SIGN_CHIP_LIFT * 100)}px`);
            expect(chip.style.opacity).toBe('');
            // The road read late stands the middle sign; slot 3 sold meanwhile.
            // From between them, all three are worded, the outer two fading.
            rig.frame.set(campFrame({ leader: leader(100, 260), lotSigns: [
                { slot: 0, label: 'For sale: plot 1' }, { slot: 1, label: 'For sale: plot 2' }, { slot: 2, label: 'Team Ember' },
            ] }));
            rig.draw();
            expect(words()).toEqual(['For sale: plot 1', 'For sale: plot 2', 'Team Ember']);
            const opacities = [...rig.el.querySelectorAll<HTMLElement>('.sign-chip')].map(sign => sign.style.opacity);
            expect(opacities).toEqual([String(signLabelFade(Math.hypot(40, 60) / 16)), '', String(signLabelFade(Math.hypot(40, 60) / 16))]);
            expect(Number(opacities[0])).toBeGreaterThan(0);
            expect(Number(opacities[0])).toBeLessThan(1);
            // The prompt names slot 2's sign: its words step aside for the prompt's.
            rig.frame.set(campFrame({ leader: leader(100, 260), prompt: { text: '[E] For sale: plot 2', x: 100, y: 200 }, lotSigns: [
                { slot: 0, label: 'For sale: plot 1' }, { slot: 1, label: 'For sale: plot 2' }, { slot: 2, label: 'Team Ember' },
            ] }));
            rig.draw();
            expect(words()).toEqual(['For sale: plot 1', 'Team Ember']);
            expect(rig.el.querySelector('.prompt-chip .words')?.textContent).toBe('For sale: plot 2');
            // The road stops showing them (a camp with no host): the words go with the signs.
            rig.frame.set(campFrame({ leader: leader(100, 260), lotSigns: [] }));
            rig.draw();
            expect(words()).toEqual([]);
        });

        it("raises a sign's words over the walker's head when the walker stands behind the sign", async () => {
            const lotSigns = [{ slot: 0, x: 60, y: 200, label: 'For sale: plot 1' }];
            rig = await renderCamp3dView({ translation: keyEchoTranslation(), facts: { ...CAMP_FACTS, lotSigns } });
            await rig.settle();
            // Three cells north of the sign: on screen the walker's head is
            // over the sign's top, and the words would hang across the body.
            rig.frame.set(campFrame({ leader: { ...campFrame().leader, x: 60, y: 150 } }));
            rig.draw();
            const chip = rig.el.querySelector<HTMLElement>('.sign-chip')!;
            const head = 150 - CAMP_3D.chatHeadWorld * 100;
            expect(chip.style.top).toBe(`${Math.round(Math.min(200 - CAMP_3D_LOT_SIGN_CHIP_LIFT * 100, head - 4))}px`);
            expect(Number.parseFloat(chip.style.top)).toBeLessThan(head);
        });

        it('keeps the prompt on its point when that is already above the walker\'s head', async () => {
            rig = await renderCamp3dView({ translation: keyEchoTranslation() });
            await rig.settle();
            rig.frame.set(campFrame({ prompt: { text: '[E] Door', x: 120, y: 20 } }));
            rig.draw();
            const prompt = rig.el.querySelector<HTMLElement>('.prompt-chip')!;
            expect(prompt.style.top).toBe(`${Math.round(20 - CAMP_3D.promptLiftWorld * 100)}px`);
        });

        it('asks the town\'s clock for the time of day now and then, not every frame', async () => {
            rig = await renderCamp3dView({ translation: keyEchoTranslation() });
            await rig.settle();
            rig.draw();
            rig.draw();
            expect(rig.scene().setTimeOfDay).toHaveBeenCalledOnce();
            // Noon on the town's clock: the day row, warming toward golden hour on the town's curve.
            const blend = rig.scene().setTimeOfDay.mock.calls[0][0] as CampTimeBlend;
            expect(blend).toEqual(campTimeAtMinute(12 * 60));
            expect(blend.day).toBeGreaterThan(0.75);
            expect(blend.golden).toBeGreaterThan(0.1);
            expect(blend.night).toBe(0);
        });
    });

    describe('the camera', () => {
        it('every button steps its gesture on the stage-set camera', async () => {
            rig = await renderCamp3dView({ translation: keyEchoTranslation() });
            await rig.settle();
            const camera = rig.scene().stageCamera;
            const button = (name: string) => rig!.el.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`)!;
            button('story.home.view3d.camp.turn-right').click();
            expect(camera.stop).toBe(start + 1);
            button('story.home.view3d.camp.turn-left').click();
            button('story.home.view3d.camp.turn-left').click();
            expect(camera.stop).toBe(start - 1);
            const from = camera.goal.dist;
            button('story.home.view3d.camera.zoom-in').click();
            expect(camera.goal.dist).toBe(from - STAGE_SET_CAMERA.zoomPerPress);
            button('story.home.view3d.camera.zoom-out').click();
            rig.el.querySelector<HTMLButtonElement>('button[data-command="recentre"]')!.click();
            expect(camera.stop).toBe(start);
        });

        it("reports the camera it drew to the walker after each frame, and none on its way out (doc 77 §6, W1)", async () => {
            rig = await renderCamp3dView({ translation: keyEchoTranslation() });
            await rig.settle();
            const camera = rig.scene().stageCamera;
            rig.draw();
            // The camera itself, so the walk reads its azimuth and the yard's Decorate its framing.
            expect(rig.reportCamera).toHaveBeenLastCalledWith(camera);
            expect(camera.azimuth).toBe(STAGE_SET_CAMERA.startAzimuth);
            camera.turn(1);
            // The pose the screen shows, not the goal: the turn lands on the next step.
            camera.step(1 / 60, null);
            rig.draw();
            expect(rig.reportCamera).toHaveBeenLastCalledWith(camera);
            expect(camera.azimuth).toBe(STAGE_SET_CAMERA.stops[start + 1]);
            destroyCamp3dView(rig);
            expect(rig.reportCamera).toHaveBeenLastCalledWith(null);
            rig = undefined;
        });

        it('a desktop keeps the whole strip, Recenter with its words: no fold toggle, no pinch hint, and Decorate and "2D view" stay the dock\'s', async () => {
            rig = await renderCamp3dView({ translation: keyEchoTranslation() });
            await rig.settle();
            const commands = [...rig.el.querySelectorAll('.stage-tools button')].map(button => button.getAttribute('data-command'));
            expect(commands).toEqual(['turnLeft', 'turnRight', 'zoomIn', 'zoomOut', 'recentre']);
            expect(rig.el.querySelector('.stage-tools button[data-command="recentre"] .label')?.textContent).toBe('story.home.view3d.recentre');
            expect(rig.el.querySelector('app-view-3d-camera-tools')!.classList).not.toContain('touch-panel');
            expect(TestBed.inject(View3dHudPanelService).holdsHud()).toBe(false);
            expect(rig.el.querySelector('.stage-tools button.toggle')).toBeNull();
            expect(rig.el.querySelector('app-view-3d-pinch-hint')).toBeNull();
        });

        it('a camera key turns the camera; nothing does while a dialog is up', async () => {
            rig = await renderCamp3dView({ translation: keyEchoTranslation() });
            await rig.settle();
            const camera = rig.scene().stageCamera;
            document.body.dispatchEvent(new KeyboardEvent('keydown', { key: '.', code: 'Period', bubbles: true, cancelable: true }));
            expect(camera.stop).toBe(start + 1);
            rig.dialogsOpen.set(true);
            const blocked = new KeyboardEvent('keydown', { key: ',', code: 'Comma', bubbles: true, cancelable: true });
            document.body.dispatchEvent(blocked);
            expect(camera.stop).toBe(start + 1);
            expect(blocked.defaultPrevented).toBe(false);
        });

        it('applies Settings → Video live: a preset, an Advanced control and a cap', async () => {
            rig = await renderCamp3dView({ translation: keyEchoTranslation() });
            await rig.settle();
            rig.graphics.setMode('low');
            TestBed.tick();
            expect(rig.scene().setGraphics).toHaveBeenLastCalledWith(graphicsPreset('low'));
            rig.graphics.setControl('bloom', true);
            TestBed.tick();
            expect(rig.scene().setGraphics).toHaveBeenLastCalledWith({ ...graphicsPreset('low'), bloom: true });
            rig.graphics.setLimit('fpsCap', 30);
            TestBed.tick();
            expect(rig.scene().setLimits).toHaveBeenLastCalledWith({ ...DEFAULT_GRAPHICS_LIMITS, fpsCap: 30 });
        });
    });

    describe('on a touch device (owner 2026-11-06)', () => {
        const touchEvent = (type: string, id: number, x: number) => {
            const event = new MouseEvent(type, { bubbles: true, clientX: x, clientY: 100 });
            Object.defineProperty(event, 'pointerId', { value: id });
            Object.defineProperty(event, 'pointerType', { value: 'touch' });
            return event;
        };

        it('walking, draws one compact panel of icons: the camera\'s five, Decorate and "2D view", no fold toggle, and the pinch hint (owner 2026-11-23)', async () => {
            rig = await renderCamp3dView({ translation: keyEchoTranslation(), touch: true });
            await rig.settle();
            const panel = rig.el.querySelector<HTMLElement>('app-view-3d-camera-tools')!;
            expect(panel.classList).toContain('touch-panel');
            expect(rig.el.querySelector('.stage-tools button.toggle')).toBeNull();
            const buttons = [...rig.el.querySelectorAll<HTMLButtonElement>('.stage-tools button[data-command]')];
            expect(buttons.map(button => button.dataset['command'])).toEqual(['turnLeft', 'turnRight', 'zoomIn', 'zoomOut', 'recentre', PANEL_DECORATE, PANEL_TO_2D]);
            // Every one an icon alone, named; no words and no "[F]" or "[J]" drawn.
            for (const button of buttons) {
                expect(button.getAttribute('aria-label')).toBeTruthy();
                expect(button.textContent?.trim()).toBe('');
            }
            expect(buttons.map(button => button.getAttribute('aria-label')).slice(4)).toEqual([
                'story.home.view3d.recentre', 'story.home.editor.action.decorate', 'story.home.view3d.to-2d',
            ]);
            // The keys are still the buttons' own, for a keyboard on a tablet.
            expect(buttons[5].getAttribute('aria-keyshortcuts')).toBe('F');
            expect(buttons[6].getAttribute('aria-keyshortcuts')).toBe('J');
            expect(rig.el.querySelector('app-view-3d-pinch-hint .hint')).not.toBeNull();
            expect(rig.el.querySelector('.stage-corner')?.classList.contains('touch')).toBe(true);
            // The dock leaves its own two out while the panel holds them.
            expect(TestBed.inject(View3dHudPanelService).holdsHud()).toBe(true);
            // A keyboard on a tablet keeps every camera key.
            const camera = rig.scene().stageCamera;
            document.body.dispatchEvent(new KeyboardEvent('keydown', { key: '.', code: 'Period', bubbles: true, cancelable: true }));
            expect(camera.stop).toBe(start + 1);
            document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', code: 'KeyC', bubbles: true, cancelable: true }));
            expect(camera.stop).toBe(start);
        });

        it('the panel\'s buttons do what they say: zoom, recenter, Decorate and "2D view"', async () => {
            rig = await renderCamp3dView({ translation: keyEchoTranslation(), touch: true });
            await rig.settle();
            const press = (command: string) => rig!.el.querySelector<HTMLButtonElement>(`.stage-tools button[data-command="${command}"]`)!.click();
            const camera = rig.scene().stageCamera;
            const before = camera.goal.dist;
            press('zoomIn');
            expect(camera.goal.dist).toBeLessThan(before);
            press(PANEL_DECORATE);
            expect(rig.editor.pressDecorate).toHaveBeenCalledOnce();
            press(PANEL_TO_2D);
            expect(rig.to2d).toHaveBeenCalledOnce();
        });

        it('a Decorate that cannot open stays in the panel, refused and described by why; none at all where there is no entry', async () => {
            rig = await renderCamp3dView({ translation: keyEchoTranslation(), touch: true });
            await rig.settle();
            rig.editor.entry.set({ kind: 'blocked', block: 'tent' });
            rig.fixture.detectChanges();
            const decorate = rig.el.querySelector<HTMLButtonElement>(`.stage-tools button[data-command="${PANEL_DECORATE}"]`)!;
            expect(decorate.getAttribute('aria-disabled')).toBe('true');
            const reason = document.getElementById(decorate.getAttribute('aria-describedby')!)!;
            expect(reason.textContent).toContain('story.home.editor.no-room');
            expect(reason.classList).toContain('sr-only');
            // Its press still says why (the store's door notice, docked).
            decorate.click();
            expect(rig.editor.pressDecorate).toHaveBeenCalledOnce();
            rig.editor.entry.set({ kind: 'hidden' });
            rig.fixture.detectChanges();
            const commands = [...rig.el.querySelectorAll<HTMLButtonElement>('.stage-tools button[data-command]')].map(button => button.dataset['command']);
            expect(commands).not.toContain(PANEL_DECORATE);
            expect(commands.at(-1)).toBe(PANEL_TO_2D);
        });

        it('gives Decorate and "2D view" back to the dock on its way out', async () => {
            rig = await renderCamp3dView({ translation: keyEchoTranslation(), touch: true });
            await rig.settle();
            const panel = TestBed.inject(View3dHudPanelService);
            expect(panel.holdsHud()).toBe(true);
            destroyCamp3dView(rig);
            rig = undefined;
            expect(panel.holdsHud()).toBe(false);
        });

        it('a pinch on the canvas zooms and the hint goes', async () => {
            rig = await renderCamp3dView({ translation: keyEchoTranslation(), touch: true });
            await rig.settle();
            const camera = rig.scene().stageCamera;
            const canvas = rig.el.querySelector('canvas')!;
            const from = camera.goal.dist;
            canvas.dispatchEvent(touchEvent('pointerdown', 1, 100));
            canvas.dispatchEvent(touchEvent('pointerdown', 2, 200));
            canvas.dispatchEvent(touchEvent('pointermove', 2, 300));
            expect(camera.goal.dist).toBeLessThan(from);
            TestBed.tick();
            rig.fixture.detectChanges();
            expect(rig.el.querySelector('app-view-3d-pinch-hint .hint')?.classList.contains('fading')).toBe(true);
            expect(TestBed.inject(View3dTouchService).pinchLearned()).toBe(true);
        });
    });

    describe('taps on the canvas (doc 77 §6, W2)', () => {
        const pointer = (type: string, id: number, pointerType: string, x: number) => {
            const event = new MouseEvent(type, { bubbles: true, clientX: x, clientY: 100, button: 0 });
            Object.defineProperty(event, 'pointerId', { value: id });
            Object.defineProperty(event, 'pointerType', { value: pointerType });
            return event;
        };

        it('a one-finger tap or a click goes to the plot, and moves no camera', async () => {
            rig = await renderCamp3dView({ translation: keyEchoTranslation(), touch: true });
            await rig.settle();
            const camera = rig.scene().stageCamera;
            const from = { ...camera.goal };
            const canvas = rig.el.querySelector('canvas')!;
            canvas.dispatchEvent(pointer('pointerdown', 1, 'touch', 100));
            canvas.dispatchEvent(pointer('pointerup', 1, 'touch', 100));
            canvas.dispatchEvent(pointer('pointerdown', 2, 'mouse', 40));
            canvas.dispatchEvent(pointer('pointerup', 2, 'mouse', 40));
            // Each with what it landed on (`Camp3dScene.walkPick`), for the plot to walk to.
            expect(rig.tap.mock.calls).toEqual([[{ point: { x: 100, y: 100 }, piece: null }], [{ point: { x: 40, y: 100 }, piece: null }]]);
            expect(camera.goal).toEqual(from);
            // The held right button hands the ground under it to the plot, and is no tap.
            const right = (type: string) => {
                const event = new MouseEvent(type, { bubbles: true, clientX: 70, clientY: 90, button: 2, buttons: type === 'pointerup' ? 0 : 2 });
                Object.defineProperty(event, 'pointerId', { value: 3 });
                Object.defineProperty(event, 'pointerType', { value: 'mouse' });
                return event;
            };
            canvas.dispatchEvent(right('pointerdown'));
            canvas.dispatchEvent(right('pointerup'));
            expect(rig.face).toHaveBeenCalledExactlyOnceWith({ x: 70, y: 90 });
            expect(rig.tap).toHaveBeenCalledTimes(2);
        });

        it('a pinch is not a tap, and nothing is while a dialog is up', async () => {
            rig = await renderCamp3dView({ translation: keyEchoTranslation(), touch: true });
            await rig.settle();
            const canvas = rig.el.querySelector('canvas')!;
            canvas.dispatchEvent(pointer('pointerdown', 1, 'touch', 100));
            canvas.dispatchEvent(pointer('pointerdown', 2, 'touch', 200));
            canvas.dispatchEvent(pointer('pointermove', 2, 'touch', 300));
            canvas.dispatchEvent(pointer('pointerup', 2, 'touch', 300));
            canvas.dispatchEvent(pointer('pointerup', 1, 'touch', 100));
            expect(rig.tap).not.toHaveBeenCalled();
            rig.dialogsOpen.set(true);
            canvas.dispatchEvent(pointer('pointerdown', 3, 'mouse', 40));
            canvas.dispatchEvent(pointer('pointerup', 3, 'mouse', 40));
            expect(rig.tap).not.toHaveBeenCalled();
        });
    });

    describe("a story on the camp (B3D-12)", () => {
        const cast = { id: '1', species: 'Lopunny', variant: {}, x: 150, y: 140, dir: 'left' as const, moving: false, alpha: 1 };

        it("hands the director's camera to the stage-set camera while it does not follow, and takes it back when it does", async () => {
            rig = await renderCamp3dView({ translation: keyEchoTranslation() });
            await rig.settle();
            const camera = rig.scene().stageCamera;
            const field = campTestField();
            rig.draw();
            expect(camera.inCinematic).toBe(false);
            rig.frame.set(campFrame({ camera: { x: 200, y: 120, following: false } }));
            rig.draw();
            expect(camera.inCinematic).toBe(true);
            // Reduced motion (the harness's camera) snaps: one step and the pivot is there.
            camera.step(1 / 60, { x: 0, z: 0 });
            expect(camera.pivot.x).toBeCloseTo(200 * field.worldPerPx, 9);
            expect(camera.pivot.z).toBeCloseTo(120 * field.worldPerPx, 9);
            // The pan moves on: the cinematic follows it.
            rig.frame.set(campFrame({ camera: { x: 240, y: 120, following: false } }));
            rig.draw();
            camera.step(1 / 60, { x: 0, z: 0 });
            expect(camera.pivot.x).toBeCloseTo(240 * field.worldPerPx, 9);
            // The follow resumes: released, and back on the walker.
            rig.frame.set(campFrame());
            rig.draw();
            expect(camera.inCinematic).toBe(false);
            const leader = field.toWorld(120, 136);
            camera.step(1 / 60, { x: leader.x, z: leader.z });
            expect(camera.isReleasing).toBe(false);
            expect(camera.pivot.x).toBeCloseTo(leader.x, 9);
        });

        it('lets go of a cinematic when the plot has no frame', async () => {
            rig = await renderCamp3dView({ translation: keyEchoTranslation() });
            await rig.settle();
            rig.frame.set(campFrame({ camera: { x: 200, y: 120, following: false } }));
            rig.draw();
            expect(rig.scene().stageCamera.inCinematic).toBe(true);
            rig.frame.set(null);
            rig.draw();
            expect(rig.scene().stageCamera.inCinematic).toBe(false);
        });

        it('shows no prompt chip while the cast is on stage or the camera is away; the chat still floats', async () => {
            rig = await renderCamp3dView({ translation: keyEchoTranslation() });
            await rig.settle();
            const prompt = { text: '[E] Craft', x: 150, y: 120 };
            const chat = [{ speaker: 'self', text: 'hi' }];
            rig.frame.set(campFrame({ prompt, chat, stageActors: [cast] }));
            rig.draw();
            expect(rig.el.querySelector('.prompt-chip')).toBeNull();
            expect(rig.el.querySelectorAll('.chat-chip')).toHaveLength(1);
            expect(rig.el.querySelector('canvas')!.getAttribute('aria-label')).not.toContain('[E] Craft');
            rig.frame.set(campFrame({ prompt, chat, camera: { x: 200, y: 120, following: false } }));
            rig.draw();
            expect(rig.el.querySelector('.prompt-chip')).toBeNull();
            // The story over: the prompt is back.
            rig.frame.set(campFrame({ prompt, chat }));
            rig.draw();
            expect(rig.el.querySelector('.prompt-chip .words')?.textContent).toBe('Craft');
        });

        it("hands the stage's cast to the scene in the frame it draws", async () => {
            rig = await renderCamp3dView({ translation: keyEchoTranslation() });
            await rig.settle();
            rig.frame.set(campFrame({ stageActors: [cast] }));
            expect(rig.scene().options.source.frame()?.stageActors).toEqual([cast]);
        });
    });

    describe('Auto (#3531)', () => {
        /** Draw `count` frames `stepMs` apart on a clock the view reads through `performance.now`. */
        function drawAt(view: Camp3dViewRig, clock: { ms: number }, count: number, stepMs: number): void {
            for (let n = 0; n < count; n++) {
                clock.ms += stepMs;
                view.draw();
            }
        }

        /** Draw frames `stepMs` apart for `ms` of that clock. */
        function drawFor(view: Camp3dViewRig, clock: { ms: number }, ms: number, stepMs: number): void {
            drawAt(view, clock, Math.round(ms / stepMs), stepMs);
        }

        it('guesses from the context\'s GPU, then steps once on the probe of frames 20 to 80', async () => {
            const clock = { ms: 0 };
            vi.spyOn(performance, 'now').mockImplementation(() => clock.ms);
            rig = await renderCamp3dView({ translation: keyEchoTranslation(), graphicsMode: 'auto' });
            const scene = () => rig!.scene();
            await rig.settle();
            expect(scene().gpuRenderer).toHaveBeenCalledOnce();
            // A desktop GPU string with no family it knows (no deviceMemory in jsdom, so 8 GB) guesses High.
            expect(rig.graphics.autoVerdict()).toEqual({ preset: 'high', probed: false });
            // 20 fps through the probe's window: under 38, so one step down.
            drawAt(rig, clock, GRAPHICS.probe.toFrame, 50);
            expect(rig.graphics.autoVerdict()).toEqual({ preset: 'medium', probed: true });
            TestBed.tick();
            expect(scene().setGraphics).toHaveBeenLastCalledWith(graphicsPreset('medium'));
        });

        it('builds the camp at the guess: a software rasteriser\'s first frame, models and post chain are the software row\'s, never High\'s', async () => {
            rig = await renderCamp3dView({ translation: keyEchoTranslation(), graphicsMode: 'auto', gpu: 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)' });
            // Before any 3D view, a desktop's blind guess is High.
            expect(rig.graphics.preset()).toBe('high');
            await rig.settle();
            expect(rig.scene().gpuRenderer).toHaveBeenCalledOnce();
            // Final at once: no probe on a software rasteriser.
            expect(rig.graphics.autoVerdict()).toEqual({ preset: 'software', probed: true });
            // The scene was built at the software row (its model tier with it), not told afterwards.
            expect(rig.scene().currentGraphics).toEqual(graphicsPreset('software'));
            TestBed.tick();
            expect(rig.scene().setGraphics).not.toHaveBeenCalledWith(graphicsPreset('high'));
        });

        it('measures nothing while a preset is chosen', async () => {
            const clock = { ms: 0 };
            vi.spyOn(performance, 'now').mockImplementation(() => clock.ms);
            rig = await renderCamp3dView({ translation: keyEchoTranslation(), graphicsMode: 'ultra' });
            await rig.settle();
            drawAt(rig, clock, 400, 50);
            expect(rig.graphics.autoVerdict()).toBeNull();
            expect(rig.graphics.preset()).toBe('ultra');
        });

        it('steps down after ten slow seconds, says so once on this device, and says nothing the next time', async () => {
            const clock = { ms: 0 };
            vi.spyOn(performance, 'now').mockImplementation(() => clock.ms);
            rig = await renderCamp3dView({ translation: keyEchoTranslation(), graphicsMode: 'auto' });
            await rig.settle();
            // 50 fps through the probe: between 38 and 58, so the guess holds.
            drawAt(rig, clock, GRAPHICS.probe.toFrame, 20);
            expect(rig.graphics.autoVerdict()).toEqual({ preset: 'high', probed: true });
            const notice = () => rig!.el.querySelector('.graphics-notice');
            expect(notice()!.classList.contains('shown')).toBe(false);
            // 30 fps: a second short of the watch is still nothing.
            drawFor(rig, clock, GRAPHICS.watchdog.forMs - 1000, 1000 / 30);
            expect(rig.graphics.preset()).toBe('high');
            drawFor(rig, clock, 2500, 1000 / 30);
            expect(rig.graphics.preset()).toBe('medium');
            expect(notice()!.classList.contains('shown')).toBe(true);
            expect(notice()!.querySelector('[role="status"]')!.textContent).toContain('story.settings.video.stepDown.line');
            // The button is reachable and takes the notice away.
            const ok = notice()!.querySelector('button')!;
            ok.click();
            rig.fixture.detectChanges();
            expect(notice()!.classList.contains('shown')).toBe(false);
            expect(notice()!.querySelector('[role="status"]')!.textContent!.trim()).toBe('');
            // Still slow: another step, and no second notice.
            drawFor(rig, clock, GRAPHICS.watchdog.forMs + 2500, 1000 / 30);
            expect(rig.graphics.preset()).toBe('low');
            expect(notice()!.classList.contains('shown')).toBe(false);
        });

        it('judges none of a paced view\'s frames, and probes again once the pace is lifted', async () => {
            const clock = { ms: 0 };
            vi.spyOn(performance, 'now').mockImplementation(() => clock.ms);
            const api: Record<string, unknown> = {};
            (window as unknown as { __pmdTestApi?: unknown }).__pmdTestApi = api;
            rig = await renderCamp3dView({ translation: keyEchoTranslation(), graphicsMode: 'auto' });
            await rig.settle();
            const probe = api['camp3d'] as { pace(fps: number): boolean };
            expect(probe.pace(2)).toBe(true);
            expect(rig.scene().pace).toHaveBeenLastCalledWith(2);
            // Two frames a second through the probe's window and three watches: Auto keeps its guess.
            drawAt(rig, clock, GRAPHICS.probe.toFrame, 500);
            drawFor(rig, clock, 3 * GRAPHICS.watchdog.forMs, 500);
            expect(rig.graphics.autoVerdict()).toEqual({ preset: 'high', probed: false });
            expect(rig.graphics.preset()).toBe('high');
            expect(rig.el.querySelector('.graphics-notice')!.classList.contains('shown')).toBe(false);
            // Lifted: Auto begins again, and the probe reads the real rate (20 fps steps down once).
            expect(probe.pace(0)).toBe(true);
            expect(rig.scene().paced).toBe(false);
            drawAt(rig, clock, GRAPHICS.probe.toFrame, 50);
            expect(rig.graphics.autoVerdict()).toEqual({ preset: 'medium', probed: true });
        });

        it('leaves the watch asleep under a 30 fps cap: that rate is the player\'s choice', async () => {
            const clock = { ms: 0 };
            vi.spyOn(performance, 'now').mockImplementation(() => clock.ms);
            rig = await renderCamp3dView({ translation: keyEchoTranslation(), graphicsMode: 'auto' });
            rig.graphics.setLimit('fpsCap', 30);
            await rig.settle();
            drawAt(rig, clock, GRAPHICS.probe.toFrame, 20);
            drawFor(rig, clock, 3 * GRAPHICS.watchdog.forMs, 1000 / 30);
            expect(rig.graphics.preset()).toBe('high');
        });
    });

    describe('the probe', () => {
        it('benches with Phaser parked when asked, says so, and wakes it after', async () => {
            const api: Record<string, unknown> = {};
            (window as unknown as { __pmdTestApi?: unknown }).__pmdTestApi = api;
            rig = await renderCamp3dView({ translation: keyEchoTranslation() });
            await rig.settle();
            const probe = api['camp3d'] as { bench(ms: number, phaserParked: boolean): Promise<unknown> };
            const scene = rig.scene();
            scene.bench.mockImplementationOnce(async () => {
                // Asleep for the whole window.
                expect(rig!.game.loop.sleep).toHaveBeenCalledOnce();
                expect(rig!.game.loop.wake).not.toHaveBeenCalled();
                return { frames: 6, fps: 20, bufferPx: { width: 640, height: 360 }, drawCalls: 41, textures: 9, geometries: 60, peakHeapBytes: 5e7 };
            });
            await expect(probe.bench(300, true)).resolves.toMatchObject({ phaser: 'parked', peakHeapBytes: 5e7 });
            expect(rig.game.loop.wake).toHaveBeenCalledOnce();
        });

        it('pins a quality as the settings row does, and the scene follows it', async () => {
            const api: Record<string, unknown> = {};
            (window as unknown as { __pmdTestApi?: unknown }).__pmdTestApi = api;
            rig = await renderCamp3dView({ translation: keyEchoTranslation() });
            await rig.settle();
            const probe = api['camp3d'] as { setQuality(mode: string): void; state(): Record<string, unknown> };
            // Light is the Low preset, through Settings → Video's own store.
            probe.setQuality('light');
            expect(rig.graphics.mode()).toBe('low');
            await rig.settle();
            expect(rig.scene().setGraphics).toHaveBeenLastCalledWith(graphicsPreset('low'));
            expect(probe.state()).toMatchObject({ quality: 'light', graphics: { mode: 'low', preset: 'low' } });
            probe.setQuality('full');
            expect(rig.graphics.mode()).toBe('high');
            probe.setQuality('auto');
            expect(rig.graphics.mode()).toBe('auto');
        });

        it('paces nothing once the camp has lost its context', async () => {
            const api: Record<string, unknown> = {};
            (window as unknown as { __pmdTestApi?: unknown }).__pmdTestApi = api;
            rig = await renderCamp3dView({ translation: keyEchoTranslation() });
            await rig.settle();
            const probe = api['camp3d'] as { pace(fps: number): boolean };
            const scene = rig.scene();
            scene.options.onContextLost();
            expect(probe.pace(2)).toBe(false);
            expect(scene.pace).not.toHaveBeenCalled();
        });

        it('installs __pmdTestApi.camp3d with the live state and a bench, and takes it away', async () => {
            const api: Record<string, unknown> = {};
            (window as unknown as { __pmdTestApi?: unknown }).__pmdTestApi = api;
            rig = await renderCamp3dView({ translation: keyEchoTranslation() });
            await rig.settle();
            const probe = api['camp3d'] as { state(): Record<string, unknown>; bench(ms: number): Promise<unknown> };
            expect(probe.state()).toMatchObject({ frames: 7, gpu: 'ANGLE (Test GPU)', terrain: 'forest', stop: start, inputYaw: STAGE_SET_CAMERA.stops[start], interrupted: false });
            // The facts the camp was built from, its yard among them (#4606).
            expect(probe.state()['facts']).toMatchObject({ terrainId: 'forest', yard: null, yardOrigin: { x: 96, y: 96 } });
            await expect(probe.bench(300)).resolves.toMatchObject({ drawCalls: 41, textures: 9, phaser: 'headless', preset: 'high', quality: 'full' });
            expect(rig.game.loop.sleep).not.toHaveBeenCalled();
            destroyCamp3dView(rig);
            rig = undefined;
            expect(api['camp3d']).toBeUndefined();
        });
    });
});
