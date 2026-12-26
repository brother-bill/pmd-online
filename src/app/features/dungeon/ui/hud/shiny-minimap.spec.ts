import { afterEach, describe, expect, it, vi } from 'vitest';

// The turn-system barrel reaches the EventBus, which wraps a Phaser emitter.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { DungeonTurnStore } from '../../lib/turn-system/dungeon-turn.store';
import { SPARKLE_GOLD } from '../../../../shared/lib/cutscene-stage/cutscene-director';
import {
    DungeonMinimapComponent,
    MARKER_COLOURS,
    SHINY_STAR_INNER,
    SHINY_STAR_OUTER,
} from './dungeon-minimap.component';

/**
 * A wild shiny on the minimap (owner 2026-12-06: shinies were hard to spot).
 * It is drawn by the enemy marker's own rule (`shows('foes', …)`: explored
 * ground, or a held item's reveal), but as a filled four-point star in the
 * shiny sparkle's gold instead of the red dot: a shape of its own, so it
 * survives greyscale (1.4.1). The palette's 3:1 against the map outline is
 * swept with every other marker in `dungeon-minimap.component.spec.ts`.
 */

type Call = readonly unknown[];

class RecordingContext {
    calls: Call[] = [];
    set fillStyle(v: string) { this.calls.push(['fillStyle', v]); }
    set strokeStyle(v: string) { this.calls.push(['strokeStyle', v]); }
    set lineWidth(v: number) { this.calls.push(['lineWidth', v]); }
    clearRect(...a: number[]) { this.calls.push(['clearRect', ...a]); }
    fillRect(...a: number[]) { this.calls.push(['fillRect', ...a]); }
    strokeRect(...a: number[]) { this.calls.push(['strokeRect', ...a]); }
    beginPath() { this.calls.push(['beginPath']); }
    closePath() { this.calls.push(['closePath']); }
    moveTo(...a: number[]) { this.calls.push(['moveTo', ...a]); }
    lineTo(...a: number[]) { this.calls.push(['lineTo', ...a]); }
    arc(...a: number[]) { this.calls.push(['arc', ...a]); }
    fill() { this.calls.push(['fill']); }
    stroke() { this.calls.push(['stroke']); }
    drawImage(image: unknown, x: number, y: number) { this.calls.push(['drawImage', image, x, y]); }
}

const PX = 6;
const LEADER = { x: 1, y: 1 };
const SHINY = { x: 6, y: 1 };
const PLAIN = { x: 9, y: 1 };

/** A 12×3 corridor, floor along the middle row. */
function terrain(): number[][] {
    return Array.from({ length: 12 }, () => [0, 1, 0]);
}

interface Body {
    position: { x: number; y: number };
    isPlayer: boolean;
    isAlly: boolean;
    isShiny?: boolean;
    statuses?: { type: string }[];
}

function mountMinimap(opts: { bodies: Body[]; explored: string[] }) {
    const contexts = new Map<HTMLCanvasElement, RecordingContext>();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
        this: HTMLCanvasElement,
    ) {
        let ctx = contexts.get(this);
        if (!ctx) {
            ctx = new RecordingContext();
            contexts.set(this, ctx);
        }
        return ctx as never;
    } as never);

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        imports: [DungeonMinimapComponent],
        providers: [
            {
                provide: DungeonTurnStore,
                useValue: {
                    entities: signal([{ position: LEADER, isPlayer: true, isAlly: true, statuses: [] }, ...opts.bodies]),
                    exploredTiles: signal(opts.explored),
                    terrainData: signal(terrain()),
                    minimapStairs: signal([]),
                    minimapItems: signal([]),
                    minimapTraps: signal([]),
                    minimapHiddenTraps: signal([]),
                    minimapBuried: signal([]),
                    downedTeammates: signal([]),
                    standingTeammates: signal([]),
                },
            },
            { provide: TranslationService, useValue: { instant: (key: string) => key } },
        ],
    });
    const fixture = TestBed.createComponent(DungeonMinimapComponent);
    TestBed.tick();
    fixture.detectChanges();
    const canvas = (fixture.nativeElement as HTMLElement).querySelector('canvas')!;
    const main = contexts.get(canvas)!;
    return {
        fixture,
        frame: (): Call[] => main.calls.slice(main.calls.map(c => c[0]).lastIndexOf('clearRect')),
        thingAt: (tile: { x: number; y: number }) =>
            (fixture.componentInstance as never as {
                thingAt(t: { x: number; y: number }, l: { x: number; y: number }): string;
            }).thingAt(tile, LEADER),
    };
}

