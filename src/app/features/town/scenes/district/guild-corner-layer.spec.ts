import { signal } from '@angular/core';
import type Phaser from 'phaser';
import type { GuildEmblem, PlayerCard } from '@singularity/pmd-contracts';
import type { DistrictInteractable } from '../../../../core/scenes/district-kit/district-interactables';
import { isInteractableKey } from '../../../../core/scenes/district-kit/district-interactables';
import { hudClearanceCount } from '../../../../shared/lib/canvas-text/hud-clearance';
import type { GuildLampRow, PennantGuildCard } from '../../lib/guild-corner/guild-lamps.contract';
import type { GuildCornerView } from '../../services/guild-roll/guild-corner.service';
import { GUILD_BANNER_SIZE } from '../../ui/guild-emblem/guild-banner';
import { GUILD_BANNER_POI, GUILD_BOOK_POI, GuildCornerLayer, cornerGuildmateKey } from './guild-corner-layer';
import { GUILD_LAMP_SIZE, GUILD_PENNANTS_SIZE } from '../../ui/guild-emblem/guild-lamp-art';
import { GUILD_CORNER_BANNER, GUILD_CORNER_BOOK, GUILD_CORNER_LAMPS, GUILD_CORNER_PENNANTS, GUILD_CORNER_SPOTS, GUILD_HALL_STATIONS } from './guild-hall-stations';

/** The Guild corner's drawing half: the banner and the stand-ins, reconciled every frame (doc 102 §4 idea 1). */

const EMBLEM: GuildEmblem = { shape: 'shield', symbol: 'beacon', primary: 'navy', secondary: 'gold' };
const player = (userId: number, leaderSpecies = 'Pikachu') =>
    ({ userId, teamName: `Team ${userId}`, alias: `Player ${userId}`, aliasAvatar: 'Eevee', leaderSpecies, rankTier: 1 }) satisfies PlayerCard;
const view = (players: ReturnType<typeof player>[], guild: Partial<PennantGuildCard> = {}, weekHome: GuildCornerView['weekHome'] = null, lamps: GuildLampRow | null = null): GuildCornerView => ({
    weekHome,
    lamps,
    night: null,
    book: false,
    guild: { id: 7, name: 'Lamp Bearers', tag: 'LAMP', emblem: EMBLEM, ...guild } as PennantGuildCard,
    guildmates: players.map((card, spot) => ({ spot, player: card })),
});

interface Body { species: string; x: number; removed: boolean }

function setup(options: { art?: boolean; hold?: boolean } = {}) {
    const ready = signal(true);
    const bodies: Body[] = [];
    const rows = new Map<string, { def: DistrictInteractable; body?: Body }>();
    const images: { key: string; destroyed: boolean }[] = [];
    const textures = new Set<string>();
    const cell = vi.fn(() => (options.art === false ? null : new Uint8ClampedArray(24 * 24 * 4)));
    let release: () => void = () => undefined;
    const held = options.hold ? new Promise<void>(resolve => (release = resolve)) : Promise.resolve();
    const game = {};
    const scene = {
        game,
        textures: { exists: (key: string) => textures.has(key), addCanvas: (key: string) => void textures.add(key) },
        add: {
            image: (_x: number, _y: number, key: string) => {
                const image = { key, destroyed: false, setDepth: () => image, setOrigin: () => image, once: (_event: string, fn: () => void) => void (image.gone = fn), gone: () => undefined as void, destroy: () => { image.destroyed = true; image.gone(); } };
                images.push(image);
                return image;
            },
        },
    } as unknown as Phaser.Scene;
    const layer = new GuildCornerLayer<Body>(scene, { cell, ready }, {
        stand: async (at, species) => {
            await held;
            if (species === 'NoSheet') return null;
            const body = { species, x: at.x, removed: false };
            bodies.push(body);
            return body;
        },
        remove: body => void (body.removed = true),
        addInteractable: (def, body) => void rows.set(def.key, { def, body }),
        removeInteractable: key => void rows.delete(key),
    });
    const sync = async (next: GuildCornerView | null, here: (id: number) => boolean = () => false) => {
        layer.sync(next, card => here(card.userId));
        await new Promise(resolve => setTimeout(resolve, 0));
    };
    return { layer, sync, bodies, rows, images, cell, ready, release, game };
}

const standing = (bodies: Body[]) => bodies.filter(body => !body.removed).map(body => body.species);

