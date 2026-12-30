import type Phaser from 'phaser';

import { BALANCE } from '../../../../shared/config/balance.config';
import { EXIT_MARKER_ART, EXIT_MARKER_TEXTURES } from '../../config/exit-marker-art.config';
import { PMD_GOLD } from '../../../../shared/config/ui-colours.config';
import { SceneLoadVisit } from '../../../../core/scenes/base/scene-load-visit';
import type { LightingRegistration } from '../../../../shared/lib/lighting/lighting.types';
import type { MapRect } from '../../../../core/scenes/district-kit/district-map';
import { registerDistrictArt } from '../../../../core/scenes/district-kit/district-lighting';
import type { ExitDirection, ExitSign } from '../../../../core/scenes/district-kit/district-exit-signs';
import { exitChevronLanes, exitChevronRows } from '../../../../core/scenes/district-kit/district-exit-signs';
import { DISTRICT_DEPTHS } from '../../../../core/scenes/district-kit/district-plumbing';

/** `PMD_GOLD` as a number, for Graphics. */
const GOLD = Number.parseInt(PMD_GOLD.slice(1), 16);
/** The chevrons' halo: dark, so the gold reads on pale sand and on dark trees alike. */
const OUTLINE = 0x1a1208;

/** Where the shipped arrow art points, and how far each way out turns it. */
const ARROW_ANGLE: Readonly<Record<ExitDirection, number>> = { right: 0, down: 90, left: 180, up: -90 };

/** The unit step the way out, which a row of chevrons nudges along as it lights. */
const NUDGE: Readonly<Record<ExitDirection, { x: number; y: number }>> = {
    right: { x: 1, y: 0 },
    left: { x: -1, y: 0 },
    down: { x: 0, y: 1 },
    up: { x: 0, y: -1 },
};

export interface DistrictExitMarkerOptions {
    readonly reducedMotion: boolean;
    /** CDN-relative → URL, for the art rows that have shipped. */
    readonly assetUrl: (relative: string) => string;
    /** Still this visit; a load that lands after the scene moved on draws nothing. */
    readonly alive: () => boolean;
}

/**
 * The ways out of one map, drawn (owner playtest 2026-11-13), one marker per
 * `ExitSign`, as the shared piece every `DistrictScene` mounts — a new map
 * gets it by having exits.
 *
 * Until the generated art ships (`EXIT_MARKER_ART`), each marker is the
 * UI's own wayfinding: a gold wash, strongest at the way out and gone where
 * the road patch begins (`exitWash`), and rows of gold chevrons down it
 * pointing the way out, in as many columns as the road is wide
 * (`exitChevronRows`). No box and no outline (owner 2026-12-30: a mix of
 * "softer" and "no box"): a hard edge across a plain road read as a stain. It has to read over a tree band
 * (the Guild Grounds' shipped painting, `north-v3.png`, paints trees right
 * over its road south) and over a pale sand road, so every chevron
 * carries a dark halo (Discord report 2026-12-05: "the exit arrow is
 * hard to see"). The rows light up in turn toward the trigger and step that
 * way as they do, so the marker points by moving (`BALANCE.exitMarker`'s
 * chase); under reduced motion every row holds still at full strength.
 * With the art shipped, the road patch is the path tile and the trigger
 * carries the arrow, lit with the map like the painting under them.
 *
 * Depth `DISTRICT_DEPTHS.exitMarker`: on the ground, over the painting and
 * its ground light, under everything that stands.
 */
export class DistrictExitMarkers {
    private readonly guides: Phaser.GameObjects.Graphics[] = [];
    private readonly art: Phaser.GameObjects.GameObject[] = [];
    private readonly lights: LightingRegistration[] = [];
    private readonly tweens: Phaser.Tweens.Tween[] = [];
    private dead = false;

    constructor(
        private readonly scene: Phaser.Scene,
        readonly signs: readonly ExitSign[],
        private readonly options: DistrictExitMarkerOptions,
    ) {
        for (const sign of signs) this.guides.push(...this.drawGuide(sign));
        if (signs.length && (EXIT_MARKER_ART.path.shipped || EXIT_MARKER_ART.arrow.shipped)) {
            void this.drawArt().catch(() => undefined);
        }
    }

