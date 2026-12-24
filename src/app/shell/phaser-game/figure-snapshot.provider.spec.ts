import { TestBed } from '@angular/core/testing';
import type Phaser from 'phaser';
import { describe, expect, it, vi } from 'vitest';

import {
    FIGURE_SNAPSHOT,
    type FigureSnapshotFacingRequest,
} from '../../core/services/figure-snapshot/figure-snapshot';
import { PokemonLoaderService } from '../../shared/lib/pokemon-sprite/pokemon-loader.service';
import type { FigurePicture } from '../../shared/lib/pokemon-sprite/figure-snapshot';
import type { Direction8 } from '../../shared/types/grid';
import {
    FigureSnapshotHost,
    provideFigureSnapshot,
    snapshotOnGame,
    type FigureDraw,
    type FigureSnapshotGame,
} from './figure-snapshot.provider';

/** A scene as far as the provider reads one: its key, to tell them apart. */
function fakeScene(key: string): Phaser.Scene {
    return { scene: { key } } as unknown as Phaser.Scene;
}

/**
 * A game whose scene manager answers `getScenes` the way Phaser's does:
 * `running` are the scenes whose systems are active, bottom first, and
 * `inReverse` puts the top one first.
 */
function fakeGame(running: Phaser.Scene[], opts: { headless?: boolean } = {}) {
    const getScenes = vi.fn((isActive = true, inReverse = false) => {
        expect(isActive).toBe(true);
        return inReverse ? [...running].reverse() : [...running];
    });
    const game = {
        renderer: opts.headless ? null : {},
        scene: { getScenes },
    };
    return { game: game as unknown as FigureSnapshotGame, getScenes };
}

/** A picture told apart by its `url`. */
function picture(url: string): FigurePicture {
    const box = { x: 0, y: 0, width: 1, height: 1 };
    return { url, ...box, ink: box };
}

const loader = {} as PokemonLoaderService;
const request = (facing: Direction8): FigureSnapshotFacingRequest => ({
    species: 'Pikachu',
    facing,
    accessories: ['straw-hat'],
});

describe('snapshotOnGame', () => {
    it('resolves null with no game, and never draws', async () => {
        const draw = vi.fn<FigureDraw>();
        await expect(snapshotOnGame(null, loader, request('down'), draw)).resolves.toBeNull();
        expect(draw).not.toHaveBeenCalled();
    });

    it('draws on the top running scene, with the loader and the request as given', async () => {
        const below = fakeScene('HubWorldScene');
        const top = fakeScene('ClubScene');
        const { game, getScenes } = fakeGame([below, top]);
        const draw = vi.fn<FigureDraw>(() => Promise.resolve(picture('data:image/png;base64,x')));

        await expect(snapshotOnGame(game, loader, request('left'), draw)).resolves.toEqual(picture('data:image/png;base64,x'));

        expect(getScenes).toHaveBeenCalledWith(true, true);
        expect(draw).toHaveBeenCalledExactlyOnceWith(top, loader, request('left'));
    });

    it('resolves every facing asked for in a row, each with its own picture', async () => {
        const scene = fakeScene('HubWorldScene');
        const { game } = fakeGame([scene]);
        // Each picture lands a tick later, as Phaser's snapshot does.
        const draw = vi.fn<FigureDraw>(
            (_scene, _loader, asked) => new Promise(resolve => queueMicrotask(() => resolve(picture(`fig-${asked.facing}`)))),
        );
        const facings: Direction8[] = ['down', 'left', 'up', 'right'];

        const together = await Promise.all(facings.map(facing => snapshotOnGame(game, loader, request(facing), draw)));
        expect(together.map(shot => shot?.url)).toEqual(['fig-down', 'fig-left', 'fig-up', 'fig-right']);

        const oneByOne: (FigurePicture | null)[] = [];
        for (const facing of facings) oneByOne.push(await snapshotOnGame(game, loader, request(facing), draw));
        expect(oneByOne).toEqual(together);
        expect(draw.mock.calls.every(([drawnOn]) => drawnOn === scene)).toBe(true);
    });

    it('resolves null, never throws, for no running scene, a headless game or a failed draw', async () => {
        const draw = vi.fn<FigureDraw>(() => Promise.resolve(picture('data:image/png;base64,x')));

        await expect(snapshotOnGame(fakeGame([]).game, loader, request('down'), draw)).resolves.toBeNull();
        await expect(
            snapshotOnGame(fakeGame([fakeScene('A')], { headless: true }).game, loader, request('down'), draw),
        ).resolves.toBeNull();
        expect(draw).not.toHaveBeenCalled();

        const failing = vi.fn<FigureDraw>(() => Promise.reject(new Error('scene shut down')));
        await expect(snapshotOnGame(fakeGame([fakeScene('A')]).game, loader, request('down'), failing)).resolves.toBeNull();
        const throwing = vi.fn<FigureDraw>(() => {
            throw new Error('no texture manager');
        });
        await expect(snapshotOnGame(fakeGame([fakeScene('A')]).game, loader, request('down'), throwing)).resolves.toBeNull();
    });
});

describe('provideFigureSnapshot', () => {
    function setup() {
        // The real `snapshotFigurePicture` asks the loader first; this one records
        // where it was asked from and has no sheet, so the picture is null.
        const loadPokemon = vi.fn((..._args: unknown[]) => Promise.resolve(null));
        TestBed.configureTestingModule({
            providers: [provideFigureSnapshot(), { provide: PokemonLoaderService, useValue: { loadPokemon } }],
        });
        return { snapshot: TestBed.inject(FIGURE_SNAPSHOT), host: TestBed.inject(FigureSnapshotHost), loadPokemon };
    }

    it('resolves null before the game host attaches a game', async () => {
        const { snapshot, loadPokemon } = setup();
        await expect(snapshot(request('down'))).resolves.toBeNull();
        expect(loadPokemon).not.toHaveBeenCalled();
    });

    it('asks the root loader from the attached game\'s running scene, and lets the game go on release', async () => {
        const { snapshot, host, loadPokemon } = setup();
        const top = fakeScene('HubWorldScene');
        const release = host.attach(fakeGame([fakeScene('Below'), top]).game);

        await expect(snapshot(request('up'))).resolves.toBeNull();
        expect(loadPokemon).toHaveBeenCalledOnce();
        expect(loadPokemon.mock.calls[0]).toEqual([top, expect.any(String), 'Pikachu', expect.any(Object)]);

        release();
        await expect(snapshot(request('up'))).resolves.toBeNull();
        expect(loadPokemon).toHaveBeenCalledOnce();
    });

    it('a stale release leaves the newer game attached', async () => {
        const { snapshot, host, loadPokemon } = setup();
        const releaseFirst = host.attach(fakeGame([fakeScene('First')]).game);
        const second = fakeScene('Second');
        host.attach(fakeGame([second]).game);
        releaseFirst();

        await snapshot(request('down'));
        expect(loadPokemon.mock.calls[0]?.[0]).toBe(second);
    });
});
