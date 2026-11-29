import type Phaser from 'phaser';
import { inject } from '@angular/core';
import { DistrictScene } from '../district/district.scene';
import type { DistrictPoi } from '../district/district-poi';
import { DISTRICT_DEPTHS } from '../../../../core/scenes/district-kit/district-plumbing';
import type { PeerPresence } from '../../../multiplayer/services/party-session.service';
import { prefersReducedMotion } from '../../../../shared/lib/motion/reduced-motion';
import { SALTLIGHT_EPILOGUE_BEAT } from '../../../story/lib/campaigns/act2-epilogue.campaign';
import { SALTLIGHT_LAMP } from '../district/act2-landing-cutscenes';
import { ACT4_BEATS } from '../../../story/lib/campaigns/act4.campaign';
import {
    HALFTURN_MAP,
    HARROWFIELD_MAP,
    LASTLIGHT_LAMP_POINT,
    LASTLIGHT_MAP,
    OBSERVATORY_MAP,
    SALTLIGHT_LAMP_POINT,
    SALTLIGHT_MAP,
    SKYREACH_MAP,
    regionZoneId,
    type RegionMapDef,
} from './region-maps';
import { BattleSfxService } from '../../../../core/services/battle-sfx/battle-sfx.service';
import type { StoryScript } from '../../../story/lib/story-script';
import { readLongWalkHandOff, type LongWalkHandOff } from './long-walk-handoff';
import { LONG_WALK_DEX_NOS, playLongWalk, type LongWalkContext } from './skyreach-long-walk-cutscene';

/**
 * A region's own map (doc 68 §5, doc 69 R2): a district scene whose
 * descriptor and points of interest are `region-maps.ts` data. Everything a
 * town map does (walker, prompt, exits, presence, story host) is
 * `DistrictScene`'s; this adds the region presence filter.
 */
export abstract class RegionScene extends DistrictScene {
    protected constructor(protected readonly region: RegionMapDef) {
        super(region.descriptor);
    }

    protected override districtPois(): readonly DistrictPoi[] {
        return this.region.pois;
    }

    /**
     * E / Space / pad X talk to the townsfolk and inspect the props. A map
     * only hears them when it installs them (`installStationInput`), and the
     * region maps shipped without it: the `[E]` prompt showed and every press
     * fell on the floor (owner 2026-11-04). Installed here, before the region's
     * own staging, so no region can override it away.
     */
    protected override async onDistrictCreate(): Promise<void> {
        this.installStationInput();
        await this.onRegionCreate();
    }

    /** This region's own staging (a lamp, a glow); none by default. */
    protected async onRegionCreate(): Promise<void> {}

    protected override presenceExtras(): Record<string, string | number> {
        return { zoneId: regionZoneId(this.region.regionId) };
    }

    protected override peersHere(): PeerPresence[] {
        const zoneId = regionZoneId(this.region.regionId);
        return super.peersHere().filter(peer => peer.zoneId === zoneId);
    }
}

/**
 * Saltlight (doc 68 §2.1): the fishing hamlet under Lanturn's lighthouse.
 * The lamp guttered every night until Ampharos came up the coast road
 * (A2-5e); from then on it burns. Before that it is a weak flicker.
 */
export class SaltlightScene extends RegionScene {
    private lamp?: Phaser.GameObjects.Arc;
    private lampCore?: Phaser.GameObjects.Arc;
    private visit = 0;

    constructor() {
        super(SALTLIGHT_MAP);
    }

    protected override async onRegionCreate(): Promise<void> {
        const visit = ++this.visit;
        const lit = await this.storyState.hasBeat(SALTLIGHT_EPILOGUE_BEAT).catch(() => false);
        if (!this.scene.isActive() || visit !== this.visit) return;
        const { x, y } = SALTLIGHT_LAMP_POINT;
        this.lamp = this.add
            .circle(x, y, 14, SALTLIGHT_LAMP, lit ? 0.35 : 0.22)
            .setBlendMode('ADD')
            .setDepth(DISTRICT_DEPTHS.above + 1);
        this.lampCore = this.add
            .circle(x, y, 3, 0xfff4c8, lit ? 0.95 : 0.6)
            .setBlendMode('ADD')
            .setDepth(DISTRICT_DEPTHS.above + 1);
        if (prefersReducedMotion()) return;
        this.tweens.add({
            targets: this.lamp,
            alpha: lit ? 0.5 : 0.03,
            scale: lit ? 1.25 : 0.8,
            duration: lit ? 1600 : 380,
            yoyo: true,
            repeat: -1,
            ease: 'Sine.easeInOut',
        });
    }

    protected override onShutdown(): void {
        this.visit++;
        for (const part of [this.lamp, this.lampCore]) {
            if (!part) continue;
            this.tweens.killTweensOf(part);
            part.destroy();
        }
        this.lamp = this.lampCore = undefined;
        super.onShutdown();
    }
}

/**
 * Skyreach Steps (doc 68 §2.1): the pilgrims' waystation, halfway up.
 *
 * A3-2b, the Long Walk, is told here (`skyreach-long-walk-cutscene.ts`). The
 * square hands it over with the beat, `night` and `tookEmber` in the
 * transition data (`long-walk-handoff.ts`), and the waystation plays it on
 * that arrival, then records the beat once the scene has ended. A scene
 * that throws, or a visit that ends first, records nothing, so the next
 * square entry hands it off again. Afterwards the player stays here and
 * walks home down the stair.
 */
