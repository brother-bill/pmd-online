import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { EFFECT_DEPTH_OVER, EFFECT_DEPTH_UNDER } from '../../dungeon/lib/particle/particle-loader.service';
import { SHADOW_TEXTURE } from '../../../shared/lib/pokemon-sprite/shadow-art';
import { FIGHTER_DEPTH } from '../scenes/colosseum-presenter';
import { BANDS, FIGHTER_NAME_PREFIX, TEXTURE_KEYS, ownerOf, readMirror, shadowCenter, type MirrorObject } from './colosseum-3d-mirror';

const obj = (o: Partial<MirrorObject> & { key?: string }): MirrorObject => ({
    type: 'Image',
    visible: true,
    alpha: 1,
    depth: 0,
    x: 0,
    y: 0,
    ...o,
    texture: o.texture ?? { key: o.key ?? 'x' },
});

describe('readMirror', () => {
    it('sorts the display list into what the 3D view draws', () => {
        const fighter = obj({ type: 'Sprite', name: 'colosseum-red-3', depth: FIGHTER_DEPTH + 0.2, key: 'pokemon-25' });
        const driverShadow = obj({ type: 'Sprite', depth: FIGHTER_DEPTH + 0.2 - 0.00005, key: SHADOW_TEXTURE });
        const ring = obj({ key: TEXTURE_KEYS.ring, depth: FIGHTER_DEPTH - 1 });
        const glow = obj({ key: TEXTURE_KEYS.glow, depth: FIGHTER_DEPTH - 2 });
        const line = obj({ key: TEXTURE_KEYS.startLine, depth: 3 });
        const reticle = obj({ key: TEXTURE_KEYS.reticle, depth: FIGHTER_DEPTH + 54 });
        const chevron = obj({ key: TEXTURE_KEYS.chevron, depth: FIGHTER_DEPTH + 55 });
        const spark = obj({ type: 'Sprite', depth: EFFECT_DEPTH_OVER, key: 'particle-ember' });
        const under = obj({ type: 'Sprite', depth: EFFECT_DEPTH_UNDER, key: 'particle-ring' });
        const torch = obj({ depth: 30.01, key: 'colosseum-torch' });
        const host = obj({ type: 'Sprite', depth: 40.02, key: 'pokemon-105' });
        const hostShadow = obj({ type: 'Sprite', depth: 40.02, key: SHADOW_TEXTURE });
        const crowd = obj({ type: 'RenderTexture', depth: 20.01, visible: true });
        const markNumber = obj({ type: 'Text', depth: FIGHTER_DEPTH + 56 });
        const number = obj({ type: 'Text', depth: FIGHTER_DEPTH + 60 });
        const bars = obj({ type: 'Graphics', depth: FIGHTER_DEPTH - 0.25 });
        const hidden = obj({ type: 'Sprite', name: 'colosseum-blue-1', visible: false, key: 'pokemon-4' });
        const m = readMirror([fighter, driverShadow, ring, glow, line, reticle, chevron, spark, under, torch, host, hostShadow, crowd, number, markNumber, bars, hidden]);

        expect(m.sprites.map(s => [s.role, s.id ?? null])).toEqual([
            ['fighter', 'red-3'],
            ['particle', null],
            ['particle', null],
            ['prop', null],
            ['host', null],
        ]);
        expect(m.decals.map(d => d.kind)).toEqual(['ring', 'glow', 'line']);
        expect(m.shadows).toEqual([driverShadow, hostShadow]);
        expect(m.reticles).toEqual([reticle]);
        expect(m.chevron).toBe(chevron);
        expect(m.numbers).toEqual([number]);
        expect(m.markNumbers).toEqual([markNumber]);
    });

    it('finds the middle of a shadow drawn off its own origin (`drawShadowFrame`)', () => {
        const shadow = obj({ x: 100, y: 200, width: 22, height: 8, displayOriginX: 5, displayOriginY: 0 });
        expect(shadowCenter(shadow)).toEqual({ x: 106, y: 204 });
        expect(shadowCenter({ ...shadow, scaleX: 2, scaleY: 2 })).toEqual({ x: 112, y: 208 });
    });

    it('pins the bands to the 2D depths they read', () => {
        expect(BANDS.particle[0]).toBeLessThanOrEqual(EFFECT_DEPTH_UNDER);
        expect(BANDS.particle[1]).toBeGreaterThan(EFFECT_DEPTH_OVER);
        expect(BANDS.number[0]).toBeLessThanOrEqual(FIGHTER_DEPTH + 60);
        expect(BANDS.number[1]).toBeGreaterThan(FIGHTER_DEPTH + 60);
        expect(BANDS.mark[0]).toBeLessThanOrEqual(FIGHTER_DEPTH + 56);
        expect(BANDS.mark[1]).toBeGreaterThan(FIGHTER_DEPTH + 56);
    });

    it("pins the presenter's and the scene's own names (a rename there must fail here)", () => {
        const root = ['.', 'apps/pmd-online'].map(p => join(process.cwd(), p)).find(p => {
            try {
                readFileSync(join(p, 'src/app/features/colosseum/scenes/colosseum-presenter.ts'));
                return true;
            } catch {
                return false;
            }
        })!;
        const presenter = readFileSync(join(root, 'src/app/features/colosseum/scenes/colosseum-presenter.ts'), 'utf-8');
        const scene = readFileSync(join(root, 'src/app/features/colosseum/scenes/colosseum.scene.ts'), 'utf-8');
        for (const key of [TEXTURE_KEYS.ring, TEXTURE_KEYS.glow, TEXTURE_KEYS.chevron, TEXTURE_KEYS.reticle]) {
            expect(presenter).toContain(`'${key}'`);
        }
        expect(scene + presenter).toContain(TEXTURE_KEYS.startLine);
        expect(presenter).toContain(`setName(\`${FIGHTER_NAME_PREFIX}\${`);
        expect(scene).toMatch(/prop: 30,/);
        expect(scene).toMatch(/host: 40,/);
    });
});

describe('ownerOf', () => {
    const fighters = [
        { x: 100, y: 100, id: 'a' },
        { x: 130, y: 100, id: 'b' },
    ];
    it('picks the fighter a label floats over', () => {
        expect(ownerOf({ x: 128, y: 70 }, fighters)?.id).toBe('b');
        expect(ownerOf({ x: 101, y: 104 }, fighters)?.id).toBe('a');
    });
    it('owns nothing far from every fighter', () => {
        expect(ownerOf({ x: 300, y: 70 }, fighters)).toBeNull();
        expect(ownerOf({ x: 100, y: 140 }, fighters)).toBeNull();
    });
});