/** The star's first point: straight up from the tile's center. */
function starTop(tile: { x: number; y: number }): Call {
    return ['moveTo', tile.x * PX + PX / 2, tile.y * PX + PX / 2 - SHINY_STAR_OUTER];
}

function starAt(frame: Call[], tile: { x: number; y: number }): Call[] | null {
    const top = starTop(tile);
    const at = frame.findIndex(c => c[0] === 'moveTo' && c[1] === top[1] && Math.abs((c[2] as number) - (top[2] as number)) < 1e-9);
    return at < 0 ? null : frame.slice(at - 2, at + 10);
}

function dotAt(frame: Call[], tile: { x: number; y: number }, colour: string): boolean {
    const at = frame.findIndex(c => c[0] === 'arc' && c[1] === tile.x * PX + PX / 2 && c[2] === tile.y * PX + PX / 2);
    return at > 0 && frame.slice(0, at).reverse().find(c => c[0] === 'fillStyle')?.[1] === colour;
}

const ALL_TILES = Array.from({ length: 12 * 3 }, (_, i) => `${Math.floor(i / 3)},${i % 3}`);

afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
});

describe('the minimap marks a wild shiny', () => {
    it('as a filled gold four-point star where the red dot would be', () => {
        const map = mountMinimap({
            bodies: [
                { position: SHINY, isPlayer: false, isAlly: false, isShiny: true },
                { position: PLAIN, isPlayer: false, isAlly: false },
            ],
            explored: ALL_TILES,
        });
        const frame = map.frame();
        const star = starAt(frame, SHINY);
        expect(star).not.toBeNull();
        // fillStyle, beginPath, then eight points round, closed and filled
        expect(star!.map(c => c[0])).toEqual([
            'fillStyle', 'beginPath', 'moveTo', 'lineTo', 'lineTo', 'lineTo', 'lineTo', 'lineTo', 'lineTo', 'lineTo', 'closePath', 'fill',
        ]);
        expect(star![0]).toEqual(['fillStyle', MARKER_COLOURS.shinyFoe]);
        expect(dotAt(frame, SHINY, MARKER_COLOURS.foe)).toBe(false);
        // Everyone else keeps the red dot
        expect(dotAt(frame, PLAIN, MARKER_COLOURS.foe)).toBe(true);
    });

    it('in the shiny sparkle\'s gold, a size up from a dot, and pointier than one', () => {
        expect(MARKER_COLOURS.shinyFoe).toBe(SPARKLE_GOLD.color);
        expect(SHINY_STAR_OUTER).toBeGreaterThan(PX * 0.45);
        expect(SHINY_STAR_INNER).toBeLessThan(SHINY_STAR_OUTER / 2);
    });

    it('by the enemy marker\'s own rule: not on ground the party has not seen', () => {
        const map = mountMinimap({
            bodies: [{ position: SHINY, isPlayer: false, isAlly: false, isShiny: true }],
            explored: ['0,1', '1,1', '2,1'],
        });
        expect(starAt(map.frame(), SHINY)).toBeNull();
        expect(map.thingAt(SHINY)).toBe('unexplored');
    });

    it('a shiny teammate stays a yellow ally dot: the star is for a shiny to find', () => {
        const map = mountMinimap({
            bodies: [{ position: SHINY, isPlayer: false, isAlly: true, isShiny: true }],
            explored: ALL_TILES,
        });
        expect(starAt(map.frame(), SHINY)).toBeNull();
        expect(dotAt(map.frame(), SHINY, MARKER_COLOURS.ally)).toBe(true);
    });

    it('says it out loud under the walk-to cursor', () => {
        const map = mountMinimap({
            bodies: [
                { position: SHINY, isPlayer: false, isAlly: false, isShiny: true },
                { position: PLAIN, isPlayer: false, isAlly: false },
            ],
            explored: ALL_TILES,
        });
        expect(map.thingAt(SHINY)).toBe('shinyFoe');
        expect(map.thingAt(PLAIN)).toBe('foe');
    });
});