export class SkyreachStepsScene extends RegionScene {
    private readonly battleSfx = inject(BattleSfxService);
    /** The Long Walk this arrival carries, taken by `onRegionCreate`. */
    private arrivalStory: LongWalkHandOff | null = null;
    /** Bumped at every telling and every shutdown: a telling records only while it is still the current one. */
    private storyVisit = 0;

    constructor() {
        super(SKYREACH_MAP);
    }

    protected override onInit(data?: object): void {
        super.onInit(data);
        this.arrivalStory = readLongWalkHandOff(data);
    }

    protected override async onRegionCreate(): Promise<void> {
        const story = this.arrivalStory;
        this.arrivalStory = null;
        if (story) void this.tellLongWalk(story);
    }

    protected override onShutdown(): void {
        this.storyVisit++;
        super.onShutdown();
    }

    /**
     * Play the Long Walk on this visit and record its beat: true once both
     * are done. False with no cast to tell it with, when the visit ended
     * first, or when it failed (reported).
     */
    protected async tellLongWalk(story: LongWalkHandOff): Promise<boolean> {
        const visit = ++this.storyVisit;
        const alive = () => visit === this.storyVisit && this.scene.isActive();
        try {
            const script = await this.buildStoryScript();
            if (!script || !alive()) return false;
            const told = await this.playingBeat(story.beat, () =>
                this.runStoryScene(
                    script,
                    [...LONG_WALK_DEX_NOS, script.cast.hero.dexNo, script.cast.partner.dexNo],
                    () => playLongWalk(this.longWalkContext(script), story),
                ),
            );
            if (told !== true || !alive()) return false;
            await this.storyDirector.playedBeat(story.beat, alive);
            return alive();
        } catch (error) {
            this.crashReports.reportRejection('skyreach/long-walk')(error);
            return false;
        }
    }

    /** What the Long Walk needs from this map, inside `runStoryScene`. */
    private longWalkContext(script: StoryScript): LongWalkContext {
        return {
            scene: this,
            stage: this.sceneStage!,
            director: this.sceneDirector!,
            script,
            speciesName: species => this.storyState.speciesName(species),
            say: lines => this.sayStory(lines),
            anchor: name => {
                const at = this.map?.anchors.get(name);
                return at ? { x: at.x, y: at.y } : null;
            },
            reducedMotion: () => this.effectiveReducedMotion(),
            playSfx: key => void this.battleSfx.play(key),
            setPlayerVisible: visible => this.setPlayerVisible(visible),
            standPlayer: (at, facing) => {
                const body = this.player?.sprite?.body as Phaser.Physics.Arcade.Body | null | undefined;
                if (!body?.reset || !this.scene.isActive()) return;
                body.reset(at.x, at.y);
                this.player.face(facing);
            },
            restoreCamera: () => this.restoreCameraFollow(),
        };
    }
}

/** Halfturn (doc 70 §2): the ferry village where the hours come loose. */
export class HalfturnScene extends RegionScene {
    constructor() {
        super(HALFTURN_MAP);
    }
}

/** The Observatory (doc 70 §2.1): Team Alakazam's camp in the snow. */
export class ObservatoryScene extends RegionScene {
    constructor() {
        super(OBSERVATORY_MAP);
    }
}

/** Harrowfield (doc 71 §2): the harvest village and its carrot stone. */
export class HarrowfieldScene extends RegionScene {
    constructor() {
        super(HARROWFIELD_MAP);
    }
}

/**
 * Lastlight (doc 71 §2): the lamp at the end of the road. The painting is
 * drawn unlit; from A4-2a, when Lampent lights it, it burns.
 */
export class LastlightScene extends RegionScene {
    private glow?: Phaser.GameObjects.Arc;
    private core?: Phaser.GameObjects.Arc;
    private visit = 0;

    constructor() {
        super(LASTLIGHT_MAP);
    }

    protected override async onRegionCreate(): Promise<void> {
        const visit = ++this.visit;
        const lit = await this.storyState.hasBeat(ACT4_BEATS.lastlight).catch(() => false);
        if (!lit || !this.scene.isActive() || visit !== this.visit) return;
        const { x, y } = LASTLIGHT_LAMP_POINT;
        this.glow = this.add.circle(x, y, 16, SALTLIGHT_LAMP, 0.32).setBlendMode('ADD').setDepth(DISTRICT_DEPTHS.above + 1);
        this.core = this.add.circle(x, y, 3, 0xfff4c8, 0.95).setBlendMode('ADD').setDepth(DISTRICT_DEPTHS.above + 1);
        if (prefersReducedMotion()) return;
        this.tweens.add({
            targets: this.glow,
            alpha: 0.48,
            scale: 1.2,
            duration: 1700,
            yoyo: true,
            repeat: -1,
            ease: 'Sine.easeInOut',
        });
    }

    protected override onShutdown(): void {
        this.visit++;
        for (const part of [this.glow, this.core]) {
            if (!part) continue;
            this.tweens.killTweensOf(part);
            part.destroy();
        }
        this.glow = this.core = undefined;
        super.onShutdown();
    }
}
