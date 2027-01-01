import Phaser from 'phaser';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());
import { hearVisits } from '../../../../testing/heard-visits';
import { ColosseumSpeedService } from '../services/colosseum-speed.service';
import { ColosseumScene } from './colosseum.scene';

/**
 * Escape between bouts leaves the arena, and only as a press of its own. The
 * Escape that closes the Kit, the Log, a dialog or the placement is theirs
 * (they stop it before Phaser), but its repeats are not stopped: held, the
 * key reached the scene with nothing left to close and left the arena.
 */
async function arena(editing = false) {
    const keyboard = new Phaser.Events.EventEmitter();
    const leave = vi.fn();
    const placing = { on: editing };
    const scene = Object.assign(Object.create(ColosseumScene.prototype), {
        visitId: 0,
        visits: hearVisits().visits,
        speedChoice: TestBed.inject(ColosseumSpeedService),
        particleLoader: { initFromCache: vi.fn() },
        sheetLoader: { initFromCache: vi.fn() },
        cameras: { main: { setBackgroundColor: vi.fn() } },
        presenter: null,
        hud: { bind: () => () => undefined, setStage: vi.fn(), watch: () => null, stage: () => 'ready' },
        onBus: vi.fn(),
        placement: { edit: () => (placing.on ? {} : null) },
        boutRunning: false,
        leave,
        // The pointer listeners come right after the key: far enough.
        input: { keyboard, on: () => { throw new Error('past the keys'); } },
    });
    await expect((Reflect.get(ColosseumScene.prototype, 'onCreate') as () => Promise<void>).call(scene)).rejects.toThrow('past the keys');
    return { escape: (repeat: boolean) => keyboard.emit('keydown-ESC', { repeat }), leave, placing };
}

describe('the arena between bouts: a held Escape', () => {
    it('does not leave on the repeats of the press that closed something, and a new press does', async () => {
        const { escape, leave } = await arena();
        for (let i = 0; i < 4; i++) escape(true);
        expect(leave).not.toHaveBeenCalled();
        escape(false);
        expect(leave).toHaveBeenCalledOnce();
    });

    it('that backs out of the placement stays in the arena', async () => {
        const { escape, leave, placing } = await arena(true);
        escape(false);
        placing.on = false;
        escape(true);
        expect(leave).not.toHaveBeenCalled();
    });
});
