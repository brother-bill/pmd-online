import Phaser from 'phaser';
import { DISTRICT_DEPTHS } from '../../../../core/scenes/district-kit/district-plumbing';
import { BALANCE } from '../../../../shared/config/balance.config';
import { BLEND_ADD } from '../../../story/scenes/story-lanterns';
import { lanternGlowTexture } from '../../../story/scenes/story-lantern-art';
import { LANDING_ART } from './landing-art';
import { LANDING_SHINE_DEPTH, LANDING_STREAKS } from './landing-lights';
import { SEA_RECT, SEA_SHEET, drainSea, seaMoment, seaNightShader, seaShader } from './landing-water';

export interface LandingWaterOptions {
    /** The lamps' light on the water now, in `LANDING_STREAKS`' order; the moon's and the dark's (0 to 1); the hour's ambient (0xrrggbb). */
    night(): { readonly lamps: readonly number[]; readonly moon: number; readonly dark: number; readonly ambient: number };
    /** Read every frame: a Settings change applies at once. */
    reducedMotion(): boolean;
    /** A device the shader is too much for: the sheet instead. */
    weak(): boolean;
    /** It starts in its colors, moving. Otherwise it is gray and still until `wake`. */
    colored: boolean;
}

/** What a probe reads back. */
export interface LandingWaterReport {
    readonly mode: 'shader' | 'sheet' | 'none';
    /** 0 the sea's colors, 1 gray. */
    readonly gray: number;
    /** The moment of the loop on screen, 0 to 1. */
    readonly moment: number;
    readonly draws: number;
}

interface Pass {
    readonly shader: Phaser.GameObjects.Shader;
    readonly image: Phaser.GameObjects.Image;
}

const SEA_TEXTURE = 'landing-sea:day';
const NIGHT_TEXTURE = 'landing-sea:night';
const STILL_TEXTURE = 'landing-sea:gray';

/**
 * The Landing's sea on screen (`landing-water.ts` is the picture).
 *
 * With WebGL the sea is worked out on the graphics card at the map's own
 * size, `BALANCE.landingSea.steps` times a loop and not once more: between
 * two steps it is one image like any other. A second picture over the night's
 * light map holds what shines on the water. The Canvas renderer and a weak
 * device play the painted twelve-frame sheet instead.
 *
 * While the pond is a forgotten place the sea is gray and holds one moment, and
 * `wake` gives it its color and its movement back.
 */
export class LandingWater {
    private day?: Pass;
    private night?: Pass;
    private sheet?: { readonly sea: Phaser.GameObjects.Sprite; readonly gray?: Phaser.GameObjects.Image; readonly shine: readonly Phaser.GameObjects.Image[]; readonly moon?: Phaser.GameObjects.Image };
    /** 1 gray and still, 0 the sea. */
    private gray: number;
    private waking?: { readonly ms: number; readonly done: () => void };
    /** How far into its loop the sea is, in ms: it stands while the sea is gray. */
    private clock = BALANCE.landingSea.stillAt * BALANCE.landingSea.loopMs;
    private last?: number;
    private drawn = '';
    private draws = 0;
    private moment: number = BALANCE.landingSea.stillAt;
    private dead = false;
    private readonly tick = (time: number): void => this.update(time);
    /** A lost graphics context comes back with the pictures empty. */
    private readonly redraw = (): void => void (this.drawn = '');

    constructor(private readonly scene: Phaser.Scene, private readonly opts: LandingWaterOptions) {
        this.gray = opts.colored ? 0 : 1;
        this.mount();
        scene.events.on(Phaser.Scenes.Events.UPDATE, this.tick);
        scene.events.once(Phaser.Scenes.Events.SHUTDOWN, this.destroy);
        scene.events.once(Phaser.Scenes.Events.DESTROY, this.destroy);
        scene.game?.renderer?.on?.('restorewebgl', this.redraw);
        this.update(scene.time?.now ?? 0);
    }

    private mount(): void {
        const { textures } = this.scene;
        if (this.shaderRuns() && textures.exists(LANDING_ART.sea.key)) {
            try {
                this.day = this.pass(SEA_TEXTURE, seaShader(), [LANDING_ART.sea.key], DISTRICT_DEPTHS.animLayer, set => {
                    set('uSea', 0);
                    set('uTime', this.moment);
                    set('uGray', this.gray);
                });
                return;
            } catch {
                this.day = undefined; // The sheet, then.
            }
        }
        this.mountSheet();
    }

