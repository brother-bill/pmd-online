import { describe, expect, it, vi } from 'vitest';
vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());
import { hearVisits } from '../../../../testing/heard-visits';
import { BALANCE } from '../../../shared/config/balance.config';
import type { ColosseumHudStore } from '../services/colosseum-hud.store';
import { ColosseumScene } from './colosseum.scene';

/**
 * The hold on the winners (owner 2026-12-22, doc 64 polish, finding 3): the
 * result box waits `winnersHoldMs` after the celebration, which waits for
 * the last body to fall. A press skips it, leaving ends it, and the settle
 * is saved once, before any of it.
 */

const HOLD_MS = BALANCE.colosseumPresenter.winnersHoldMs;

/** Let every promise continuation run. */
const flush = () => new Promise<void>(resolve => setTimeout(resolve, 0));

function gate<T>() {
    let open!: (value: T) => void;
    const promise = new Promise<T>(resolve => (open = resolve));
    return { promise, open };
}

function arena({ end = { k: 'end', winner: 'red', reason: 'ko' } as { winner: string | null } | null, bout = undefined as Promise<null> | undefined, saved = true, champion = false } = {}) {
    const order: string[] = [];
    const save = gate<boolean>();
    const fall = gate<void>();
    const timers: { ms: number; run: () => void }[] = [];
    let active = true;
    const hears = hearVisits();
    const hud = {
        stage: 'watching',
        holding: false,
        setStage: (stage: string) => {
            hud.stage = stage;
            order.push(stage);
        },
        setHolding: (on: boolean) => (hud.holding = on),
        setSettled: vi.fn(),
        champion: () => champion,
    } satisfies Partial<Record<keyof ColosseumHudStore, unknown>>;
    const settle = vi.fn(() => {
        order.push('settle');
        return save.promise;
    });
    const openBoutPlan = vi.fn(() => ({ matchup: {}, opening: [], sides: { red: [], blue: [] }, turns: [] }));
    const presenter = {
        lastFall: () => fall.promise,
        celebrate: vi.fn(() => order.push('celebrate')),
        setPilot: vi.fn(),
    };
    const scene = Object.assign(Object.create(ColosseumScene.prototype), {
        visitId: 1,
        playVisit: hears.visits.open('colosseum'),
        scene: { isActive: () => active },
        time: { delayedCall: (ms: number, run: () => void) => timers.push({ ms, run }) },
        cutHold: null,
        boutRunning: false,
        hud,
        presenter,
        runService: {
            openBoutPlan,
            openLiveBout: () => null,
            hopInBellTurn: () => null,
            receipt: () => ({ boutRecord: { seed: 7, bout: 0 }, last: { outcome: 'win' } }),
            settle,
        },
        playBout: async () => (bout ? await bout : end),
        boutTitle: () => 'Bout 1',
        cheer: vi.fn(),
        frameCamera: vi.fn(),
        championNight: vi.fn(() => order.push('champion')),
    });
    let done = false;
    const playing = (Reflect.get(ColosseumScene.prototype, 'playSealedBout') as () => Promise<void>).call(scene).then(() => (done = true));
    return {
        heard: hears.heard, order, hud, settle, openBoutPlan, presenter, timers, playing,
        done: () => done,
        press: () => scene.cutHold?.(),
        /** The slice of `onShutdown` that ends the hold, run from the real method up to its next step. */
        leave: () => {
            active = false;
            Object.assign(scene, { setPaused: () => { throw new Error('past the hold'); } });
            expect(() => Reflect.get(ColosseumScene.prototype, 'onShutdown').call(scene)).toThrow('past the hold');
        },
        async saved() {
            save.open(saved);
            await flush();
        },
        async fallen() {
            fall.open();
            await flush();
        },
    };
}