describe('GuildCornerLayer', () => {
    // jsdom draws no canvas: the banner's pixels are `guild-banner.spec.ts`'s.
    beforeEach(() => {
        vi.stubGlobal('ImageData', class {});
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ putImageData: vi.fn() } as never);
    });
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('stands each guildmate on their spot, a walk-up to their player card named for them', async () => {
        const h = setup();
        await h.sync(view([player(2, 'Totodile'), player(3, 'Eevee')]));
        expect(standing(h.bodies)).toEqual(['Totodile', 'Eevee']);
        const row = h.rows.get(cornerGuildmateKey(2))!;
        expect(isInteractableKey(row.def.key)).toBe(true);
        expect(row.def).toMatchObject({
            x: GUILD_CORNER_SPOTS[0].x, y: GUILD_CORNER_SPOTS[0].y, response: { kind: 'card' },
            label: { key: 'story.guild-corner.stand-in', params: { player: 'Player 2' }, speciesParams: { species: 'Totodile' } },
        });
        expect(row.body?.species).toBe('Totodile');
        expect(h.layer.guildmateAt(cornerGuildmateKey(2))?.alias).toBe('Player 2');
        expect(h.layer.guildmateAt(cornerGuildmateKey(9))).toBeNull();
    });

    it('draws nothing twice while nothing changes, and takes down whoever is no longer shown', async () => {
        const h = setup();
        await h.sync(view([player(2), player(3)]));
        await h.sync(view([player(2), player(3)]));
        expect(h.bodies).toHaveLength(2);
        expect(h.images).toHaveLength(1);
        await h.sync(view([player(2)]));
        expect(h.bodies.map(body => body.removed)).toEqual([false, true]);
        expect(h.rows.has(cornerGuildmateKey(3))).toBe(false);
    });

    it('a guildmate really in the room takes the place of their stand-in, which comes back when they go', async () => {
        const h = setup();
        await h.sync(view([player(2), player(3)]), id => id === 2);
        expect(h.rows.has(cornerGuildmateKey(2))).toBe(false);
        expect(h.rows.has(cornerGuildmateKey(3))).toBe(true);
        await h.sync(view([player(2), player(3)]));
        expect(h.rows.has(cornerGuildmateKey(2))).toBe(true);
    });

    it('drops a body whose guildmate was taken off while its sheet loaded, and offers none that never came', async () => {
        const h = setup({ hold: true });
        await h.sync(view([player(2)]));
        await h.sync(view([]));
        h.release();
        await h.sync(view([player(3, 'NoSheet')]));
        expect(standing(h.bodies)).toEqual([]);
        expect(h.rows.has(cornerGuildmateKey(2))).toBe(false);
        expect(h.rows.has(cornerGuildmateKey(3))).toBe(false);
        expect(h.layer.guildmateAt(cornerGuildmateKey(3))).toBeNull();
    });

    it('hangs the banner beside the Guild Roll, says the Guild in words, and opens the Guild\'s card', async () => {
        const h = setup();
        await h.sync(view([]));
        expect(h.images).toHaveLength(1);
        expect(h.rows.get(GUILD_BANNER_POI)!.def).toMatchObject({
            ...GUILD_CORNER_BANNER.foot,
            label: { key: 'story.guild_roll.guild-label', params: { name: 'Lamp Bearers', tag: 'LAMP' } },
            response: { kind: 'card' },
        });
        // On the post between the ladder and the Roll's board: neither the board nor the window behind it.
        const roll = GUILD_HALL_STATIONS.find(row => row.key === 'guildRoll')!;
        expect(GUILD_CORNER_BANNER.corner.x + GUILD_BANNER_SIZE.width).toBeLessThan(roll.x - 21);
        expect(GUILD_CORNER_BANNER.corner.x + GUILD_BANNER_SIZE.width / 2).toBe(396.5);
    });

    it('says whose home is the home of the week under the same banner, and the Guild again when none is', async () => {
        const h = setup();
        const label = () => h.rows.get(GUILD_BANNER_POI)!.def.label;
        const week = { player: player(3), changed: false, own: false };
        await h.sync(view([]));
        await h.sync(view([], {}, week));
        expect(label()).toEqual({ key: 'story.guild-corner.week-home', params: { player: 'Player 3' } });
        await h.sync(view([], {}, { ...week, own: true }));
        expect(label()).toEqual({ key: 'story.guild-corner.week-home-own' });
        await h.sync(view([]));
        expect(label()).toMatchObject({ key: 'story.guild_roll.guild-label' });
        // The cloth itself never came down for the words.
        expect(h.images.map(image => image.destroyed)).toEqual([false]);
    });

    it('names the next guild night on the banner, before the home of the week (doc 102 §4 idea 7)', async () => {
        const h = setup();
        const night = { day: 'Friday', time: '8:00 PM' };
        await h.sync({ ...view([], {}, { player: player(3), changed: false, own: false }), night });
        expect(h.rows.get(GUILD_BANNER_POI)!.def.label).toEqual({ key: 'story.guild_roll.night.line', params: night });
        await h.sync(view([]));
        expect(h.rows.get(GUILD_BANNER_POI)!.def.label).toMatchObject({ key: 'story.guild_roll.guild-label' });
    });

    it('waits for the emblem\'s art, and asks once when it cannot be drawn', async () => {
        const late = setup();
        late.ready.set(false);
        await late.sync(view([]));
        expect(late.images).toHaveLength(0);
        expect(late.rows.has(GUILD_BANNER_POI)).toBe(true);
        late.ready.set(true);
        await late.sync(view([]));
        expect(late.images).toHaveLength(1);

        const none = setup({ art: false });
        await none.sync(view([]));
        const asked = none.cell.mock.calls.length;
        await none.sync(view([]));
        expect(none.cell.mock.calls.length).toBe(asked);
        expect(none.images).toHaveLength(0);
    });

    it('hangs the week\'s lamps and the pennants, a new picture only when either changes (idea 2)', async () => {
        const h = setup();
        const up = () => h.images.filter(image => !image.destroyed).map(image => image.key).filter(key => !key.startsWith('guild-banner:'));
        const row = (lit: number): GuildLampRow => ({ weekKey: '2026-W53', size: 3, lit: Array.from({ length: lit }, () => ({ deed: 'raid' as const })), mayLight: true });
        const pennants = [{ boss: 'Rayquaza', dexNo: 384, weekKey: '2026-W41' }];
        await h.sync(view([], {}, null, row(1)));
        expect(up()).toEqual(['guild-lamps:3:1']);
        await h.sync(view([], { pennants }, null, row(1)));
        expect(h.images).toHaveLength(3);
        expect(up()).toEqual(['guild-lamps:3:1', 'guild-pennants:384']);
        await h.sync(view([], { pennants }, null, row(2)));
        expect(up()).toEqual(['guild-pennants:384', 'guild-lamps:3:2']);
        // The clock keeps off all three, and off none once the Guild is left.
        expect(hudClearanceCount(h.game)).toBe(3);
        await h.sync(view([], { pennants: [] }));
        expect(up()).toEqual([]);
        await h.sync(null);
        expect(hudClearanceCount(h.game)).toBe(0);
    });

    it('lays the Guild\'s book on the rug while it can be read, a walk-up of its own (idea 8)', async () => {
        const h = setup();
        const books = () => h.images.filter(image => image.key.startsWith('guild-book:') && !image.destroyed);
        await h.sync(view([]));
        expect(books()).toHaveLength(0);
        expect(h.rows.has(GUILD_BOOK_POI)).toBe(false);
        await h.sync({ ...view([]), book: true });
        await h.sync({ ...view([]), book: true });
        expect(books().map(image => image.key)).toEqual(['guild-book:navy:gold']);
        expect(h.rows.get(GUILD_BOOK_POI)!.def).toMatchObject({ ...GUILD_CORNER_BOOK.foot, label: { key: 'story.guild_book.title' }, response: { kind: 'card' } });
        await h.sync(view([]));
        expect(books()).toHaveLength(0);
        expect(h.rows.has(GUILD_BOOK_POI)).toBe(false);
    });

    it('keeps the lamps between the two posts and off the board\'s papers, and the pennants right under the banner', () => {
        const half = (GUILD_LAMP_SIZE.width * 5) / 2;
        expect(GUILD_CORNER_LAMPS.x - half).toBeGreaterThanOrEqual(403);
        expect(GUILD_CORNER_LAMPS.x + half).toBeLessThanOrEqual(487);
        expect(GUILD_CORNER_LAMPS.y + GUILD_LAMP_SIZE.height).toBeLessThan(154);
        const foot = GUILD_CORNER_BANNER.corner.y + GUILD_BANNER_SIZE.height;
        expect(GUILD_CORNER_PENNANTS.y).toBeGreaterThanOrEqual(foot);
        expect(GUILD_CORNER_PENNANTS.y + GUILD_PENNANTS_SIZE.height).toBeLessThan(GUILD_CORNER_BANNER.foot.y);
    });

    it('clears the whole corner when the Guild is left, and changes the banner with the Guild', async () => {
        const h = setup();
        await h.sync(view([player(2)]));
        await h.sync(view([player(2)], { emblem: { ...EMBLEM, primary: 'crimson' } }));
        expect(h.images.map(image => image.destroyed)).toEqual([true, false]);
        // The clock keeps off the one banner that hangs, and off none once it is down.
        expect(hudClearanceCount(h.game)).toBe(1);
        await h.sync(null);
        expect(hudClearanceCount(h.game)).toBe(0);
        expect(h.rows.size).toBe(0);
        expect(standing(h.bodies)).toEqual([]);
        expect(h.images.every(image => image.destroyed)).toBe(true);
    });
});
