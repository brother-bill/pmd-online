import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CAMP_3D } from '../../shared/config/camp-3d.config';
import { STAGE_SET_CAMERA } from '../../shared/config/stage-set-camera.config';
import { campTestField } from '../../../testing/camp-3d-field';
import { campFrame, destroyCamp3dView, renderCamp3dView, type Camp3dViewRig } from '../../../testing/camp-3d-view-harness';
import { keyEchoTranslation } from '../../../testing/fakes/translation';

/**
 * The camp's 3D view (ticket #3303, B3D-10): its mount in place over a
 * simulating Phaser, the chips it projects from the plot's frame, its
 * camera buttons, Auto's bench, the lost context's way out, and its probe.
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
            expect(rig.attach).toHaveBeenCalledOnce();
            await rig.settle();
            expect(rig.loadField).toHaveBeenCalledWith('forest');
            expect(rig.createScene).toHaveBeenCalledOnce();
            const options = rig.scene().options;
            expect(options.source.facts().terrainId).toBe('forest');
            expect(options.source.frame()).toEqual(campFrame());
            expect(options.field.cols).toBe(campTestField().cols);
            expect(options.gardenDay).toBe('2026-11-02');
            expect(options.quality).toBe('full');
            expect(rig.scene().start).toHaveBeenCalledOnce();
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
            expect(rig.el.querySelector('[role="status"]')).toBeNull();
        });

        it('takes the town\'s lighting phase as the camp\'s time of day', async () => {
            rig = await renderCamp3dView({ translation: keyEchoTranslation(), phaseHour: 22 });
            await rig.settle();
            expect(rig.scene().options.timeOfDay).toBe(CAMP_3D.phaseTimes.night);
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
            expect(prompt.textContent).toBe('[E] Craft');
            expect(prompt.getAttribute('aria-hidden')).toBe('true');
            expect(rig.scene().plotToCanvas).toHaveBeenCalledWith(150, 120, CAMP_3D.promptLiftWorld, expect.any(Number), expect.any(Number));
            expect(prompt.style.left).toBe('150px');
            expect(prompt.style.top).toBe(`${Math.round(120 - CAMP_3D.promptLiftWorld * 100)}px`);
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

        it('asks the town\'s clock for the time of day now and then, not every frame', async () => {
            rig = await renderCamp3dView({ translation: keyEchoTranslation() });
            await rig.settle();
            rig.draw();
            rig.draw();
            expect(rig.scene().setTimeOfDay).toHaveBeenCalledOnce();
            expect(rig.scene().setTimeOfDay).toHaveBeenCalledWith(CAMP_3D.phaseTimes.day);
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
            rig.el.querySelector<HTMLButtonElement>('.recentre')!.click();
            expect(camera.stop).toBe(start);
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

        it('follows the quality setting', async () => {
            rig = await renderCamp3dView({ translation: keyEchoTranslation() });
            await rig.settle();
            rig.quality.mode.set('light');
            rig.fixture.detectChanges();
            TestBed.tick();
            expect(rig.scene().setQuality).toHaveBeenLastCalledWith('light');
        });
    });

    describe('Auto quality', () => {
        it('benches the camp after its warm-up and records Light under 30 fps', async () => {
            vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
            rig = await renderCamp3dView({ translation: keyEchoTranslation() });
            rig.quality.mode.set('auto');
            await rig.settle();
            const scene = rig.scene();
            expect(scene.bench).not.toHaveBeenCalled();
            await vi.advanceTimersByTimeAsync(CAMP_3D.autoQuality.warmupMs);
            expect(scene.bench).toHaveBeenCalledWith(CAMP_3D.autoQuality.sampleMs);
            await vi.waitFor(() => expect(rig!.quality.recordAuto).toHaveBeenCalledWith('light'));
            expect(CAMP_3D.autoQuality.minFps).toBe(30);
        });

        it('measures nothing while a quality is pinned', async () => {
            vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
            rig = await renderCamp3dView({ translation: keyEchoTranslation() });
            await rig.settle();
            await vi.advanceTimersByTimeAsync(CAMP_3D.autoQuality.warmupMs * 2);
            expect(rig.scene().bench).not.toHaveBeenCalled();
        });
    });

    describe('the probe', () => {
        it('installs __pmdTestApi.camp3d with the live state and a bench, and takes it away', async () => {
            const api: Record<string, unknown> = {};
            (window as unknown as { __pmdTestApi?: unknown }).__pmdTestApi = api;
            rig = await renderCamp3dView({ translation: keyEchoTranslation() });
            await rig.settle();
            const probe = api['camp3d'] as { state(): Record<string, unknown>; bench(ms: number): Promise<unknown> };
            expect(probe.state()).toMatchObject({ frames: 7, terrain: 'forest', stop: start, interrupted: false });
            await expect(probe.bench(300)).resolves.toMatchObject({ drawCalls: 41 });
            destroyCamp3dView(rig);
            rig = undefined;
            expect(api['camp3d']).toBeUndefined();
        });
    });
});