describe('the arena holds on the winners after the last blow', () => {
    it('settles, lets the last body fall, celebrates, and shows the result once the wait is over', async () => {
        const a = arena();
        await flush();
        expect(a.order).toEqual(['settle']);
        expect(a.hud.holding).toBe(true);

        await a.saved();
        expect(a.presenter.celebrate).not.toHaveBeenCalled();

        await a.fallen();
        expect(a.presenter.celebrate).toHaveBeenCalledExactlyOnceWith('red');
        expect(a.timers.map(t => t.ms)).toEqual([HOLD_MS]);
        expect(a.hud.stage).toBe('watching');

        a.timers[0]!.run();
        await a.playing;
        expect(a.order).toEqual(['settle', 'celebrate', 'settled']);
        expect(a.hud.setSettled).toHaveBeenCalledExactlyOnceWith({ outcome: 'win' }, null);
        expect(a.hud.holding).toBe(false);
        expect(a.settle).toHaveBeenCalledExactlyOnceWith(7);
        // Read to play it and again once it is fought, for the summary: both before the settle clears it.
        expect(a.openBoutPlan).toHaveBeenCalledTimes(2);
        expect(a.openBoutPlan.mock.invocationCallOrder[1]).toBeLessThan(a.settle.mock.invocationCallOrder[0]!);
    });

    it('a won Final goes on to the gong and the crowd, once the result is up', async () => {
        const a = arena({ champion: true });
        await a.saved();
        await a.fallen();
        a.timers[0]!.run();
        await a.playing;
        expect(a.order).toEqual(['settle', 'celebrate', 'settled', 'champion']);
    });

    it('a press skips the wait, and the bout is still settled once', async () => {
        const a = arena();
        await a.saved();
        await a.fallen();
        a.press();
        await a.playing;
        expect(a.hud.stage).toBe('settled');
        // The timer it left behind changes nothing.
        a.timers[0]!.run();
        await flush();
        expect(a.order).toEqual(['settle', 'celebrate', 'settled']);
        expect(a.settle).toHaveBeenCalledTimes(1);
    });

    it('a press while the last body falls skips the fall too, but never the save', async () => {
        const a = arena();
        await flush();
        a.press();
        await flush();
        expect(a.done()).toBe(false);
        await a.saved();
        await a.playing;
        expect(a.order).toEqual(['settle', 'celebrate', 'settled']);
    });

    for (const [when, reach] of [
        ['during the wait', async (a: ReturnType<typeof arena>) => { await a.saved(); await a.fallen(); }],
        ['while the last body falls', (a: ReturnType<typeof arena>) => a.saved()],
    ] as const) {
        it(`leaving ${when} ends it, and touches the overlay no more`, async () => {
            const a = arena();
            await reach(a);
            a.leave();
            await a.playing;
            expect(a.hud.stage).toBe('watching');
            expect(a.hud.setSettled).not.toHaveBeenCalled();
            expect(a.settle).toHaveBeenCalledTimes(1);
        });
    }

    it('a bout stopped before its last blow has no winners to hold on', async () => {
        const a = arena({ end: null });
        await a.saved();
        await a.playing;
        expect(a.presenter.celebrate).not.toHaveBeenCalled();
        expect(a.timers).toEqual([]);
        expect(a.hud.stage).toBe('settled');
    });
});

describe('the visit, for the player numbers', () => {
    it.each([['red', 'won'], ['blue', 'lost'], [null, 'drawn']])('a bout %s wins is a round %s, settled once as before', async (winner, end) => {
        const a = arena({ end: { winner } });
        await a.saved();
        await a.fallen();
        a.press();
        await a.playing;
        a.leave();
        expect(a.heard).toEqual([{ game: 'colosseum', end, rounds: 1, players: 1 }]);
        expect(a.settle).toHaveBeenCalledExactlyOnceWith(7);
    });

    it('leaving the arena in the middle of a bout leaves the visit', async () => {
        const stopped = gate<null>();
        const a = arena({ bout: stopped.promise });
        a.leave();
        stopped.open(null);
        await a.saved();
        await a.playing;
        expect(a.heard).toEqual([{ game: 'colosseum', end: 'left', rounds: 0, players: 1 }]);
        expect(a.settle).toHaveBeenCalledExactlyOnceWith(7);
    });
});