    /** A graphics card with the precision the sea's distances need. */
    private shaderRuns(): boolean {
        if (this.opts.weak() || typeof this.scene.add?.shader !== 'function') return false;
        const gl = (this.scene.game?.renderer as { gl?: WebGLRenderingContext } | undefined)?.gl;
        if (!gl) return false;
        return (gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT)?.precision ?? 0) >= 23;
    }

    private pass(
        key: string,
        fragmentSource: string,
        textures: string[],
        depth: number,
        setupUniforms: (set: (name: string, value: number | number[] | Float32Array) => void) => void,
    ): Pass {
        const { scene } = this;
        if (scene.textures.exists(key)) scene.textures.remove(key);
        const shader = new Phaser.GameObjects.Shader(scene, { name: key, fragmentSource, setupUniforms }, 0, 0, SEA_RECT.w, SEA_RECT.h, textures);
        try {
            shader.setRenderToTexture(key);
            scene.textures.get(key).setFilter(Phaser.Textures.FilterMode.NEAREST);
            const image = scene.add.image(SEA_RECT.x, SEA_RECT.y, key).setOrigin(0, 0).setDepth(depth).setName(key);
            return { shader, image };
        } catch (error) {
            shader.destroy();
            throw error;
        }
    }

    /** What shines on the water, once its picture is here (it is loaded at the first dusk). */
    private mountNight(): void {
        if (this.night || !this.day || !this.scene.textures.exists(LANDING_ART.seaNight.key)) return;
        const levels = new Float32Array(LANDING_STREAKS.length);
        try {
            this.night = this.pass(NIGHT_TEXTURE, seaNightShader(LANDING_STREAKS), [LANDING_ART.sea.key, LANDING_ART.seaNight.key], LANDING_SHINE_DEPTH, set => {
                const night = this.opts.night();
                levels.forEach((_, index) => (levels[index] = night.lamps[index] ?? 0));
                set('uSea', 0);
                set('uRipple', 1);
                set('uTime', this.moment);
                set('uGray', this.gray);
                set('uLevels[0]', levels);
                set('uMoon', night.moon);
                set('uDark', night.dark);
                set('uAmbient', [16, 8, 0].map(shift => ((night.ambient >> shift) & 255) / 255));
            });
            this.drawn = ''; // Its first picture now, not at the next step.
        } catch {
            this.scene.textures.remove(LANDING_ART.seaNight.key); // No shine: the sea is whole without it.
        }
    }

    private mountSheet(): void {
        const { scene } = this;
        const { key } = LANDING_ART.seaSheet;
        if (!scene.textures.exists(key)) return;
        const at = <T extends Phaser.GameObjects.Image | Phaser.GameObjects.Sprite>(image: T): T => image.setOrigin(0, 0) as T;
        const sea = at(scene.add.sprite(SEA_SHEET.x, SEA_SHEET.y, key, SEA_SHEET.stillFrame)).setDepth(DISTRICT_DEPTHS.animLayer).setName(SEA_TEXTURE);
        const gray = this.gray > 0 && this.bakeGray()
            ? at(scene.add.image(SEA_SHEET.x, SEA_SHEET.y, STILL_TEXTURE)).setDepth(DISTRICT_DEPTHS.animLayer + 0.1).setName(STILL_TEXTURE)
            : undefined;
        const glow = lanternGlowTexture(scene);
        const { moonlight, streak } = BALANCE.landingNight;
        const light = (x: number, y: number, w: number, h: number, tint: number) =>
            scene.add.image(x, y, glow!).setDisplaySize(w, h).setTint(tint).setBlendMode(BLEND_ADD).setDepth(LANDING_SHINE_DEPTH).setAlpha(0);
        this.sheet = {
            sea, gray,
            shine: glow ? LANDING_STREAKS.map(row => light(row.x, row.waterY + streak.length / 4, streak.width * 4, streak.length * 0.7, streak.colour)) : [],
            moon: glow ? light(752, 620, 80, 190, moonlight.colour) : undefined,
        };
    }

    /** The sheet's still frame, gray, as a picture of its own: no renderer has to be able to drain a sprite. */
    private bakeGray(): boolean {
        const { textures } = this.scene;
        if (textures.exists(STILL_TEXTURE)) return true;
        const { frameWidth: w, frameHeight: h, stillFrame } = SEA_SHEET;
        try {
            const canvas = textures.createCanvas(STILL_TEXTURE, w, h);
            const frame = textures.getFrame(LANDING_ART.seaSheet.key, stillFrame);
            if (!canvas || !frame) return false;
            const ctx = canvas.getContext();
            ctx.drawImage(frame.source.image as CanvasImageSource, frame.cutX, frame.cutY, w, h, 0, 0, w, h);
            const pixels = ctx.getImageData(0, 0, w, h);
            drainSea(pixels.data);
            ctx.putImageData(pixels, 0, 0);
            canvas.refresh();
            return true;
        } catch {
            if (textures.exists(STILL_TEXTURE)) textures.remove(STILL_TEXTURE);
            return false;
        }
    }

    /**
     * Give the sea its color and its movement back over `ms`; under reduced
     * motion at once, the movement still held. Resolves when it is done.
     */
    wake(ms: number = BALANCE.landingSea.wakeMs): Promise<void> {
        if (this.dead || this.gray === 0) return Promise.resolve();
        if (ms <= 0 || this.opts.reducedMotion()) {
            this.gray = 0;
            this.finishWaking();
            return Promise.resolve();
        }
        this.finishWaking();
        return new Promise(done => (this.waking = { ms, done }));
    }

    private finishWaking(): void {
        const waking = this.waking;
        this.waking = undefined;
        waking?.done();
    }

    private update(time: number): void {
        if (this.dead) return;
        const passed = Math.max(0, time - (this.last ?? time));
        this.last = time;
        if (this.waking) {
            this.gray = Math.max(0, this.gray - passed / this.waking.ms);
            if (this.gray === 0) this.finishWaking();
        }
        const { loopMs, stillAt } = BALANCE.landingSea;
        const still = this.opts.reducedMotion();
        // It starts slowly as the color comes back, and stands while it is gray.
        this.clock = (this.clock + passed * (1 - this.gray)) % loopMs;
        this.moment = still ? stillAt : seaMoment(this.clock);
        const night = this.opts.night();
        const shines = night.dark > 0 || night.moon > 0 || night.lamps.some(level => level > 0);
        if (this.sheet) this.updateSheet(night, still);
        if (!this.day) return;
        if (shines) this.mountNight();
        const gray = Math.round(this.gray * 32) / 32;
        const key = `${this.moment}|${gray}|${shines ? [...night.lamps, night.moon, night.dark].map(level => Math.round(level * 24)).join() : ''}|${shines ? night.ambient : ''}`;
        this.night?.image.setVisible(shines);
        if (key === this.drawn) return;
        this.drawn = key;
        this.draws++;
        this.day.shader.renderImmediate();
        if (shines) this.night?.shader.renderImmediate();
    }

    private updateSheet(night: ReturnType<LandingWaterOptions['night']>, still: boolean): void {
        const sheet = this.sheet!;
        const { sheet: tuning } = BALANCE.landingNight;
        sheet.sea.setFrame(still || this.gray === 1 ? SEA_SHEET.stillFrame : Math.floor(this.moment * SEA_SHEET.frames));
        sheet.gray?.setAlpha(this.gray).setVisible(this.gray > 0);
        const shown = 1 - 0.6 * this.gray;
        sheet.shine.forEach((image, index) => image.setAlpha((night.lamps[index] ?? 0) * tuning.streakAlpha * shown));
        sheet.moon?.setAlpha(night.moon * tuning.moonlightAlpha * shown);
    }

    report(): LandingWaterReport {
        return { mode: this.day ? 'shader' : this.sheet ? 'sheet' : 'none', gray: this.gray, moment: this.moment, draws: this.draws };
    }

    readonly destroy = (): void => {
        if (this.dead) return;
        this.dead = true;
        this.finishWaking();
        this.scene.events.off(Phaser.Scenes.Events.UPDATE, this.tick);
        this.scene.events.off(Phaser.Scenes.Events.SHUTDOWN, this.destroy);
        this.scene.events.off(Phaser.Scenes.Events.DESTROY, this.destroy);
        this.scene.game?.renderer?.off?.('restorewebgl', this.redraw);
        for (const pass of [this.day, this.night]) {
            pass?.image.destroy();
            // Its texture goes with it (`Shader.preDestroy`).
            pass?.shader.destroy();
        }
        if (this.sheet) {
            for (const image of [this.sheet.sea, this.sheet.gray, this.sheet.moon, ...this.sheet.shine]) image?.destroy();
        }
        this.day = this.night = this.sheet = undefined;
    };
}
