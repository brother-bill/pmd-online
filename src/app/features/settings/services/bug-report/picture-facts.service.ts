import { Injectable, inject } from '@angular/core';
import type Phaser from 'phaser';
import type { RecentClientError } from '../../../../core/services/crash-report/recent-errors';
import { FailedRequestsService } from '../../../../core/services/failed-requests/failed-requests.service';
import { GraphicsSettingsService } from '../../../../core/services/graphics/graphics-settings.service';
import { SaveService } from '../../../../core/services/save/save.service';
import { SceneLoadingService } from '../../../../core/services/scene/scene-loading.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import type { PmdRosterEntry } from '../../../../core/services/database/database.service';
import { BALANCE } from '../../../../shared/config/balance.config';
import { cameraFade, pictureIsBlack } from '../../../../shared/lib/rendering/black-picture';
import { Scenes } from '../../../../shared/enums/scenes';
import { gpuLimits } from '../../../../shared/lib/rendering/gpu-limits';
import { PHASER_POST_RENDER } from '../../../../shared/lib/rendering/phaser-park';
import { spriteVariantFor } from '../../../../shared/lib/sprites/sprite-variant';
import { GENERATOR_VERSION } from '../../../dungeon/lib/dungeon-generator/generator-version';
import { DungeonTurnStore } from '../../../dungeon/lib/turn-system/dungeon-turn.store';
import { DungeonRunService } from '../../../dungeon/services/dungeon-run.service';
import { StoryStateService } from '../../../story/services/story-state.service';
import { pictureLine, playerLine, type FloorReading, type PictureReading, type PlayerReading } from './picture-facts';

/**
 * Reads what `picture-facts.ts` writes: the running game's renderer, loop,
 * camera and curtain over a quarter of a second, the leader and story from the
 * save, and the dungeon floor the player is on. Nothing here can hold a report
 * up or fail it: every part is bounded, and one that does not answer reads as
 * unknown.
 */
@Injectable({ providedIn: 'root' })
export class PictureFactsService {
    private readonly scenes = inject(SceneService);
    private readonly loading = inject(SceneLoadingService);
    private readonly graphics = inject(GraphicsSettingsService);
    private readonly requests = inject(FailedRequestsService);
    private readonly save = inject(SaveService);
    private readonly story = inject(StoryStateService);
    private readonly run = inject(DungeonRunService);
    private readonly turns = inject(DungeonTurnStore);

    /** The report's two lines, shaped as its error rows. Never rejects. */
    async read(): Promise<RecentClientError[]> {
        const [picture, player] = await Promise.all([this.readPicture().catch(() => null), this.readPlayer()]);
        const at = new Date().toISOString();
        return [
            ...(picture ? [{ at, where: 'state/picture', message: pictureLine(picture) }] : []),
            { at, where: 'state/player', message: playerLine(player, this.requests.summary(), picture?.waiting ?? [], this.readFloor()) },
        ];
    }

    private async readPicture(): Promise<PictureReading | null> {
        const scene = this.scenes.getCurrentScene();
        const game = scene?.game as Phaser.Game | undefined;
        if (!scene || !game?.loop) return null;
        const { loopReadMs } = BALANCE.bugReport;
        const renderer = game.renderer as (object & { readonly gl?: WebGLRenderingContext | null; readonly contextLost?: boolean }) | null;
        const first = game.loop.frame;
        let black: boolean | null = null;
        const onRender = (drawn: unknown): void => {
            if (drawn) black = pictureIsBlack(drawn);
            game.events.off(PHASER_POST_RENDER, onRender);
        };
        game.events.on(PHASER_POST_RENDER, onRender);
        await new Promise(resolve => setTimeout(resolve, loopReadMs));
        game.events.off(PHASER_POST_RENDER, onRender);
        const camera = scene.cameras?.main as Phaser.Cameras.Scene2D.Camera | undefined;
        const preset = this.graphics.preset() ?? 'custom';
        const canvas = game.canvas as HTMLCanvasElement | null;
        return {
            gpu: gpuLimits(renderer),
            canvas2d: !!renderer && !renderer.gl,
            contextLost: renderer?.contextLost === true || renderer?.gl?.isContextLost() === true,
            frames: game.loop.running ? game.loop.frame - first : null,
            loopMs: loopReadMs,
            cameraAlpha: camera?.alpha ?? null,
            cameraFade: camera ? cameraFade(camera).alpha : null,
            black,
            canvas: canvas && { width: canvas.width, height: canvas.height, hidden: canvas.style.visibility === 'hidden' },
            video: this.graphics.mode() === 'auto' ? `auto ${preset}` : preset,
            curtain: this.loading.curtain(),
            waiting: waitingFiles(scene),
        };
    }

    /**
     * The scene is asked as well as the run: a run starts in town, while the
     * turn store still holds the last run's floor and leader.
     */
    private readFloor(): FloorReading | null {
        if (!this.run.isActive() || this.scenes.getCurrentScene()?.scene.key !== Scenes.Dungeon) return null;
        const tile = this.turns.playerEntity()?.position;
        return {
            seed: this.run.floorSeed(this.turns.floorNumber()),
            generator: GENERATOR_VERSION,
            tile: tile ? { x: tile.x, y: tile.y } : null,
        };
    }

    private async readPlayer(): Promise<PlayerReading> {
        const [look, story] = await Promise.all([
            inTime(() => this.save.getTownLook()),
            inTime(() => this.story.beatsSeen()),
        ]);
        const leader = look?.leader;
        return {
            leader: leader ? pokemonOf(leader) : null,
            town: look?.look && look.look.id !== leader?.id ? pokemonOf(look.look) : null,
            story,
        };
    }
}

/** A dex number and the coat drawn: numbers and closed words, never a nickname. */
function pokemonOf(entry: PmdRosterEntry): { dexNo: number; form: string } {
    const coat = spriteVariantFor(entry, 'held-stone');
    const form = [coat.form, coat.mega, coat.look && `look ${coat.look}`, coat.shiny && 'shiny'].filter(Boolean).join(' ');
    return { dexNo: entry.dexNo, form: form || 'base' };
}

/** The paths of the files this scene's loader has asked for and not got. */
function waitingFiles(scene: Phaser.Scene): string[] {
    const inflight = (scene.load as Partial<Phaser.Loader.LoaderPlugin> | undefined)?.inflight as Iterable<{ url?: unknown }> | undefined;
    if (!inflight || !(Symbol.iterator in inflight)) return [];
    return [...inflight].flatMap(file => {
        if (typeof file.url !== 'string') return [];
        try {
            return [new URL(file.url, 'https://here.invalid').pathname];
        } catch {
            return [];
        }
    });
}

/** A save that does not answer (blocked, closed, mid-migration) is not worth holding the report for. */
async function inTime<T>(read: () => Promise<T>): Promise<T | null> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
        return await Promise.race([
            read(),
            new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), BALANCE.bugReport.saveReadMs); }),
        ]);
    } catch {
        return null;
    } finally {
        clearTimeout(timer);
    }
}
