import type Phaser from 'phaser';
import { KITCHEN_SFX } from '../../../../shared/config/kitchen-sfx.config';
import type { KitchenSfx, KitchenSoundKey } from '../../../../shared/config/kitchen-sfx.config';
import { UI_SFX_VOLUME } from '../../../../shared/config/ui-sfx.config';
import { isHeatHolder, vesselStage } from '../../../../shared/lib/kitchen/kitchen-machine';
import type { KitchenState } from '../../../../shared/lib/kitchen/kitchen-machine';
import type { KitchenIntent } from '../../../../shared/lib/kitchen/kitchen-protocol';
import { DISTRICT_DEPTHS } from '../../../../features/town/scenes/district/district-plumbing';
import type { KitchenLayer, KitchenLayerContext } from '../kitchen-layers';
import { ROOM_CELL_PX, cellCentre } from '../restaurant-map';
import { VESSEL_SIGNALS, kitchenFxCues, stoveNumbers } from './fx-cues';
import type { FxCue } from './fx-cues';
import { kitchenSoundCues } from './kitchen-sound-cues';
import { KITCHEN_TEXT_PX } from '../kitchen-text';

/** Plays one sound — a UI blip or a kitchen sound — through `LibSoundFxService.play`, handed in by the scene. */
export type FxSound = (key: KitchenSoundKey, volume: number) => void;

const PX = ROOM_CELL_PX;
/** Over the stations' rows and every chef, under the prompts and labels. */
const FX_DEPTH = DISTRICT_DEPTHS.stationLabel - 2;
const STEAM = 0xf4f4f4;
const SPARK = 0xfff2a8;
/** One steam puff's rise, ms, and how high it gets, world px. */
const STEAM_MS = 1400;
const STEAM_RISE_PX = 9;
const FLOURISH_MS = 900;
/** A burn's shake: short and small — it says "look", it does not blur the room. */
const SHAKE_MS = 160;
const SHAKE_INTENSITY = 0.004;
/**
 * At most one sound per CHANNEL this often. A frame that catches up several
 * ticks can cue three stoves at once, and three blips on one frame are one
 * noise — so the stove stages share one channel, and each kitchen sound is
 * its own (a chop does not silence the bell). Held chopping rises every
 * tick, and this is also what turns it into a rhythm.
 */
const SFX_GAP_MS = 250;

/**
 * The JUICE layer (doc 45 R8): what makes the kitchen feel busy, and the
 * stove's sounds (§6.3 — "an icon + sound", so a stove is never told by
 * colour alone).
 *
 * - **Steam** rises off a pot while it cooks and **sparkles** sizzle over a
 *   pan or a steak straight on a stove — both drawn per frame off the scene clock, so nothing here holds
 *   a tween per stove. Under reduced motion the steam is one still wisp and
 *   the pan does not sparkle.
 * - **Combo flourish**: when the multiplier goes up, "×1.3!" springs off the
 *   table that earned it. Off under reduced motion.
 * - **A burn** gives the camera a small shake. Off under reduced motion.
 * - **Sound**: a stove's done, warning and burn each play the blip
 *   `VESSEL_SIGNALS` names, and the room's work plays the kitchen's ten
 *   sounds (`KITCHEN_SFX`, stand-ins from the PMDO rip): chop, sizzle, boil,
 *   pour, plate clink, wash, the order bell, a customer happy or cross —
 *   diffed out of the state by `kitchenSoundCues`, except this client's own
 *   knife strokes, which sound at the stroke edge (`submitted`), before the
 *   round trip.
 *
 * Coin pops over a paid table are R5's (`customer-layer.ts`), which already
 * holds them still under reduced motion; this layer does not draw a second.
 */
export class FxLayer implements KitchenLayer {
    private readonly scene: Phaser.Scene;
    private readonly g: Phaser.GameObjects.Graphics;
    private readonly flourishes = new Set<Phaser.GameObjects.Text>();
    private readonly stoves: Map<number, number>;
    private lastDiffed?: KitchenState;
    /** When each channel last sounded (see `SFX_GAP_MS`). */
    private readonly lastSfxAt = new Map<string, number>();
    private destroyed = false;

    constructor(
        private readonly context: KitchenLayerContext,
        private readonly sound: FxSound,
    ) {
        this.scene = context.scene;
        this.g = this.scene.add.graphics().setDepth(FX_DEPTH);
        this.stoves = stoveNumbers(context.grid);
    }

    render(state: KitchenState, prev: KitchenState, _alpha: number): void {
        if (this.destroyed) return;
        if (state !== this.lastDiffed) {
            // Diffed against the last state SEEN (the customer layer's rule):
            // a frame that caught up several ticks still cues each change once.
            const since = this.lastDiffed ?? prev;
            const cues = kitchenFxCues(this.context.grid, since, state);
            const sounds = kitchenSoundCues(this.context.grid, since, state, this.context.self);
            this.lastDiffed = state;
            for (const cue of cues) this.play(cue);
            for (const sound of sounds) this.kitchenSound(sound);
        }
        this.drawStoves(state);
    }

