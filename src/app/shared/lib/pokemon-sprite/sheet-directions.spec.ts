import { describe, expect, it, vi } from 'vitest';
import { fakePhaserScene, makeSpriteManifest } from '../../../../testing/phaser-scene.fake';
import { PMD_DIRECTIONS } from '../grid/grid-util';
import type { Direction8 } from '../../types/grid';
import { PokemonSpriteManager } from './pokemon-sprite-manager';
import { loadedAtlasFrames, sheetDirections } from './sheet-directions';

/** The list the CDN ships for Farigiraf's Idle, a sheet drawn in all eight (2026-12-24). */
const FARIGIRAF_LISTED: Direction8[] = ['down', 'down-right', 'up-right', 'up', 'up-left', 'down-left'];

describe('sheetDirections', () => {
    it('believes the atlas over a list that leaves out rows it has', () => {
        expect(sheetDirections('Idle-Anim', () => true, FARIGIRAF_LISTED)).toEqual(PMD_DIRECTIONS);
        // Galarian Weezing's Sleep: one drawn row, listed as none.
        expect(sheetDirections('Sleep-Anim', frame => frame === 'Sleep-Anim_000_000.png', [])).toEqual(['down']);
    });

    it('believes the atlas over a list that names rows it lacks', () => {
        const lacksLeft = (frame: string) => !frame.startsWith('Idle-Anim_006_');
        expect(sheetDirections('Idle-Anim', lacksLeft, PMD_DIRECTIONS)).toEqual(PMD_DIRECTIONS.filter(d => d !== 'left'));
        expect(sheetDirections('Idle-Anim', () => false, PMD_DIRECTIONS)).toEqual([]);
    });

    it('reads the list only without an atlas, and all eight when it says nothing', () => {
        expect(sheetDirections('Idle-Anim', null, FARIGIRAF_LISTED)).toEqual(FARIGIRAF_LISTED);
        expect(sheetDirections('Idle-Anim', null)).toEqual(PMD_DIRECTIONS);
        expect(sheetDirections('Idle-Anim', null, [])).toEqual(PMD_DIRECTIONS);
    });
});

describe('loadedAtlasFrames', () => {
    it("asks the texture's own frame list, never `getFrame`, which answers any name with the first frame", () => {
        const getFrame = vi.fn(() => ({ name: 'Idle-Anim_000_000.png' }));
        const textures = { exists: (key: string) => key === 'sheet', get: () => ({ has: (f: string) => f === 'a' }), getFrame };
        const frames = loadedAtlasFrames(textures, 'sheet');
        expect([frames?.('a'), frames?.('b')]).toEqual([true, false]);
        expect(getFrame).not.toHaveBeenCalled();
        expect(loadedAtlasFrames(textures, 'other')).toBeNull();
    });
});

describe('PokemonSpriteManager registers the rows its atlas has', () => {
    async function manager(listed: Direction8[] | undefined, drawn?: Direction8[]) {
        const manifest = makeSpriteManifest(['Idle', 'Walk'], { id: '0981', name: 'Farigiraf' });
        manifest.variants['0000'].animations['Idle'].available_directions = listed;
        const fake = fakePhaserScene(manifest, undefined, { sheetRows: { Idle: drawn } });
        const loaded = new PokemonSpriteManager(fake.scene, '0981', { animations: ['Idle'] });
        await loaded.loadStandalone();
        const registered = PMD_DIRECTIONS.filter(d => fake.scene.anims.exists(loaded.getAnimationKey('Idle', d)));
        const shadows = PMD_DIRECTIONS.filter(d => fake.scene.anims.exists(loaded.getShadowAnimationKey('Idle', d)));
        return { loaded, registered, shadows };
    }

    it("all eight of Farigiraf's Idle, body and shadow, though the manifest lists six", async () => {
        const { loaded, registered, shadows } = await manager(FARIGIRAF_LISTED);
        expect(registered).toEqual(PMD_DIRECTIONS);
        expect(shadows).toEqual(PMD_DIRECTIONS);
        expect(loaded.getAvailableDirections('Idle')).toEqual(PMD_DIRECTIONS);
    });

    it('none for a row the atlas lacks, though the manifest lists it', async () => {
        const drawn = PMD_DIRECTIONS.filter(d => d !== 'left');
        const { registered, shadows } = await manager([...PMD_DIRECTIONS], drawn);
        expect(registered).toEqual(drawn);
        expect(shadows).toEqual(drawn);
    });

    it('has the manifest to go on before a sheet is in, and nothing for an animation it does not have', async () => {
        const { loaded } = await manager(FARIGIRAF_LISTED);
        expect(loaded.getAvailableDirections('Walk')).toEqual(PMD_DIRECTIONS);
        expect(loaded.getAvailableDirections('Swing')).toEqual([]);
    });
});
