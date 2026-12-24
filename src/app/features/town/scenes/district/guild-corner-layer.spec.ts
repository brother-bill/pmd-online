import { signal } from '@angular/core';
import type Phaser from 'phaser';
import type { GuildCard, GuildEmblem, PlayerCard } from '@singularity/pmd-contracts';
import type { DistrictInteractable } from '../../../../core/scenes/district-kit/district-interactables';
import { isInteractableKey } from '../../../../core/scenes/district-kit/district-interactables';
import type { GuildCornerView } from '../../services/guild-roll/guild-corner.service';
import { GUILD_BANNER_POI, GuildCornerLayer, cornerGuildmateKey } from './guild-corner-layer';
import { GUILD_CORNER_BANNER, GUILD_CORNER_SPOTS, GUILD_HALL_STATIONS } from './guild-hall-stations';

/** The Guild corner's drawing half: the banner and the stand-ins, reconciled every frame (doc 102 §4 idea 1). */

const EMBLEM: GuildEmblem = { shape: 'shield', symbol: 'beacon', primary: 'navy', secondary: 'gold' };
const player = (userId: number, leaderSpecies = 'Pikachu') =>
    ({ userId, teamName: `Team ${userId}`, alias: `Player ${userId}`, aliasAvatar: 'Eevee', leaderSpecies, rankTier: 1 }) satisfies PlayerCard;
const view = (players: ReturnType<typeof player>[], guild: Partial<GuildCard> = {}): GuildCornerView => ({
    guild: { id: 7, name: 'Lamp Bearers', tag: 'LAMP', emblem: EMBLEM, ...guild } as GuildCard,
    guildmates: players.map((card, spot) => ({ spot, player: card })),
});

interface Body { species: string; x: number; removed: boolean }

function setup(options: { art?: boolean; hold?: boolean } = {}) {
    const ready = signal(true);
    const bodies: Body[] = [];
    const rows = new Map<string, { def: DistrictInteractable; body?: Body }>();
    const images: { key: string; destroyed: boolean }[] = [];
    const textures = new Set<string>();
    const partCanvas = vi.fn(() => (options.art === false ? null : ({ getContext: () => ({ drawImage: vi.fn() }) } as unknown as HTMLCanvasElement)));
    let release: () => void = () => undefined;
    const held = options.hold ? new Promise<void>(resolve => (release = resolve)) : Promise.resolve();
    const scene = {
        textures: { exists: (key: string) => textures.has(key), addCanvas: (key: string) => void textures.add(key) },
        add: {
            image: (_x: number, _y: number, key: string) => {
                const image = { key, destroyed: false, setDepth: () => image, destroy: () => void (image.destroyed = true) };
                images.push(image);
                return image;
            },
        },
    } as unknown as Phaser.Scene;
    const layer = new GuildCornerLayer<Body>(scene, { partCanvas, ready }, {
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
    return { layer, sync, bodies, rows, images, partCanvas, ready, release };
}

const standing = (bodies: Body[]) => bodies.filter(body => !body.removed).map(body => body.species);

describe('GuildCornerLayer', () => {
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

    it('hangs the banner beside the Guild Roll, says the Guild in words, and opens the Roll', async () => {
        const h = setup();
        await h.sync(view([]));
        expect(h.images).toHaveLength(1);
        expect(h.rows.get(GUILD_BANNER_POI)!.def).toMatchObject({
            ...GUILD_CORNER_BANNER.foot,
            label: { key: 'story.guild_roll.guild-label', params: { name: 'Lamp Bearers', tag: 'LAMP' } },
            response: { kind: 'service', station: 'guildRoll' },
        });
        expect(GUILD_CORNER_BANNER.at.x).toBeGreaterThan(GUILD_HALL_STATIONS.find(row => row.key === 'guildRoll')!.x);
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
        const asked = none.partCanvas.mock.calls.length;
        await none.sync(view([]));
        expect(none.partCanvas.mock.calls.length).toBe(asked);
        expect(none.images).toHaveLength(0);
    });

    it('clears the whole corner when the Guild is left, and changes the banner with the Guild', async () => {
        const h = setup();
        await h.sync(view([player(2)]));
        await h.sync(view([player(2)], { emblem: { ...EMBLEM, primary: 'crimson' } }));
        expect(h.images.map(image => image.destroyed)).toEqual([true, false]);
        await h.sync(null);
        expect(h.rows.size).toBe(0);
        expect(standing(h.bodies)).toEqual([]);
        expect(h.images.every(image => image.destroyed)).toBe(true);
    });
});
