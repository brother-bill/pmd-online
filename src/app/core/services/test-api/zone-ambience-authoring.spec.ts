import { enableProdMode, isDevMode } from '@angular/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());
import { TestApiService } from './test-api.service';
import { environment } from '../../../../environments/environment';
import type { WaterProposalOptions, WaterProposalResult } from '../../../features/town/scenes/district/ambience/authoring/water-proposal';
import { previewProposal } from '../../../features/town/scenes/district/ambience/authoring/painting-proposal';
import type { Scene } from 'phaser';

const options: WaterProposalOptions = { mask: { hue: [180, 210], minSaturation: 0.8, minLightness: 0.3, maxLightness: 0.7, erode: 0, minRegionPx: 1 } };
interface Api { proposeZoneWater(options: WaterProposalOptions, preview?: boolean): Promise<WaterProposalResult | null>; clearZoneWaterPreview(): boolean }
const testWindow = window as unknown as { __pmdTestApi?: Api };
const initialDebug = environment.debugHooks;
afterEach(() => { delete testWindow.__pmdTestApi; environment.debugHooks = initialDebug; vi.unstubAllGlobals(); vi.restoreAllMocks(); });
function setup() {
    const listeners = new Map<string, Set<() => void>>();
    const events = {
        once: (name: string, fn: () => void) => { const set = listeners.get(name) ?? new Set(); set.add(fn); listeners.set(name, set); },
        off: (name: string, fn: () => void) => listeners.get(name)?.delete(fn),
    };
    const graphics = { setPosition: vi.fn(), setDepth: vi.fn(), lineStyle: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), closePath: vi.fn(), strokePath: vi.fn(), destroy: vi.fn() };
    const source = document.createElement('canvas'); source.width = 3; source.height = 3;
    const context = { drawImage: vi.fn(), getImageData: vi.fn(() => ({ width: 3, height: 3, data: new Uint8ClampedArray(Array.from({ length: 9 }, () => [0, 170, 255, 255]).flat()) })) };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as unknown as CanvasRenderingContext2D);
    const scene = { row: { slug: 'test-lake' }, worldArt: { below: { x: 10, y: 20, displayOriginX: 0, displayOriginY: 0, depth: 0, texture: { getSourceImage: () => source } } }, events, scene: { isActive: () => true }, add: { graphics: vi.fn(() => graphics) } };
    const scenes = { getCurrentScene: vi.fn(() => scene) };
    const service = Object.create(TestApiService.prototype) as TestApiService;
    Object.assign(service, { scenes, installEventLogs: vi.fn().mockResolvedValue(undefined) });
    // Install as a granted production admin would; the authoring gate remains independent.
    (service as unknown as { installHooks(): void }).installHooks();
    return { api: testWindow.__pmdTestApi!, scenes, scene, graphics, context, listeners, emit: (name: string) => [...listeners.get(name) ?? []].forEach(fn => fn()) };
}
describe('zone water authoring test API', () => {
    it('exports native JSON, draws removable polygons and releases replaced previews/listeners', async () => {
        const { api, graphics, listeners } = setup();
        expect((await api.proposeZoneWater(options, true))?.proposal?.painting).toEqual({ width: 3, height: 3 });
        expect(graphics.strokePath).toHaveBeenCalledTimes(1);
        await api.proposeZoneWater(options, true);
        expect(graphics.destroy).toHaveBeenCalledTimes(1);
        expect(api.clearZoneWaterPreview()).toBe(true);
        api.clearZoneWaterPreview();
        expect(graphics.destroy).toHaveBeenCalledTimes(2);
        expect(listeners.get('shutdown')?.size).toBe(0);
    });
    it('cancels stale async completion on shutdown/restart and cleans mounted previews on destruction', async () => {
        const { api, graphics, emit } = setup();
        const pending = api.proposeZoneWater(options, true);
        emit('shutdown');
        expect(await pending).toBeNull();
        expect(graphics.strokePath).not.toHaveBeenCalled();
        await api.proposeZoneWater(options, true);
        emit('destroy');
        expect(graphics.destroy).toHaveBeenCalledTimes(1);
    });
    it('cancels pending preview on explicit removal or a scene switch', async () => {
        const { api, scenes, scene, graphics, listeners } = setup();
        const pending = api.proposeZoneWater(options, true);
        api.clearZoneWaterPreview();
        expect(await pending).toBeNull();
        const switched = api.proposeZoneWater(options, true);
        scenes.getCurrentScene.mockReturnValue({ ...scene });
        expect(await switched).toBeNull();
        expect(graphics.strokePath).not.toHaveBeenCalled();
        expect(listeners.get('shutdown')?.size).toBe(0);
    });
    it('reports CORS failures without retaining scratch pixels or mounting preview', async () => {
        const { api, context, graphics, listeners } = setup();
        context.getImageData.mockImplementation(() => { throw new DOMException('tainted', 'SecurityError'); });
        const result = await api.proposeZoneWater(options, true);
        expect(result?.proposal).toBeNull();
        expect(result?.issues[0]).toContain('CORS');
        expect(graphics.strokePath).not.toHaveBeenCalled();
        expect(listeners.get('shutdown')?.size).toBe(0);
    });
    it('rejects production admin hooks and permits optimized debugHooks builds without a debug query', async () => {
        const { api, context } = setup();
        // Exercise Angular's real production boundary, not a per-file module mock
        // that cannot replace imports cached by another isolate:false spec.
        vi.stubGlobal('ngDevMode', true);
        enableProdMode();
        expect(isDevMode()).toBe(false);
        environment.debugHooks = false;
        expect(await api.proposeZoneWater(options, true)).toBeNull();
        expect(api.clearZoneWaterPreview()).toBe(false);
        expect(context.drawImage).not.toHaveBeenCalled();
        environment.debugHooks = true;
        expect((await api.proposeZoneWater(options))?.proposal).not.toBeNull();
    });
    it('outlines holes distinctly and makes direct preview destruction idempotent', () => {
        const { scene, graphics } = setup();
        const ring = [{ x: 0, y: 0 }, { x: 3, y: 0 }, { x: 3, y: 3 }, { x: 0, y: 3 }];
        const cleanup = previewProposal(scene as unknown as Scene, { proposal: { version: 1, slug: 'test-lake', painting: { width: 3, height: 3 }, water: [{ id: 'lake', kind: 'still', outline: ring, holes: [[{ x: 1, y: 1 }, { x: 2, y: 1 }, { x: 1, y: 2 }]] }] }, issues: [], selectedPixels: 8, componentCount: 1 });
        expect(graphics.strokePath).toHaveBeenCalledTimes(2);
        expect(graphics.setPosition).toHaveBeenCalledWith(10, 20);
        cleanup(); cleanup();
        expect(graphics.destroy).toHaveBeenCalledTimes(1);
    });
});
