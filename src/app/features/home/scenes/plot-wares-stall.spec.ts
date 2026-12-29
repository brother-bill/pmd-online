import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { Subject, of } from 'rxjs';
import { PlotScene } from './plot.scene';
import { usePacks } from '../../../shared/config/pack-switch';
import { SHOP_DIALOG } from '../../../core/dialogs/shop.dialog';
import { WARES_MENU_DIALOG } from '../../../core/dialogs/wares-menu.dialog';
import { WARES_KEEPER, WARES_KEEPER_3D_OFFSET, WARES_STALLS, WARES_STALL_ART, waresStallBox } from '../config/wares-stall';

/**
 * The plot scene's half of Sudowoodo's stall (owner playtest 2026-11-21):
 * what the walk-up says and opens, what the camp draws and makes solid, and
 * what it hands the 3D view. Where each camp's stall stands is
 * `wares-stall-reach.spec.ts`'s.
 */
type Methods = Record<string, (...args: unknown[]) => unknown>;
const methods = PlotScene.prototype as unknown as Methods;
const call = (subject: object, name: string, ...args: unknown[]) => methods[name].call(subject, ...args);

const AT = WARES_STALLS.forest;

function subject(fields: Record<string, unknown> = {}) {
    const closed = new Subject<unknown>();
    const images: { key: string; x: number; y: number; depth: number; destroy: ReturnType<typeof vi.fn> }[] = [];
    const base = {
        anchors: { door: { x: 228, y: 204 }, wares: { ...AT } } as Record<string, { x: number; y: number } | undefined>,
        yardOrigin: { x: 140, y: 116 },
        map: { colliders: [{ kind: 'rect', x: 0, y: 0, w: 8, h: 8 }], widthPx: 504, heightPx: 552 },
        storyText: (key: string) => key,
        dialogService: { openDialog: vi.fn(() => ({ closed })) },
        dialogBusy: false,
        view2d: { camp: () => false },
        visits: { readOnly: () => false },
        crashReports: { reportRejection: () => () => undefined },
        textures: { exists: () => true },
        add: {
            image: (x: number, y: number, key: string) => {
                const image = {
                    key, x, y, depth: 0, destroy: vi.fn(),
                    setOrigin() { return image; },
                    setDepth(depth: number) { image.depth = depth; return image; },
                };
                images.push(image);
                return image;
            },
        },
        registerLightingArt: vi.fn(),
        pokemonLoader: { loadPokemon: vi.fn(async () => null) },
        stageOwns: () => true,
    };
    const scene = Object.assign(Object.create(PlotScene.prototype) as object, base, fields) as typeof base & Record<string, unknown>;
    return { scene, images, closed };
}

