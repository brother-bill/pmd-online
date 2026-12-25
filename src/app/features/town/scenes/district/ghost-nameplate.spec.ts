import type Phaser from 'phaser';
import type { GuildEmblem } from '@singularity/pmd-contracts';
import * as canvas from '../../ui/guild-emblem/guild-emblem-canvas';
import { GhostNameplate } from './ghost-nameplate';

const EMBLEM: GuildEmblem = { shape: 'shield', symbol: 'beacon', primary: 'navy', secondary: 'gold' };

/** A name 100 world px wide and 8 high; a stand-in with no raster draws the emblem at 24. */
function setup(options: { ready?: boolean; art?: boolean } = {}) {
    const words = {
        x: 50, y: 40, depth: 9, text: 'Eve [LAMP]', displayWidth: 100, displayHeight: 8,
        setX: vi.fn((x: number) => { words.x = x; return words; }),
        setPosition: vi.fn((x: number, y: number) => { Object.assign(words, { x, y }); return words; }),
        setText: vi.fn((text: string) => { words.text = text; return words; }),
        setColor: vi.fn(), setVisible: vi.fn(), destroy: vi.fn(),
    };
    const pictures: { x: number; y: number; visible: boolean; destroy: ReturnType<typeof vi.fn> }[] = [];
    const image = vi.fn((x: number, y: number) => {
        const picture = {
            x, y, visible: true, displayHeight: 24,
            setDepth: () => picture, setScale: () => picture,
            setVisible: (visible: boolean) => { picture.visible = visible; return picture; },
            setPosition: (px: number, py: number) => { Object.assign(picture, { x: px, y: py }); return picture; },
            destroy: vi.fn(),
        };
        pictures.push(picture);
        return picture;
    });
    const scene = { add: { image }, textures: { exists: () => false, addCanvas: vi.fn() } };
    const sheet = { ready: () => options.ready ?? true, cell: () => null };
    const drawn = vi.spyOn(canvas, 'guildEmblemCanvas').mockReturnValue(options.art === false ? null : document.createElement('canvas'));
    const plate = (emblem?: GuildEmblem) =>
        new GhostNameplate(scene as unknown as Phaser.Scene, words as unknown as Phaser.GameObjects.Text, sheet, emblem);
    return { words, pictures, image, sheet, drawn, plate };
}

describe('GhostNameplate (doc 102 §4 idea 5)', () => {
    afterEach(() => vi.restoreAllMocks());

    it('is the words alone, where the room put them, with no Guild', () => {
        const h = setup();
        h.plate().setPosition(70, 30);
        expect(h.words).toMatchObject({ x: 70, y: 30 });
        expect(h.image).not.toHaveBeenCalled();
    });

    it('centers the emblem and the words together over the head, and moves with it', () => {
        const h = setup();
        const plate = h.plate(EMBLEM);
        plate.setPosition(70, 30);
        const [emblem] = h.pictures;
        const left = emblem!.x - 12;
        const right = h.words.x + h.words.displayWidth / 2;
        expect((left + right) / 2).toBeCloseTo(70);
        // Clear of the words, and level with their middle.
        expect(emblem!.x + 12).toBeLessThan(h.words.x - h.words.displayWidth / 2);
        expect(emblem!.y).toBe(26);
        expect(h.image).toHaveBeenCalledTimes(1);
    });

    it('waits for the art, and shows it on the frame it is in', () => {
        const h = setup({ ready: false });
        const plate = h.plate(EMBLEM);
        plate.setPosition(70, 30);
        expect(h.words.x).toBe(70);
        h.sheet.ready = () => true;
        plate.setPosition(70, 30);
        expect(h.pictures).toHaveLength(1);
    });

    it('stays words when the art cannot be read, and does not ask every frame', () => {
        const h = setup({ art: false });
        const plate = h.plate(EMBLEM);
        plate.setPosition(70, 30);
        plate.setPosition(71, 30);
        expect(h.words.x).toBe(71);
        expect(h.drawn).toHaveBeenCalledTimes(1);
    });

    it('hides, changes and goes with its ghost', () => {
        const h = setup();
        const plate = h.plate(EMBLEM);
        plate.setVisible(false);
        expect(h.pictures[0]!.visible).toBe(false);
        plate.setEmblem({ ...EMBLEM, primary: 'rose' });
        expect(h.pictures[0]!.destroy).toHaveBeenCalled();
        expect(h.pictures[1]!.visible).toBe(false);
        plate.destroy();
        expect(h.pictures[1]!.destroy).toHaveBeenCalled();
        expect(h.words.destroy).toHaveBeenCalled();
        const bare = h.plate(EMBLEM);
        bare.setPosition(50, 40);
        bare.setEmblem(null);
        expect(h.words.x).toBe(50);
    });
});
