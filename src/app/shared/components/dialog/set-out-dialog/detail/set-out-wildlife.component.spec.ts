import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PortraitLoaderService } from '../../../../lib/dungeon/dungeon-player/portrait-loader.service';
import { SetOutWildlifeComponent } from './set-out-wildlife.component';
import type { GateWildlife } from './wildlife';

/**
 * The Local wildlife section's async faces (doc 69 §4.1, ticket G3): named
 * skeletons first, faces as they land, and a new selection stops the old
 * load between batches. Every tile is named in text for a screen reader.
 */

const FIRST = ['Pidgey', 'Rattata', 'Caterpie', 'Weedle', 'Spearow', 'Oddish'];

function wildlife(key: string, species: string[], hidden = false): GateWildlife {
    return {
        key,
        heading: 'Local wildlife',
        tiers: [
            { tier: 'common', label: 'Common', species, hidden: false, hiddenLabel: '' },
            ...(hidden
                ? [{ tier: 'rare' as const, label: 'Rare', species: [], hidden: true, hiddenLabel: 'Rare: found after your first clear' }]
                : []),
        ],
        note: '',
    };
}

describe('SetOutWildlifeComponent', () => {
    let asked: number[] = [];
    let release: (() => void)[] = [];

    beforeEach(() => {
        asked = [];
        release = [];
        TestBed.configureTestingModule({
            providers: [
                {
                    provide: PortraitLoaderService,
                    useValue: {
                        // Each lookup waits for the spec; every species gets a face.
                        getManifest: (dexId: number) =>
                            new Promise(resolve => {
                                asked.push(dexId);
                                release.push(() =>
                                    resolve({ variants: { '0000': { traits: ['Normal'] }, '0000/0000': { traits: ['Normal'] } } }),
                                );
                            }),
                        preloadTraits: async () => undefined,
                        buildImageUrl: (dexId: number) => `face-${dexId}.png`,
                    },
                },
            ],
        });
    });

    afterEach(() => TestBed.resetTestingModule());

    async function flush(): Promise<void> {
        for (let i = 0; i < 6; i++) {
            TestBed.tick();
            await new Promise(resolve => setTimeout(resolve, 0));
        }
    }

    const tiles = (host: HTMLElement) => [...host.querySelectorAll<HTMLElement>('app-wildlife-tile')];

    it('shows named skeletons, then faces as they land; a hidden tier is one named tile', async () => {
        const fixture = TestBed.createComponent(SetOutWildlifeComponent);
        fixture.componentRef.setInput('wildlife', wildlife('a', FIRST.slice(0, 2), true));
        await flush();
        const host = fixture.nativeElement as HTMLElement;
        expect(host.querySelector('h4')!.textContent).toContain('Local wildlife');
        expect(tiles(host).map(tile => tile.getAttribute('data-state'))).toEqual(['loading', 'loading', 'hidden']);
        expect(tiles(host).map(tile => tile.querySelector('.sr-only')!.textContent!.trim())).toEqual([
            'Pidgey',
            'Rattata',
            'Rare: found after your first clear',
        ]);
        // The tier list is named by its label.
        const list = host.querySelector('ul.tiles')!;
        expect(host.querySelector(`#${list.getAttribute('aria-labelledby')}`)!.textContent).toBe('Common');
        expect(host.getAttribute('aria-busy')).toBe('true');

        release.forEach(fn => fn());
        await flush();
        expect(tiles(host).map(tile => tile.getAttribute('data-state'))).toEqual(['face', 'face', 'hidden']);
        expect(host.getAttribute('aria-busy')).toBeNull();
    });

    it('a new selection stops the old load after its batch in flight', async () => {
        const fixture = TestBed.createComponent(SetOutWildlifeComponent);
        fixture.componentRef.setInput('wildlife', wildlife('a', FIRST));
        await flush();
        // The first batch of four is in flight.
        expect(asked).toHaveLength(4);
        fixture.componentRef.setInput('wildlife', wildlife('b', ['Pikachu']));
        await flush();
        release.forEach(fn => fn());
        await flush();
        release.slice(4).forEach(fn => fn());
        await flush();
        // Four from the first place, one from the second; the rest of the first never asked.
        expect(asked).toHaveLength(5);
        const host = fixture.nativeElement as HTMLElement;
        expect(tiles(host).map(tile => tile.getAttribute('data-state'))).toEqual(['face']);
    });
});
