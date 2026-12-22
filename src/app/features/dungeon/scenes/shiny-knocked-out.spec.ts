import { vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { describe, expect, it } from 'vitest';

import { DungeonScene } from './dungeon.scene';

/**
 * A wild shiny knocked out stays gone after a resume (owner 2026-12-19,
 * epic #85). A resume keeps the floor's coats (`floor-contents.ts`), so the
 * scene records the knocked-out shiny's coat draw on the run, for the next
 * park, and at once on the parked row, for a reload before it. Driven
 * through `DungeonScene.prototype[...].call` over a stand-in, as
 * `co-op-item-refund.spec.ts` does.
 */
describe('a knocked-out shiny is recorded for the resume (owner 2026-12-19)', () => {
    const setup = (foes: { id: string; isShiny: boolean; coatDraw?: number }[], run: Record<string, unknown> = {}) => {
        const noteCoatTaken = vi.fn();
        const noteRunCoatTaken = vi.fn(() => Promise.resolve(true));
        const scene = {
            turnEngine: { getAllEnemies: () => foes },
            enemies: [],
            dungeonTurnStore: { floorNumber: () => 4 },
            run: {
                noteCoatTaken,
                dungeon: () => ({ id: 'tiny-woods' }),
                isTutorial: () => false,
                isSeeded: () => false,
                isPit: () => false,
                raidWeekKey: () => null,
                runSeed: () => 4242,
                ...run,
            },
            db: { noteRunCoatTaken },
            crashReports: { reportRejection: () => () => undefined },
        };
        const knockOut = (id: string) =>
            (DungeonScene.prototype as unknown as Record<string, (id: string) => void>)['noteShinyKnockedOut']!.call(scene, id);
        return { knockOut, noteCoatTaken, noteRunCoatTaken };
    };

    it('records a wild shiny\'s coat draw on the run and on the parked row', () => {
        const { knockOut, noteCoatTaken, noteRunCoatTaken } = setup([{ id: 'enemy-r3-1', isShiny: true, coatDraw: 7 }]);
        knockOut('enemy-r3-1');
        expect(noteCoatTaken).toHaveBeenCalledWith(4, 7);
        expect(noteRunCoatTaken).toHaveBeenCalledWith('tiny-woods', 4242, 4, 7);
    });

    it('records nothing for a plain wild, a shiny with no draw (a boss, an authored floor) or a body it cannot find', () => {
        const { knockOut, noteCoatTaken, noteRunCoatTaken } = setup([
            { id: 'enemy-0', isShiny: false, coatDraw: 2 },
            { id: 'boss-0', isShiny: true },
        ]);
        knockOut('enemy-0');
        knockOut('boss-0');
        knockOut('enemy-9');
        expect(noteCoatTaken).not.toHaveBeenCalled();
        expect(noteRunCoatTaken).not.toHaveBeenCalled();
    });

    it('a seeded run, which never parks, writes no row', () => {
        const { knockOut, noteCoatTaken, noteRunCoatTaken } = setup([{ id: 'enemy-1', isShiny: true, coatDraw: 1 }], {
            isSeeded: () => true,
        });
        knockOut('enemy-1');
        expect(noteCoatTaken).toHaveBeenCalledWith(4, 1);
        expect(noteRunCoatTaken).not.toHaveBeenCalled();
    });
});
