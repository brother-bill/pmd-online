import { describe, expect, it, vi } from 'vitest';

import { DungeonScene } from './dungeon.scene';
import type { LogLine } from '../../../shared/lib/log-line/log-line';

/**
 * The week's rewarded attempt says each seal as the server banks it (doc 87
 * §10.2): off an ACCEPTED checkpoint, in the log, and in no other run.
 *
 * Driven through `DungeonScene.prototype` over a stand-in: a real scene
 * needs a Phaser game.
 */

const report = (DungeonScene.prototype as unknown as Record<string, (this: unknown, key: string, floor: number) => void>)['reportSeededFloor'];

function standIn(options: { rewarded?: boolean } = {}) {
    const said: string[] = [];
    const answers: ((held: boolean) => void)[] = [];
    let attemptKey: string | null = 'k';
    const checkpoint = vi.fn((_key: string, _floor: number) => new Promise<boolean>(resolve => answers.push(resolve)));
    const scene = {
        seededSeals: null,
        seededAttempts: { checkpoint },
        run: { seededRewarded: () => options.rewarded ?? true, seededAttemptKey: () => attemptKey },
        dungeonTurnStore: { addMessage: (line: LogLine) => void said.push(`${line.key} ${String(line.params?.['seal'])}`) },
        crashReports: { reportRejection: () => () => undefined },
    };
    return {
        said,
        checkpoint,
        /** Reach `floor`, and have the server answer. */
        async reach(floor: number, held = true): Promise<void> {
            report.call(scene, 'k', floor);
            answers.pop()!(held);
            await new Promise(resolve => setTimeout(resolve));
        },
        reachUnanswered: (floor: number) => report.call(scene, 'k', floor),
        answer: async (held: boolean) => {
            answers.pop()!(held);
            await new Promise(resolve => setTimeout(resolve));
        },
        endRun: () => (attemptKey = null),
    };
}

const BANKED = 'dungeon.log.seeded.seal-banked';

describe('the rewarded attempt\'s seals in the log', () => {
    it('says a seal once the server holds its floor, and once only', async () => {
        const h = standIn();
        for (const floor of [1, 9, 10, 11, 25]) await h.reach(floor);
        expect(h.said).toEqual([`${BANKED} I`, `${BANKED} II`]);
        expect(h.checkpoint).toHaveBeenCalledWith('k', 25);
    });

    it('says nothing of a floor the server did not take, and names the seal on the next it does', async () => {
        const h = standIn();
        await h.reach(9);
        await h.reach(10, false);
        expect(h.said).toEqual([]);
        await h.reach(11);
        expect(h.said).toEqual([`${BANKED} I`]);
    });

    it('a reload below a seal does not tell of it again', async () => {
        const h = standIn();
        await h.reach(30);
        expect(h.said).toEqual([]);
        await h.reach(50);
        expect(h.said).toEqual(['dungeon.log.seeded.seal-banked-chest III']);
    });

    it('a practice attempt reports its floors and banks nothing', async () => {
        const h = standIn({ rewarded: false });
        await h.reach(10);
        expect(h.checkpoint).toHaveBeenCalledWith('k', 10);
        expect(h.said).toEqual([]);
    });

    it('an answer that lands after the run ended says nothing', async () => {
        const h = standIn();
        h.reachUnanswered(10);
        h.endRun();
        await h.answer(true);
        expect(h.said).toEqual([]);
    });
});
