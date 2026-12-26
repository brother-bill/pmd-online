import { afterEach, describe, expect, it, vi } from 'vitest';

import { PhaserLoopPark } from '../../../shared/lib/rendering/phaser-park';
import { PlotScene } from './plot.scene';

vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());
afterEach(() => vi.restoreAllMocks());

interface Indoors { throughDoor(indoors: () => Promise<void>): Promise<void>; passNight(): Promise<() => Promise<void>> }

function plot({ advanced = true } = {}) {
    const done: string[] = [];
    const step = (name: string) => vi.fn(async () => { done.push(name); });
    vi.spyOn(PhaserLoopPark.prototype, 'simulate').mockImplementation(() => { done.push('park'); });
    vi.spyOn(PhaserLoopPark.prototype, 'wake').mockImplementation(() => { done.push('wake'); });
    const state = {
        game: {},
        roomCurtain: { drop: step('drop'), lift: step('lift') },
        camp3dWalk: { rest: () => { done.push('rest'); return step('camp'); } },
        crashReports: { reportRejection: () => () => undefined },
        records: { recordHomeSleep: vi.fn(async () => ({ advanced })) },
        garden: { rollForSleep: vi.fn(async () => ({ dayKey: '2026-12-27' })) },
        refreshInterior: vi.fn(), refreshYard: vi.fn(async () => undefined), refreshPickups: vi.fn(async () => undefined),
        sayLines: vi.fn(async (_keys: string[]) => undefined), narrateRoll: vi.fn(async () => undefined),
    };
    const scene = Object.create(PlotScene.prototype) as PlotScene;
    for (const [key, value] of Object.entries(state)) Object.defineProperty(scene, key, { value, writable: true, configurable: true });
    return { done, state, scene: scene as unknown as Indoors };
}

describe('indoors, from the camp (owner 2026-12-26)', () => {
    it('is dark before anything of the home is asked for, and until the camp is drawn again', async () => {
        const { done, scene } = plot();
        await scene.throughDoor(async () => { done.push('indoors'); });
        expect(done).toEqual(['drop', 'park', 'rest', 'indoors', 'wake', 'camp', 'lift']);
    });

    it('gives the camp back when the home could not be opened', async () => {
        const { done, scene } = plot();
        await expect(scene.throughDoor(() => Promise.reject(new Error('gone')))).rejects.toThrow('gone');
        expect(done.slice(-3)).toEqual(['wake', 'camp', 'lift']);
    });

    it('lifts the curtain even where the camp cannot be woken', async () => {
        const { done, scene, state } = plot();
        state.camp3dWalk.rest = () => vi.fn(() => Promise.reject(new Error('lost')));
        await scene.throughDoor(async () => undefined);
        expect(done.at(-1)).toBe('lift');
    });

    it('passes a night once a day: the garden ages, and what is said waits for the light', async () => {
        const { scene, state } = plot();
        const tell = await scene.passNight();
        expect(state.garden.rollForSleep).toHaveBeenCalledOnce();
        expect(state.sayLines).not.toHaveBeenCalled();
        await tell();
        expect(state.sayLines).toHaveBeenCalledWith(['story.home.interact.slept', 'story.home.interact.well-rested']);

        const again = plot({ advanced: false });
        await (await again.scene.passNight())();
        expect(again.state.garden.rollForSleep).not.toHaveBeenCalled();
        expect(again.state.sayLines).toHaveBeenCalledWith(['story.home.interact.slept-already']);
    });
});
