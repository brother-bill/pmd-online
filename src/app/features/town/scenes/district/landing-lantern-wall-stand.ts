import type Phaser from 'phaser';
import type { CrashReportService } from '../../../../core/services/crash-report/crash-report.service';
import type { DistrictInteractable } from '../../../../core/scenes/district-kit/district-interactables';
import type { MapRect } from '../../../../core/scenes/district-kit/district-map';
import { BALANCE } from '../../../../shared/config/balance.config';
import type { LightingFrame } from '../../../../shared/lib/lighting/lighting.types';
import { lanternWallRows } from '../../../story/lib/lantern-wall';
import { loadStoryImage } from '../../../story/scenes/story-backdrops';
import type { LanternWallService } from '../../../story/services/lantern-wall.service';
import { LANTERN_WALL_KEY, lanternWallFootprint, lanternWallInteractable } from './landing-lantern-wall';
import { LanternWallScenery } from './landing-lantern-wall-art';
import {
    CRESCENT_LOOK,
    CRESCENT_PATH,
    DRAWN_SHEET,
    DRAWN_WALL_SLOTS,
    drawnWallLook,
    hungLanterns,
    paintDrawnWall,
} from './landing-lantern-wall-looks';
import type { LandingLightFeed } from './landing-night';

/** What the wall needs of the Landing. */
export interface LanternWallHost {
    readonly scene: Phaser.Scene;
    readonly wall: Pick<LanternWallService, 'wallStands' | 'own' | 'townsfolk' | 'cachedWall'>;
    readonly crashReports: Pick<CrashReportService, 'reportRejection'>;
    /** Capture this visit; the answer turns false once the player has left. */
    visit(): () => boolean;
    /** The town's light now. */
    frame(): LightingFrame;
    reducedMotion(): boolean;
    /** Lay its lights in the map's night (`LandingNight.feed`); the answer takes them out. */
    light(feed: LandingLightFeed): () => void;
    onUpdate(listener: (time: number) => void): () => void;
    addSolid(rect: MapRect): { destroy(): void } | undefined;
    addInteractable(def: DistrictInteractable): void;
    removeInteractable(key: string): void;
}

/**
 * The lantern wall standing on the Landing (doc 92 §2.1): up from the first
 * festival's beat on, with this save's own lantern first, the town's, and
 * the day's sample of other players' when the panel has read it this game
 * day (the map never reads it on entry: doc 92 §5.4's one read a day is the
 * panel's). Its look is the crescent once its sheet is here, and the wall
 * drawn in code until then; both stand on the same spot, are walked up to
 * the same way and are lit the same way.
 */
export class LandingLanternWall {
    private standing?: { readonly drawn: string; destroy(): void };
    /** Counts every read and every taking down, so a slow read never stands the wall back up after either. */
    private turn = 0;

    constructor(private readonly host: LanternWallHost) {}

    get stands(): boolean {
        return this.standing !== undefined;
    }

    /** Read the save and stand the wall as it is now. Drawn again only when what it shows changed. Never rejects. */
    async refresh(): Promise<void> {
        const { crashReports, scene, visit, wall } = this.host;
        const turn = ++this.turn;
        const here = visit();
        const current = () => here() && turn === this.turn;
        try {
            if (!(await wall.wallStands())) {
                if (current()) this.takeDown();
                return;
            }
            const [own, townsfolk] = await Promise.all([wall.own(), wall.townsfolk()]);
            if (!current()) return;
            const rows = lanternWallRows({ own, townsfolk, server: wall.cachedWall() });
            const crescent = await loadStoryImage(scene, CRESCENT_LOOK.texture, CRESCENT_PATH, BALANCE.lanternWall.readTimeoutMs);
            if (!current()) return;
            const lanterns = hungLanterns(rows, crescent ? CRESCENT_LOOK.hooks.length : DRAWN_WALL_SLOTS);
            const drawn = JSON.stringify([crescent, lanterns]);
            if (this.standing?.drawn === drawn) return;
            this.takeDown();
            if (crescent) this.stand(CRESCENT_LOOK, lanterns, drawn);
            else if (paintedDrawnWall(scene)) this.stand(drawnWallLook(lanterns.length), lanterns, drawn);
        } catch (error) {
            crashReports.reportRejection('landing/lantern-wall')(error);
        }
    }

    private stand(look: typeof CRESCENT_LOOK, lanterns: ReturnType<typeof hungLanterns>, drawn: string): void {
        const { host } = this;
        const scenery = new LanternWallScenery(host.scene, {
            look,
            lanterns,
            duskMix: () => host.frame().duskMix,
            reducedMotion: () => host.reducedMotion(),
        });
        const off = host.onUpdate(time => scenery.update(time));
        const dark = host.light(() => scenery.lights());
        // The foot: the walker bumps into it rather than through it.
        const solid = host.addSolid(lanternWallFootprint());
        host.addInteractable(lanternWallInteractable(look.frame.w, look.frame.h - look.frame.shadow));
        this.standing = {
            drawn,
            destroy: () => {
                off();
                dark();
                scenery.destroy();
                solid?.destroy();
                host.removeInteractable(LANTERN_WALL_KEY);
            },
        };
    }

    /** Take the wall down, with its foot, its light and its prompt; a read under way does not put it back. */
    takeDown(): void {
        this.turn++;
        this.standing?.destroy();
        this.standing = undefined;
    }
}

/** The drawn wall's sheet, painted once a game. False where there is no canvas to paint it on. */
function paintedDrawnWall(scene: Phaser.Scene): boolean {
    const { texture } = drawnWallLook(0);
    if (scene.textures.exists(texture)) return true;
    const canvas = scene.textures.createCanvas(texture, DRAWN_SHEET.w, DRAWN_SHEET.h);
    if (!canvas) return false;
    paintDrawnWall(canvas.getContext());
    canvas.refresh();
    return true;
}
