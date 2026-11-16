import { vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { describe, expect, it } from 'vitest';
import {
    columnSource,
    emitColumn,
    fadeSpriteForColumn,
    resolveBeamGeometry,
} from './column-vfx';
import { EventBus, AppEvents } from '../../../../shared/events';
import {
    COLUMN_FLASH_FRAME,
    COLUMN_FLASH_MS,
    COLUMN_HOLD_MS,
    COLUMN_LIFT_TILES,
    COLUMN_VFX,
    type ColumnEvent,
} from '../../../../shared/config/column-vfx.config';

function captured(fn: () => void): Record<string, unknown>[] {
    const events: Record<string, unknown>[] = [];
    const spy = vi.spyOn(EventBus, 'emit').mockImplementation(((
        event: string,
        data: Record<string, unknown>,
    ) => {
        if (event === AppEvents.PLAY_BEAM) events.push(data);
        return true;
    }) as never);
    fn();
    spy.mockRestore();
    return events;
}

describe('A5 — the column vocabulary (doc 30 §3.3)', () => {
    it('names only the ten Column_* beams the manifest ships', () => {
        const COLORS = [
            'Black',
            'Blue',
            'Brown',
            'Green',
            'Pink',
            'Purple',
            'Red',
            'Tan',
            'White',
            'Yellow',
        ];
        const allowed = new Set(COLORS.map(c => `Column_${c}`));
        for (const [event, spec] of Object.entries(COLUMN_VFX)) {
            expect(allowed.has(spec.key), `${event} → ${spec.key}`).toBe(true);
        }
    });

    it('spells the doc colour meanings exactly', () => {
        expect(COLUMN_VFX['dungeon-entry']).toEqual({
            key: 'Column_White',
            direction: 'arrival',
        });
        expect(COLUMN_VFX['stairs-departure'].key).toBe('Column_White');
        expect(COLUMN_VFX['warp-departure'].key).toBe('Column_Purple');
        expect(COLUMN_VFX['warp-arrival'].key).toBe('Column_Purple');
        expect(COLUMN_VFX['escape-orb'].key).toBe('Column_Blue');
        expect(COLUMN_VFX['rescue-arrival'].key).toBe('Column_Yellow');
        expect(COLUMN_VFX['evolution-start'].key).toBe('Column_Green');
        expect(COLUMN_VFX['evolution-finish'].key).toBe('Column_White');
        expect(COLUMN_VFX['recruit-joined'].key).toBe('Column_Pink');
        expect(COLUMN_VFX['cutscene-lugia'].key).toBe('Column_Tan');
        expect(COLUMN_VFX['cutscene-mewtwo'].key).toBe('Column_Purple');
        expect(COLUMN_VFX['hub-plot-portal'].key).toBe('Column_White');
        expect(COLUMN_VFX['hub-dungeon-return'].key).toBe('Column_White');
    });

    it('points every departure out and every arrival in', () => {
        const departures: ColumnEvent[] = [
            'stairs-departure',
            'warp-departure',
            'escape-orb',
            'evolution-start',
            'hub-plot-portal',
        ];
        for (const event of departures) {
            expect(COLUMN_VFX[event].direction).toBe('departure');
        }
        const arrivals: ColumnEvent[] = [
            'dungeon-entry',
            'warp-arrival',
            'rescue-arrival',
            'evolution-finish',
            'recruit-joined',
            'cutscene-lugia',
            'cutscene-mewtwo',
            'hub-dungeon-return',
        ];
        for (const event of arrivals) {
            expect(COLUMN_VFX[event].direction).toBe('arrival');
        }
    });
});

describe('A5 — emitColumn', () => {
    it('drops the shaft straight down onto the named tile', () => {
        const events = captured(() =>
            emitColumn('warp-arrival', { at: { x: 8, y: 12 }, reducedMotion: false }),
        );
        expect(events).toEqual([
            {
                key: 'Column_Purple',
                column: true,
                from: { x: 8, y: 12 - COLUMN_LIFT_TILES },
                to: { x: 8, y: 12 },
                fps: expect.any(Number),
                holdMs: COLUMN_HOLD_MS,
            },
        ]);
    });

    it('leaves the geometry out entirely to anchor on the scenes player', () => {
        // What a dialog has to do: the Luminous Spring knows the roster, not
        // the map. The receiving scene fills both tiles in.
        const [event] = captured(() => emitColumn('evolution-start', { reducedMotion: false }));
        expect(event['from']).toBeUndefined();
        expect(event['to']).toBeUndefined();
        expect(event['column']).toBe(true);
    });

    it('shortens to a single still frame under reduced motion', () => {
        const [event] = captured(() =>
            emitColumn('dungeon-entry', { at: { x: 1, y: 1 }, reducedMotion: true }),
        );
        expect(event['flashFrame']).toBe(COLUMN_FLASH_FRAME);
        expect(event['holdMs']).toBe(COLUMN_FLASH_MS);
    });

    it('animates — no flashFrame — when motion is welcome', () => {
        const [event] = captured(() =>
            emitColumn('dungeon-entry', { at: { x: 1, y: 1 }, reducedMotion: false }),
        );
        expect(event['flashFrame']).toBeUndefined();
        expect(event['holdMs']).toBe(COLUMN_HOLD_MS);
    });
});

describe('A5 — resolveBeamGeometry fills in the optional tiles', () => {
    const player = () => ({ x: 4, y: 7 });

    it('passes an explicit line straight through', () => {
        expect(
            resolveBeamGeometry({ from: { x: 1, y: 1 }, to: { x: 5, y: 1 } }, player),
        ).toEqual({ from: { x: 1, y: 1 }, to: { x: 5, y: 1 } });
    });

    it('anchors a bare column on the player', () => {
        expect(resolveBeamGeometry({ column: true }, player)).toEqual({
            from: { x: 4, y: 7 - COLUMN_LIFT_TILES },
            to: { x: 4, y: 7 },
        });
    });

    it('lifts a column whose landing tile IS named', () => {
        expect(resolveBeamGeometry({ column: true, to: { x: 9, y: 9 } }, player)).toEqual({
            from: { x: 9, y: 9 - COLUMN_LIFT_TILES },
            to: { x: 9, y: 9 },
        });
    });

    it('skips a beam with no tile anywhere rather than drawing at the origin', () => {
        expect(resolveBeamGeometry({ column: true }, () => null)).toBeNull();
        expect(resolveBeamGeometry({ column: true })).toBeNull();
        // Not a column and no source: there is no line to guess.
        expect(resolveBeamGeometry({ to: { x: 1, y: 1 } })).toBeNull();
    });

    it('columnSource lifts by the configured height', () => {
        expect(columnSource({ x: 3, y: 10 })).toEqual({ x: 3, y: 10 - COLUMN_LIFT_TILES });
    });
});

describe('A5 — the sprite rides the column', () => {
    function fakeScene() {
        const added: Record<string, unknown>[] = [];
        return {
            scene: { tweens: { add: (config: Record<string, unknown>) => added.push(config) } },
            added,
        };
    }

    it('fades an arrival 0→1', () => {
        const { scene, added } = fakeScene();
        const sprite = { alpha: 1 };
        expect(
            fadeSpriteForColumn(scene, sprite, 'dungeon-entry', { reducedMotion: false }),
        ).toBe(true);
        expect(sprite.alpha).toBe(0);
        expect(added[0]['alpha']).toBe(1);
    });

    it('fades a departure 1→0', () => {
        const { scene, added } = fakeScene();
        const sprite = { alpha: 0.5 };
        fadeSpriteForColumn(scene, sprite, 'stairs-departure', { reducedMotion: false });
        expect(sprite.alpha).toBe(1);
        expect(added[0]['alpha']).toBe(0);
    });

    it('snaps to the END state under reduced motion — a fade is motion', () => {
        const { scene, added } = fakeScene();
        const arriving = { alpha: 0 };
        expect(fadeSpriteForColumn(scene, arriving, 'dungeon-entry', { reducedMotion: true })).toBe(
            false,
        );
        expect(arriving.alpha).toBe(1);
        expect(added).toEqual([]);
    });

    it('is inert with no sprite, and leaves a sceneless sprite visible', () => {
        expect(fadeSpriteForColumn(null, null, 'dungeon-entry', { reducedMotion: false })).toBe(
            false,
        );
        const orphan = { alpha: 0 };
        fadeSpriteForColumn(null, orphan, 'dungeon-entry', { reducedMotion: false });
        expect(orphan.alpha).toBe(1);
    });
});