    /** A local intent just went out: a knife stroke is heard on the press, not a round trip later (§3.5). */
    submitted(intent: KitchenIntent): void {
        if (!this.destroyed && intent.kind === 'st') this.kitchenSound('chop');
    }

    destroy(): void {
        this.destroyed = true;
        this.g.destroy();
        for (const text of this.flourishes) text.destroy();
        this.flourishes.clear();
    }

    private play(cue: FxCue): void {
        if (cue.kind === 'combo') {
            this.flourish(cue.station, cue.combo);
            return;
        }
        const signal = VESSEL_SIGNALS[cue.stage];
        if (signal.sfx) {
            this.blip('stove', signal.sfx, cue.stage === 'done' ? UI_SFX_VOLUME.textConfirm : UI_SFX_VOLUME.menuNav);
        }
        if (cue.stage === 'burnt' && !this.context.reducedMotion) {
            this.scene.cameras.main.shake(SHAKE_MS, SHAKE_INTENSITY);
        }
    }

    private kitchenSound(sfx: KitchenSfx): void {
        const row = KITCHEN_SFX[sfx];
        this.blip(sfx, row.key, row.volume);
    }

    private blip(channel: string, key: KitchenSoundKey, volume: number): void {
        const now = this.scene.time.now;
        if (now - (this.lastSfxAt.get(channel) ?? -Infinity) < SFX_GAP_MS) return;
        this.lastSfxAt.set(channel, now);
        this.sound(key, volume);
    }

    /** Steam over each cooking pot, sparkles over each cooking pan and each steak straight on a stove. */
    private drawStoves(state: KitchenState): void {
        const g = this.g.clear();
        const now = this.scene.time.now;
        const w = this.context.grid.w;
        for (const station of this.stoves.keys()) {
            const id = state.cells[station]?.holds[0];
            const item = id === undefined ? undefined : state.items[id];
            if (!isHeatHolder(item)) continue;
            const stage = vesselStage(state, item);
            if (stage !== 'cooking' && stage !== 'done' && stage !== 'warning') continue;
            const c = this.context.grid.stations[station].c;
            const x = (c % w) * PX + PX / 2;
            const y = Math.floor(c / w) * PX - 2;
            if (item.kind === 'pot') this.drawSteam(g, x, y, now + station * 377);
            else if (!this.context.reducedMotion) this.drawSparkles(g, x, y + 4, now + station * 211);
        }
    }

    private drawSteam(g: Phaser.GameObjects.Graphics, x: number, y: number, now: number): void {
        if (this.context.reducedMotion) {
            g.fillStyle(STEAM, 0.55).fillCircle(x - 1, y - 2, 1.6).fillCircle(x + 1, y - 5, 1.3);
            return;
        }
        for (let i = 0; i < 3; i++) {
            const t = ((now + (i * STEAM_MS) / 3) % STEAM_MS) / STEAM_MS;
            const sway = Math.sin(t * Math.PI * 2 + i) * 1.5;
            g.fillStyle(STEAM, 0.7 * (1 - t)).fillCircle(x + sway + (i - 1) * 2, y - t * STEAM_RISE_PX, 1.2 + t * 1.6);
        }
    }

    private drawSparkles(g: Phaser.GameObjects.Graphics, x: number, y: number, now: number): void {
        g.lineStyle(1, SPARK, 1);
        for (let i = 0; i < 3; i++) {
            // Each spark blinks on its own phase at one of three fixed spots.
            const phase = Math.floor(now / 120 + i * 3) % 5;
            if (phase > 1) continue;
            const sx = x - 5 + i * 5;
            const sy = y - 3 - ((i * 7) % 4);
            const r = phase === 0 ? 1.5 : 1;
            g.lineBetween(sx - r, sy, sx + r, sy).lineBetween(sx, sy - r, sx, sy + r);
        }
    }

    /** "×1.3!" off the table that raised the combo. */
    private flourish(station: number, combo: number): void {
        if (this.context.reducedMotion) return;
        const c = this.context.grid.stations[station]?.c;
        if (c === undefined) return;
        const at = cellCentre(this.context.grid.w, c);
        const text = this.context
            .text(
                at.x,
                at.y - 14,
                this.context.storyText('story.restaurant.a11y.comboFlourish', {
                    combo: `${Math.floor(combo / 10)}.${combo % 10}`,
                }),
                KITCHEN_TEXT_PX.label,
                { color: '#ffe27a', stroke: '#3a2a0a', strokeThickness: 2 },
            )
            .setOrigin(0.5, 1)
            .setDepth(FX_DEPTH + 0.5)
            .setScale(0.4);
        this.flourishes.add(text);
        this.scene.tweens.add({
            targets: text,
            scale: 1,
            y: text.y - 6,
            duration: FLOURISH_MS / 3,
            ease: 'Back.easeOut',
        });
        this.scene.tweens.add({
            targets: text,
            alpha: 0,
            delay: (FLOURISH_MS * 2) / 3,
            duration: FLOURISH_MS / 3,
            onComplete: () => {
                this.flourishes.delete(text);
                text.destroy();
            },
        });
    }
}
