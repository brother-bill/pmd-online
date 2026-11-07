import type Phaser from 'phaser';

/**
 * Per-frame object pools for the stations layer.
 *
 * The layer redraws what every station holds once a frame from state; making
 * and destroying an `Image` per token per frame would churn the display list
 * (every add queues a scene-wide sort), so each frame `begin()`s, `take()`s
 * what it draws, and `end()` hides whatever it did not use this time.
 */
export class ImagePool {
    private readonly all: Phaser.GameObjects.Image[] = [];
    private used = 0;

    constructor(private readonly scene: Phaser.Scene) {}

    begin(): void {
        this.used = 0;
    }

    take(texture: string, x: number, y: number, size: number, depth: number): Phaser.GameObjects.Image {
        return this.takeSized(texture, x, y, size, size, depth);
    }

    /** Draw a pooled image at its authored aspect ratio and chosen anchor. */
    takeSized(
        texture: string,
        x: number,
        y: number,
        width: number,
        height: number,
        depth: number,
        originX = 0.5,
        originY = 0.5,
        /** A frame of `texture` (an atlas, the café's); its whole image when absent. */
        frame?: string,
    ): Phaser.GameObjects.Image {
        let image = this.all[this.used];
        if (!image) {
            image = this.scene.add.image(x, y, texture, frame);
            this.all.push(image);
        } else if (image.texture.key !== texture || (frame !== undefined && image.frame.name !== frame)) {
            image.setTexture(texture, frame);
        }
        this.used += 1;
        image
            .setPosition(x, y)
            .setOrigin(originX, originY)
            .setDisplaySize(width, height)
            .setVisible(true)
            .setAlpha(1);
        if (image.depth !== depth) image.setDepth(depth);
        return image;
    }

    end(): void {
        for (let i = this.used; i < this.all.length; i++) {
            if (this.all[i].visible) this.all[i].setVisible(false);
        }
    }

    destroy(): void {
        for (const image of this.all) image.destroy();
        this.all.length = 0;
    }
}

export class TextPool {
    private readonly all: Phaser.GameObjects.Text[] = [];
    private used = 0;

    constructor(private readonly make: () => Phaser.GameObjects.Text) {}

    begin(): void {
        this.used = 0;
    }

    take(text: string, x: number, y: number, depth: number, colour = '#ffffff'): Phaser.GameObjects.Text {
        let label = this.all[this.used];
        if (!label) {
            label = this.make().setOrigin(0.5, 1);
            this.all.push(label);
        }
        this.used += 1;
        if (label.text !== text) label.setText(text);
        label.setPosition(x, y).setVisible(true).setColor(colour);
        if (label.depth !== depth) label.setDepth(depth);
        return label;
    }

    end(): void {
        for (let i = this.used; i < this.all.length; i++) {
            if (this.all[i].visible) this.all[i].setVisible(false);
        }
    }

    destroy(): void {
        for (const label of this.all) label.destroy();
        this.all.length = 0;
    }
}