    /**
     * One sign's guide: a ground layer (the wash, which holds still) and one
     * layer per row of chevrons, so the rows can light up in turn toward the
     * way out.
     */
    private drawGuide(sign: ExitSign): Phaser.GameObjects.Graphics[] {
        const tuning = BALANCE.exitMarker;
        const ground = this.scene.add.graphics().setDepth(DISTRICT_DEPTHS.exitMarker);
        ground.setName(`exit-marker:${sign.name}`);
        const { path } = sign;
        for (const { rect, alpha } of exitWash(sign, tuning.washAlpha)) {
            ground.fillStyle(GOLD, alpha).fillRect(rect.x, rect.y, rect.w, rect.h);
        }

        const horizontal = sign.dir === 'left' || sign.dir === 'right';
        const lanes = exitChevronLanes(sign);
        const laneWidth = (horizontal ? path.h : path.w) / lanes.length;
        const half = Math.min(tuning.chevronHalfWidthPx, laneWidth / 2);
        const depth = tuning.chevronDepthPx;
        const rows = exitChevronRows(sign);
        const nudge = NUDGE[sign.dir];
        const layers = rows.map((tips, index) => {
            const g = this.scene.add.graphics().setDepth(DISTRICT_DEPTHS.exitMarker);
            g.setName(`exit-marker:${sign.name}:${index}`);
            for (const tip of tips) {
                const [a, b, c] = chevron(tip.x, tip.y, sign.dir, half, depth);
                // The halo first, the gold over it: what shows of the halo is a dark rim outside the gold.
                g.lineStyle(tuning.haloWidthPx, OUTLINE, tuning.haloAlpha).strokeTriangle(a.x, a.y, b.x, b.y, c.x, c.y);
                g.fillStyle(GOLD, 1).fillTriangle(a.x, a.y, b.x, b.y, c.x, c.y);
            }
            if (this.options.reducedMotion) {
                g.setAlpha(tuning.restAlpha);
            } else {
                g.setAlpha(tuning.chaseMinAlpha);
                this.tweens.push(this.scene.tweens.add({
                    targets: g,
                    alpha: 1,
                    x: nudge.x * tuning.chaseNudgePx,
                    y: nudge.y * tuning.chaseNudgePx,
                    ...chaseTiming(index, rows.length, tuning.chaseMs),
                    ease: 'Sine.easeInOut',
                    yoyo: true,
                    repeat: -1,
                }));
            }
            return g;
        });
        return [ground, ...layers];
    }

    /** The shipped road tile and arrow, loaded once for the game, drawn under the guides. */
    private async drawArt(): Promise<void> {
        const rows = (['path', 'arrow'] as const).filter(row => EXIT_MARKER_ART[row].shipped);
        const missing = rows.filter(row => !this.scene.textures.exists(EXIT_MARKER_TEXTURES[row]));
        if (missing.length) {
            const visit = new SceneLoadVisit(this.scene);
            try {
                visit.check();
                for (const row of missing) this.scene.load.image(EXIT_MARKER_TEXTURES[row], this.options.assetUrl(EXIT_MARKER_ART[row].file));
                await visit.start();
                visit.check();
            } finally {
                visit.close();
            }
        }
        if (this.dead || !this.options.alive()) return;
        const depth = DISTRICT_DEPTHS.exitMarker - 0.5;
        for (const sign of this.signs) {
            if (rows.includes('path') && this.scene.textures.exists(EXIT_MARKER_TEXTURES.path)) {
                // The patch in whole tiles, the last row and column cropped:
                // images rather than one tile sprite, so each joins the map's
                // lighting as the painting under it does.
                for (const cell of pathTiles(sign.path, EXIT_MARKER_ART.path.size)) {
                    const tile = this.scene.add.image(cell.x, cell.y, EXIT_MARKER_TEXTURES.path)
                        .setOrigin(0, 0).setCrop(0, 0, cell.w, cell.h).setDepth(depth);
                    this.adopt(tile);
                }
            }
            if (rows.includes('arrow') && this.scene.textures.exists(EXIT_MARKER_TEXTURES.arrow)) {
                const { trigger } = sign;
                const arrow = this.scene.add.image(trigger.x + trigger.w / 2, trigger.y + trigger.h / 2, EXIT_MARKER_TEXTURES.arrow)
                    .setAngle(ARROW_ANGLE[sign.dir]).setDepth(depth);
                this.adopt(arrow);
            }
        }
    }