describe("Sudowoodo's stall on the plot scene", () => {
    it('names his Wares at the walk-up, and opens the shop by its key with the Wares counter', () => {
        const { scene, closed } = subject();
        expect(call(scene, 'promptLabel', 'wares')).toBe('story.home.plot.wares.label');
        expect(call(scene, 'openAnchor', 'wares')).toBe(true);
        expect(scene.dialogService.openDialog).toHaveBeenCalledWith(SHOP_DIALOG, expect.objectContaining({ data: { kind: 'wares' } }));
        // The walker holds still while the counter is open, and is let go when it closes.
        expect(scene.dialogBusy).toBe(true);
        closed.next(undefined);
    });

    it('lets the walker go when the shop does not open', async () => {
        const { scene } = subject();
        scene.dialogService.openDialog.mockImplementation(() => { throw new Error('no chunk'); });
        expect(call(scene, 'openAnchor', 'wares')).toBe(true);
        await Promise.resolve();
        expect(scene.dialogBusy).toBe(false);
    });

    /** A dialog layer whose menu answers what the player chose; the counter stays open. */
    const answering = (choice: 'walk-in' | undefined) => ({ openDialog: vi.fn((key: unknown) => ({ closed: key === WARES_MENU_DIALOG ? of(choice) : new Subject<unknown>() })) });

    it('asks first where the shop can be walked into, and loads nothing of it for a player who only used the menu', async () => {
        usePacks();
        onTestFinished(() => usePacks(false));
        const menu = new Subject<undefined>();
        const throughDoor = vi.fn();
        const waresShop = vi.fn();
        const { scene } = subject({ throughDoor, waresShop, dialogService: { openDialog: vi.fn(() => ({ closed: menu })) } });
        call(scene, 'openAnchor', 'wares');
        // Held like a yes/no question: the press that opened it does not answer it.
        expect(scene.dialogService.openDialog).toHaveBeenCalledExactlyOnceWith(WARES_MENU_DIALOG, expect.anything(), { prompt: true });
        expect(scene.dialogBusy).toBe(true);
        menu.next(undefined);
        await vi.waitFor(() => expect(scene.dialogBusy).toBe(false));
        expect(throughDoor).not.toHaveBeenCalled();
        expect(waresShop).not.toHaveBeenCalled();
    });

    it('asks the same on a device without 3D, which buys today\'s furniture from the menu too', () => {
        usePacks();
        onTestFinished(() => usePacks(false));
        const { scene } = subject({ view2d: { camp: () => true } });
        call(scene, 'openAnchor', 'wares');
        expect(scene.dialogService.openDialog).toHaveBeenCalledExactlyOnceWith(WARES_MENU_DIALOG, expect.anything(), { prompt: true });
    });

    it('is walked into as through a door, black before any of it is fetched, and the walker is held until the player is out', async () => {
        usePacks();
        onTestFinished(() => usePacks(false));
        const steps: string[] = [];
        const { scene, closed } = subject({
            dialogService: answering('walk-in'),
            waresShop: async () => { steps.push('shop'); return { closed }; },
            throughDoor: async (indoors: () => Promise<void>) => { steps.push('black'); await indoors(); steps.push('camp'); },
        });
        call(scene, 'openAnchor', 'wares');
        await vi.waitFor(() => expect(steps).toEqual(['black', 'shop']));
        expect(scene.dialogBusy).toBe(true);
        closed.next(undefined);
        await vi.waitFor(() => expect(scene.dialogBusy).toBe(false));
        expect(steps).toEqual(['black', 'shop', 'camp']);
        expect(scene.dialogService.openDialog).toHaveBeenCalledOnce();
    });

    it('lets the walker go when that shop fails, and opens the counter where there is only that', async () => {
        usePacks();
        onTestFinished(() => usePacks(false));
        const throughDoor = async (indoors: () => Promise<void>) => indoors();
        const failed = subject({ throughDoor, dialogService: answering('walk-in'), waresShop: async () => { throw new Error('no chunk'); } }).scene;
        call(failed, 'openAnchor', 'wares');
        await vi.waitFor(() => expect(failed.dialogBusy).toBe(false));
        const counter = subject({ throughDoor, dialogService: answering('walk-in'), waresShop: async () => null }).scene;
        call(counter, 'openAnchor', 'wares');
        await vi.waitFor(() => expect(counter.dialogService.openDialog).toHaveBeenLastCalledWith(SHOP_DIALOG, expect.objectContaining({ data: { kind: 'wares' } })));
        expect(counter.dialogBusy).toBe(true);
    });

    it('opens nothing where no stall stands (a visit, a home zone)', () => {
        const { scene } = subject({ anchors: { door: { x: 228, y: 204 } } });
        expect(call(scene, 'openAnchor', 'wares')).toBe(false);
        expect(scene.dialogService.openDialog).not.toHaveBeenCalled();
    });

    it("draws the square's stall sheets on the point, awning behind the keeper, counter in front of him and of a walker behind it", async () => {
        const { scene, images } = subject();
        await call(scene, 'createWaresStall', { generation: 0, owner: 0 });
        expect(images.map(image => [image.x, image.y])).toEqual([
            [AT.x + WARES_STALL_ART.back.dx, AT.y + WARES_STALL_ART.back.dy],
            [AT.x + WARES_STALL_ART.counter.dx, AT.y + WARES_STALL_ART.counter.dy],
        ]);
        const [back, counter] = images;
        expect(counter.depth).toBeGreaterThan(back.depth);
        // Graded with the dusk like every other piece of the camp.
        expect(scene.registerLightingArt).toHaveBeenCalledWith({ sprite: back, kind: 'surface' });
        // His atlas is asked for with the station set, never a full variant.
        expect(scene.pokemonLoader.loadPokemon).toHaveBeenCalledWith(scene, expect.any(String), 'Sudowoodo', { animations: ['Idle'] });
    });

    it('draws nothing where no stall stands', async () => {
        const { scene, images } = subject({ anchors: {} });
        await call(scene, 'createWaresStall', { generation: 0, owner: 0 });
        expect(images).toEqual([]);
        expect(scene.pokemonLoader.loadPokemon).not.toHaveBeenCalled();
    });

    it("makes the stall's box solid ground: in the camp's colliders while it stands, never otherwise", () => {
        const { scene } = subject();
        expect(call(scene, 'campColliders')).toContainEqual({ kind: 'rect', ...waresStallBox(AT) });
        const bare = subject({ anchors: {} }).scene;
        expect(call(bare, 'campColliders')).toBe(bare.map.colliders);
    });

    it('hands the 3D view Sudowoodo as a body behind his counter once his sprite stands, idle and facing the road, stood back from his 2D point (owner 2026-11-23)', () => {
        const { scene } = subject({
            waresStall: { keeper: { sprite: { x: AT.x, y: AT.y, scene: {} }, shadow: {} } },
        });
        const back = { x: AT.x + WARES_KEEPER_3D_OFFSET.dx, y: AT.y + WARES_KEEPER_3D_OFFSET.dy };
        expect(WARES_KEEPER_3D_OFFSET.dy).toBeLessThan(0);
        expect(call(scene, 'waresKeeperFrames')).toEqual([
            expect.objectContaining({ id: WARES_KEEPER.id, species: 'Sudowoodo', x: back.x, y: back.y, dir: 'down', moving: false }),
        ]);
        expect(call(subject().scene, 'waresKeeperFrames')).toEqual([]);
        // The packs' shop is a hut with a door: he is inside it.
        usePacks();
        onTestFinished(() => usePacks(false));
        expect(call(scene, 'waresKeeperFrames')).toEqual([]);
    });
});
