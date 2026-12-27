import type Phaser from 'phaser';
import { interactableKey } from '../../../../core/scenes/district-kit/district-interactables';
import type { DistrictInteractable } from '../../../../core/scenes/district-kit/district-interactables';
import type { MapPoint } from '../../../../core/scenes/district-kit/district-map';
import { DISTRICT_DEPTHS } from '../../../../core/scenes/district-kit/district-plumbing';
import { claimHudClearance } from '../../../../shared/lib/canvas-text/hud-clearance';
import type { Direction8 } from '../../../../shared/types/grid';
import type { CornerGuildmate } from '../../lib/guild-corner/guild-corner';
import type { GuildCornerView } from '../../services/guild-roll/guild-corner.service';
import { GUILD_BANNER_SIZE, guildBannerCanvas, guildBannerKey, pixelArtCanvas, type PixelArt } from '../../ui/guild-emblem/guild-banner';
import { guildBookKey, paintGuildBook } from '../../ui/guild-emblem/guild-book-art';
import type { GuildEmblemSheetService } from '../../ui/guild-emblem/guild-emblem-sheet.service';
import { hungPennants, paintLampRow, paintPennants } from '../../ui/guild-emblem/guild-lamp-art';
import { GUILD_CORNER_BANNER, GUILD_CORNER_BOOK, GUILD_CORNER_LAMPS, GUILD_CORNER_PENNANTS, GUILD_CORNER_SPOTS, GUILD_HALL_DESCRIPTOR } from './guild-hall-stations';

/** What the corner asks of the hall it stands in. `Body` is whatever the hall draws a Pokémon as. */
export interface GuildCornerHost<Body> {
    /** Stand `species` on a spot; null when it could not be drawn or the visit ended. */
    stand(at: MapPoint, species: string, facing: Direction8): Promise<Body | null>;
    remove(body: Body): void;
    addInteractable(def: DistrictInteractable, body?: Body): void;
    removeInteractable(key: string): void;
}

/** A guildmate's walk-up key, one an account. */
export function cornerGuildmateKey(userId: number): string {
    return interactableKey('npc', GUILD_HALL_DESCRIPTOR.key, `guildmate-${userId}`);
}

export const GUILD_BANNER_POI = interactableKey('poi', GUILD_HALL_DESCRIPTOR.key, 'guild-banner');
export const GUILD_BOOK_POI = interactableKey('poi', GUILD_HALL_DESCRIPTOR.key, 'guild-book');

type PictureKind = 'lamps' | 'pennants' | 'book';

interface Stand<Body> {
    readonly mate: CornerGuildmate;
    /** Null while its sheet loads, and for good when it did not come. */
    body: Body | null;
}

/**
 * The player's Guild's corner, drawn (doc 102 §4 idea 1): the banner beside
 * the Guild Roll and today's guildmates under it, for one visit. `sync` is
 * called every frame with what should stand there and changes only what
 * differs, so a Guild left, a member muted or one who walks in shows at once.
 *
 * The banner walks up to the Guild's own card under when the next guild night
 * is (idea 7), else under whose home is the home of the week (idea 6), else
 * under the Guild's name and tag.
 * This week's lamps hang from the beam beside it and the Guild's pennants on
 * cords under it (idea 2). They are scenery: the card the banner opens says
 * both in words. The Guild's book lies open on the rug while it can be read
 * (idea 8), a walk-up of its own.
 *
 * A guildmate walks up to their player card. All three are `card` responses, and
 * the hall says whose. No sprite, no banner art: that part is simply not there.
 */
export class GuildCornerLayer<Body> {
    private readonly stands = new Map<string, Stand<Body>>();
    /** `drawn`: its picture was asked for, whether or not it could be made. */
    private banner: { key: string; drawn: boolean; image: Phaser.GameObjects.Image | null } | null = null;
    /** The lamps, the pennants and the book: what each shows now, and its picture. */
    private readonly pictures = new Map<PictureKind, { key: string; image: Phaser.GameObjects.Image | null }>();
    /** The view `pictures` was hung from. */
    private pictured: GuildCornerView | null = null;
    /** What the banner's walk-up says now, as one string; null while it has none. */
    private bannerWords: string | null = null;
    /** The book's walk-up is there. */
    private bookUp = false;

    constructor(
        private readonly scene: Phaser.Scene,
        private readonly sheet: Pick<GuildEmblemSheetService, 'cell' | 'ready'>,
        private readonly host: GuildCornerHost<Body>,
    ) {}

    /** Whoever `key` stands in for, while their body is up. */
    guildmateAt(key: string): CornerGuildmate['player'] | null {
        const stand = this.stands.get(key);
        return stand?.body ? stand.mate.player : null;
    }

    /** `here`: this guildmate is really in the room, so their stand-in steps out. */
    sync(view: GuildCornerView | null, here: (player: CornerGuildmate['player']) => boolean): void {
        this.syncBanner(view);
        this.syncPictures(view);
        this.syncBookWalkUp(view?.book ?? false);
        const wanted = new Map((view?.guildmates ?? []).filter(mate => !here(mate.player)).map(mate => [cornerGuildmateKey(mate.player.userId), mate]));
        for (const [key, stand] of this.stands) {
            const mate = wanted.get(key);
            if (mate && mate.spot === stand.mate.spot && mate.player.leaderSpecies === stand.mate.player.leaderSpecies) continue;
            this.stands.delete(key);
            this.host.removeInteractable(key);
            if (stand.body) this.host.remove(stand.body);
        }
        for (const [key, mate] of wanted) if (!this.stands.has(key)) void this.stand(key, mate);
    }