    private adopt(sprite: Phaser.GameObjects.Image): void {
        this.art.push(sprite);
        const lit = registerDistrictArt(this.scene, { sprite, kind: 'surface' });
        if (lit) this.lights.push(lit);
    }

    destroy(): void {
        if (this.dead) return;
        this.dead = true;
        for (const tween of this.tweens) tween.remove();
        for (const light of this.lights) light.destroy();
        for (const object of [...this.guides, ...this.art]) object.destroy();
        this.tweens.length = 0;
        this.lights.length = 0;
        this.guides.length = 0;
        this.art.length = 0;
    }
}

/** The path tile's cells over a patch: each one's top-left, and how much of the tile it shows. */
export function pathTiles(
    patch: { x: number; y: number; w: number; h: number },
    tile: { w: number; h: number },
): { x: number; y: number; w: number; h: number }[] {
    const cells: { x: number; y: number; w: number; h: number }[] = [];
    for (let dy = 0; dy < patch.h; dy += tile.h) {
        for (let dx = 0; dx < patch.w; dx += tile.w) {
            cells.push({ x: patch.x + dx, y: patch.y + dy, w: Math.min(tile.w, patch.w - dx), h: Math.min(tile.h, patch.h - dy) });
        }
    }
    return cells;
}

/**
 * The wash of one sign, a 1 px strip at a time from the way out inward: the
 * trigger, then the road patch, each as wide as it is, `alpha` at the map's
 * edge and falling evenly to nothing at the patch's far end.
 */
export function exitWash(
    { dir, trigger, path }: Pick<ExitSign, 'dir' | 'trigger' | 'path'>,
    alpha: number,
): { rect: MapRect; alpha: number }[] {
    const horizontal = dir === 'left' || dir === 'right';
    const lengths = [trigger, path].map(rect => horizontal ? rect.w : rect.h);
    const total = lengths[0] + lengths[1];
    const strips: { rect: MapRect; alpha: number }[] = [];
    [trigger, path].forEach((rect, part) => {
        for (let at = 0; at < lengths[part]; at++) {
            const size = Math.min(1, lengths[part] - at);
            const near = dir === 'left' || dir === 'up' ? at : lengths[part] - at - size;
            const strip = horizontal
                ? { x: rect.x + near, y: rect.y, w: size, h: rect.h }
                : { x: rect.x, y: rect.y + near, w: rect.w, h: size };
            strips.push({ rect: strip, alpha: alpha * (1 - (at + (part ? lengths[0] : 0)) / total) });
        }
    });
    return strips;
}

/** An arrowhead with its tip at (x, y), pointing `dir`: `half` across the road, `depth` along it. */
export function chevron(
    x: number,
    y: number,
    dir: ExitDirection,
    half: number,
    depth: number,
): [{ x: number; y: number }, { x: number; y: number }, { x: number; y: number }] {
    switch (dir) {
        case 'right':
            return [{ x, y }, { x: x - depth, y: y - half }, { x: x - depth, y: y + half }];
        case 'left':
            return [{ x, y }, { x: x + depth, y: y - half }, { x: x + depth, y: y + half }];
        case 'down':
            return [{ x, y }, { x: x - half, y: y - depth }, { x: x + half, y: y - depth }];
        case 'up':
            return [{ x, y }, { x: x - half, y: y + depth }, { x: x + half, y: y + depth }];
    }
}

/**
 * When row `index` of `rows` lights in a chase of `chaseMs`: each row rises
 * and falls over half the chase, the first at the start and the last
 * finishing as the chase ends, then waits out the rest before it goes
 * again, so every row repeats once per chase and the light runs one way.
 */
export function chaseTiming(index: number, rows: number, chaseMs: number): { duration: number; delay: number; repeatDelay: number } {
    const duration = chaseMs / 4;
    const delay = rows > 1 ? (index * (chaseMs / 2)) / (rows - 1) : 0;
    return { duration, delay, repeatDelay: chaseMs - 2 * duration };
}
