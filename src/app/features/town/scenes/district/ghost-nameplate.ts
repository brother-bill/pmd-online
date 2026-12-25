import type Phaser from 'phaser';
import type { GuildEmblem } from '@singularity/pmd-contracts';
import { RASTER_GRID_PX, worldTextRasterOf } from '../../../../shared/lib/canvas-text/canvas-text';
import { GUILD_EMBLEM_LABEL_PX, guildEmblemCanvas, guildEmblemKey } from '../../ui/guild-emblem/guild-emblem-canvas';
import type { GuildEmblemSheetService } from '../../ui/guild-emblem/guild-emblem-sheet.service';
import type { GhostLabel } from './peer-ghosts';

/** The emblem's height beside the words, before it is held to whole pixels. */
const EMBLEM_TO_TEXT = 1.1;
/** The gap between the emblem and the words, as a share of the emblem. */
const EMBLEM_GAP = 0.15;

/**
 * A ghost's name with its Guild's emblem before it (doc 102 §4 idea 5): the
 * readable world text a room made, and the emblem's small pixel art, centered
 * together over the head. With no emblem it is the text alone, where the
 * room put it. The tag is in the words, so the picture never says anything
 * they do not.
 *
 * The emblem's pixels are whole device pixels, read off the raster the text
 * is drawn at now, so it follows every zoom and text size with it. The art
 * loads after the first ghosts stand: until it is in, the words stand alone.
 */
export class GhostNameplate implements GhostLabel {
    private emblem: GuildEmblem | null = null;
    private picture: Phaser.GameObjects.Image | null = null;
    private visible = true;
    private x: number;

    constructor(
        private readonly scene: Phaser.Scene,
        private readonly words: Phaser.GameObjects.Text,
        private readonly sheet: Pick<GuildEmblemSheetService, 'cell'> & { ready(): boolean },
        emblem?: GuildEmblem | null,
        /** What draws the emblem's pixels: a spec has no art to read. */
        private readonly drawEmblem: typeof guildEmblemCanvas = guildEmblemCanvas,
    ) {
        this.x = words.x;
        this.setEmblem(emblem ?? null);
    }

    get text(): string {
        return this.words.text;
    }

    get y(): number {
        return this.words.y;
    }

    get displayHeight(): number {
        return Math.max(this.words.displayHeight, this.picture?.displayHeight ?? 0);
    }

    setText(text: string): void {
        this.words.setText(text);
        this.place();
    }

    setColor(colour: string): void {
        this.words.setColor(colour);
    }

    setEmblem(emblem: GuildEmblem | null): void {
        this.picture?.destroy();
        this.picture = null;
        this.emblem = emblem;
        this.place();
    }

    /** Every frame, on the ghost's place: the text may have been redrawn at another size since. */
    setPosition(x: number, y: number): void {
        this.x = x;
        this.words.setPosition(x, y);
        this.place();
    }

    setVisible(visible: boolean): void {
        this.visible = visible;
        this.words.setVisible(visible);
        this.picture?.setVisible(visible);
    }

    destroy(): void {
        this.picture?.destroy();
        this.words.destroy();
    }

    private place(): void {
        if (!this.emblem) {
            if (this.words.x !== this.x) this.words.setX(this.x);
            return;
        }
        this.picture ??= this.draw(this.emblem);
        if (!this.picture) return;
        const raster = worldTextRasterOf(this.words);
        const devicePx = raster ? RASTER_GRID_PX * raster.resolution : GUILD_EMBLEM_LABEL_PX;
        const whole = Math.max(1, Math.round((devicePx * EMBLEM_TO_TEXT) / GUILD_EMBLEM_LABEL_PX));
        const scaleX = raster ? (whole * raster.scale) / raster.resolution : whole;
        const scaleY = raster ? (whole * raster.scaleY) / raster.resolution : whole;
        const width = GUILD_EMBLEM_LABEL_PX * scaleX;
        const lead = width * (1 + EMBLEM_GAP);
        this.words.setX(this.x + lead / 2);
        this.picture
            .setScale(scaleX, scaleY)
            .setPosition(this.words.x - this.words.displayWidth / 2 - lead + width / 2, this.words.y - this.words.displayHeight / 2);
    }

    private draw(emblem: GuildEmblem): Phaser.GameObjects.Image | null {
        if (!this.sheet.ready()) return null;
        const key = guildEmblemKey(emblem);
        if (!this.scene.textures.exists(key)) {
            const canvas = this.drawEmblem(this.sheet, emblem);
            if (!canvas) {
                // It will not come: the words say the tag without it.
                this.emblem = null;
                return null;
            }
            this.scene.textures.addCanvas(key, canvas);
        }
        return this.scene.add.image(this.words.x, this.words.y, key).setDepth(this.words.depth).setVisible(this.visible);
    }
}