    private async stand(key: string, mate: CornerGuildmate): Promise<void> {
        const stand: Stand<Body> = { mate, body: null };
        this.stands.set(key, stand);
        const { facing, ...at } = GUILD_CORNER_SPOTS[mate.spot];
        const body = await this.host.stand(at, mate.player.leaderSpecies, facing);
        if (!body) return;
        // Taken off again while the sheet loaded.
        if (this.stands.get(key) !== stand) {
            this.host.remove(body);
            return;
        }
        stand.body = body;
        this.host.addInteractable({
            key,
            ...at,
            label: {
                key: 'story.guild-corner.stand-in',
                params: { player: mate.player.alias },
                speciesParams: { species: mate.player.leaderSpecies },
            },
            response: { kind: 'card' },
        }, body);
    }

    private syncBanner(view: GuildCornerView | null): void {
        const guild = view?.guild;
        const key = guild ? guildBannerKey(guild.emblem) : null;
        if (this.banner && this.banner.key !== key) {
            this.banner.image?.destroy();
            this.banner = null;
        }
        this.syncBannerWalkUp(view);
        if (!guild || !key) return;
        this.banner ??= { key, drawn: false, image: null };
        // The emblem's strips land once an app, some frames after they were asked for.
        if (this.banner.drawn || !this.sheet.ready()) return;
        this.banner.drawn = true;
        if (!this.scene.textures.exists(key)) {
            const canvas = guildBannerCanvas(this.sheet, guild.emblem);
            if (!canvas) return;
            this.scene.textures.addCanvas(key, canvas);
        }
        this.banner.image = this.hang(key, GUILD_CORNER_BANNER.corner, GUILD_BANNER_SIZE);
    }

    private syncPictures(view: GuildCornerView | null): void {
        if (view === this.pictured) return;
        this.pictured = view;
        const row = view?.lamps;
        this.syncPicture('lamps', row ? `guild-lamps:${row.size}:${row.lit.length}` : null, GUILD_CORNER_LAMPS, () => paintLampRow(row!.size, row!.lit.length));
        const dexNos = hungPennants(view?.guild.pennants ?? []).map(pennant => pennant.dexNo);
        this.syncPicture('pennants', dexNos.length > 0 ? `guild-pennants:${dexNos.join(',')}` : null, GUILD_CORNER_PENNANTS, () => paintPennants(dexNos));
        const emblem = view?.book ? view.guild.emblem : null;
        this.syncPicture('book', emblem && guildBookKey(emblem), GUILD_CORNER_BOOK, () => paintGuildBook(emblem!));
    }

    /** Hang what `key` names by its top middle at `at`, in place of what `kind` showed; null takes it down. */
    private syncPicture(kind: PictureKind, key: string | null, at: MapPoint, paint: () => PixelArt): void {
        const shown = this.pictures.get(kind);
        if ((shown?.key ?? null) === key) return;
        shown?.image?.destroy();
        this.pictures.delete(kind);
        if (key === null) return;
        const art = paint();
        const canvas = this.scene.textures.exists(key) ? null : pixelArtCanvas(art);
        if (canvas) this.scene.textures.addCanvas(key, canvas);
        const drawn = this.scene.textures.exists(key);
        this.pictures.set(kind, { key, image: drawn ? this.hang(key, { x: at.x - Math.floor(art.width / 2), y: at.y }, art) : null });
    }

    /** A picture on the wall or flat on the floor, its top left at `corner`. */
    private hang(key: string, { x: left, y: top }: MapPoint, { width, height }: { readonly width: number; readonly height: number }): Phaser.GameObjects.Image {
        const image = this.scene.add
            .image(left, top, key)
            .setOrigin(0)
            .setDepth(DISTRICT_DEPTHS.prop);
        // The town clock keeps off it (`HubClockComponent`), until it comes down or the visit ends.
        image.once('destroy', claimHudClearance(this.scene, () => ({ left, top, width, height }), 'sight'));
        return image;
    }

    private syncBookWalkUp(readable: boolean): void {
        if (readable === this.bookUp) return;
        this.bookUp = readable;
        if (!readable) return this.host.removeInteractable(GUILD_BOOK_POI);
        this.host.addInteractable({
            key: GUILD_BOOK_POI,
            ...GUILD_CORNER_BOOK.foot,
            labelLiftPx: GUILD_CORNER_BOOK.labelLiftPx,
            label: { key: 'story.guild_book.title' },
            response: { kind: 'card' },
        });
    }

    private syncBannerWalkUp(view: GuildCornerView | null): void {
        const label = view && bannerLabel(view);
        const words = label && JSON.stringify(label);
        if (words === this.bannerWords) return;
        if (this.bannerWords !== null) this.host.removeInteractable(GUILD_BANNER_POI);
        this.bannerWords = words;
        if (!label) return;
        this.host.addInteractable({
            key: GUILD_BANNER_POI,
            ...GUILD_CORNER_BANNER.foot,
            labelLiftPx: GUILD_CORNER_BANNER.labelLiftPx,
            label,
            response: { kind: 'card' },
        });
    }
}

function bannerLabel({ guild, night, weekHome }: GuildCornerView): DistrictInteractable['label'] {
    if (night) return { key: 'story.guild_roll.night.line', params: night };
    if (weekHome?.own) return { key: 'story.guild-corner.week-home-own' };
    if (weekHome) return { key: 'story.guild-corner.week-home', params: { player: weekHome.player.alias } };
    return { key: 'story.guild_roll.guild-label', params: { name: guild.name, tag: guild.tag } };
}
