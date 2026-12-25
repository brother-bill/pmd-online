import type * as THREE from 'three';

import type { CampSeason } from '../../../../shared/config/pack-seasons.config';
import type { ModelId, SceneryKind } from '../../../../shared/config/model-registry';
import { CAMP_3D } from '../../config/camp-3d.config';
import { campDecor, DECOR_SIZE } from '../../config/camp-season-decor.config';
import { decorModelId } from '../../config/season-models.config';
import type { CampFoliage } from './camp-3d-foliage';
import { CampScenery, footprintPoints, type SceneryPlacement } from './camp-3d-scenery';
import type { CampWorld } from './camp-world';

/** What a season asks of the model library. */
export interface SeasonModels {
    load(id: string, placeholder: THREE.Object3D): Promise<THREE.Object3D>;
}

type KeepOut = Parameters<CampFoliage['setKeepOut']>[0];

/** Under this height, world units, a decoration is flat (a patch of flowers, fallen leaves): it lies on the middle of a slope, not under its lowest point. */
const FLAT = 0.3;

/** A camp's seasonal decorations on its ground (`camp-season-decor.config.ts`). */
export function decorPlacements(terrain: string, season: CampSeason | null, world: CampWorld): SceneryPlacement[] {
    const { worldPerPx } = world.field;
    return campDecor(terrain, season, worldPerPx, world.centre.x / worldPerPx).map(({ id, kind, x, y, yaw, rank }) => {
        const [hx, hz, height] = DECOR_SIZE[kind];
        const foot = { x: x * worldPerPx, z: y * worldPerPx, yaw: (yaw * Math.PI) / 180, hx, hz };
        const under = footprintPoints(foot, 0.8).map(at => world.heightAt(at.x, at.z));
        const { sink } = CAMP_3D.scenery;
        const ground = height < FLAT
            ? under.reduce((sum, h) => sum + h, 0) / under.length
            : Math.min(...under) - Math.min(sink.max, height * sink.share);
        // The scenery's own draw, for kinds only a season has.
        return { ...foot, id, kind: kind as string as SceneryKind, slot: decorModelId(kind) as ModelId, rank, y: ground, scale: 1, height };
    });
}

/**
 * Stand the season's decorations beside `foliage`, in the scenery's own
 * instanced draws: one a kind, the details from Medium up, none on the
 * software row, each kind's file asked for after the one before it so none
 * of them holds up a frame. They follow the forest's own settings and give
 * their ground to it, so the camp's scene, whose chunk has no room, knows
 * nothing of them. `stood` once every one is in.
 */
export function standDecor(foliage: CampFoliage, models: SeasonModels, terrain: string, season: CampSeason | null, stood?: () => void): { dispose(): void } {
    let next: Promise<unknown> = Promise.resolve();
    let waiting = 0;
    let disposed = false;
    let theirs: KeepOut = foliage['keepOut'];
    const inTurn = (id: string, placeholder: THREE.Object3D): Promise<THREE.Object3D> => {
        waiting++;
        const mine = next.then(() => (disposed ? placeholder : models.load(id, placeholder)));
        next = mine.catch(() => undefined).then(() => {
            if (--waiting === 0 && !disposed) stood?.();
        });
        return mine;
    };
    const scenery = new CampScenery(decorPlacements(terrain, season, foliage['world']), { load: inTurn }, () => foliage.setKeepOut(theirs));
    foliage.group.parent?.add(scenery.group);

    const keepOut = foliage.setKeepOut.bind(foliage);
    const applyGraphics = foliage.applyGraphics.bind(foliage);
    let tier: string | undefined;
    foliage.setKeepOut = circles => {
        theirs = circles;
        keepOut([...circles, ...scenery.keepOut()]);
    };
    foliage.applyGraphics = settings => {
        applyGraphics(settings);
        if (disposed) return;
        scenery.applyGraphics(settings);
        // The library turns to the new tier after the settings are in.
        const { modelTier } = settings as { modelTier?: string };
        if (tier !== undefined && tier !== modelTier) void Promise.resolve().then(() => scenery.reloadModels());
        tier = modelTier;
    };
    return {
        dispose: () => {
            disposed = true;
            scenery.dispose();
        },
    };
}
