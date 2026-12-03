import type Phaser from 'phaser';
import { addReadableWorldText } from '../canvas-text/screen-text-size';

/**
 * The walk-up prompt (owner 2026-12-02, launch day: "if we have any other
 * scenes like the Smeargle one that need to be interacted with, it needs to
 * be more apparent … it should at least show a prompt you can click when
 * near enough").
 *
 * One rule for anything a player has to walk up to and use, wherever it
 * stands:
 * - a MARKER (`!`, gold) over it from farther away, so the player can see
 *   there is somebody to talk to before they are next to them;
 * - a PROMPT once they are near enough, naming the last-used device's key
 *   or button (the caller's `promptText`, normally
 *   `InputDeviceService.worldPrompt`), that is itself a control: a click or
 *   a tap on it does what the key does (`onUse`), and the caller walks the
 *   last step if one is left;
 * - both hidden while anything else owns the screen (a cutscene, a dialog,
 *   a menu), and back the frame it goes.
 *
 * `walkUpFrame` is the rule and has no Phaser in it; `WalkUpPrompt` draws
 * it. A scene builds one `WalkUpPrompt`, hands it its spots once a frame
 * (`update`) and calls `use()` from its own key.
 */

/** One thing the player can walk up to and use, in world px. */
export interface WalkUpSpot {
    /** Stable while it stands there: a click on the prompt names it. */
    readonly key: string;
    readonly x: number;
    readonly y: number;
    /** The words after the key: "Talk to Pelipper". */
    readonly label: string;
    /** How far above `y` its head is, world px: where the marker and the prompt hang. */
    readonly headPx?: number;
}

/** A point in world px (the leader). */
export interface WalkUpPoint {
    readonly x: number;
    readonly y: number;
}

/** How near is near enough, decided by the caller (px in a town, tiles or a room in a dungeon). */
export interface WalkUpReach {
    /** The prompt shows (and the key works) for this spot from here. */
    prompt(spot: WalkUpSpot, leader: WalkUpPoint): boolean;
    /** The marker shows over this spot from here. */
    marker(spot: WalkUpSpot, leader: WalkUpPoint): boolean;
}

/** What one frame shows. */
export interface WalkUpFrame {
    /** The one spot the prompt names (the nearest in reach), or null. */
    readonly prompt: WalkUpSpot | null;
    /** Spots with a marker over them. Never the prompted one: the prompt stands where its marker would. */
    readonly markers: readonly WalkUpSpot[];
}

const EMPTY_FRAME: WalkUpFrame = { prompt: null, markers: [] };

/** Reach as a plain distance in world px. */
export function withinPx(px: number): (spot: WalkUpSpot, leader: WalkUpPoint) => boolean {
    return (spot, leader) => Math.hypot(spot.x - leader.x, spot.y - leader.y) <= px;
}

/**
 * The rule. Nothing at all while `hidden` (a cutscene, a dialog, a menu) or
 * with no leader; otherwise the nearest spot in prompt reach is prompted and
 * every other spot in marker reach gets a marker.
 */
export function walkUpFrame(
    leader: WalkUpPoint | null,
    spots: readonly WalkUpSpot[],
    reach: WalkUpReach,
    hidden: boolean,
): WalkUpFrame {
    if (hidden || !leader || spots.length === 0) return EMPTY_FRAME;
    let prompt: WalkUpSpot | null = null;
    let best = Infinity;
    for (const spot of spots) {
        if (!reach.prompt(spot, leader)) continue;
        const distance = Math.hypot(spot.x - leader.x, spot.y - leader.y);
        if (distance < best) {
            best = distance;
            prompt = spot;
        }
    }
    const markers = spots.filter(spot => spot !== prompt && reach.marker(spot, leader));
    return { prompt, markers };
}

/** The bits of a world label this reads and writes (a Phaser Text). */
export type WalkUpLabel = Pick<
    Phaser.GameObjects.Text,
    'setText' | 'setVisible' | 'setPosition' | 'setOrigin' | 'setDepth' | 'setInteractive' | 'on' | 'destroy' | 'visible' | 'text'
>;

/** Makes a world label (default: `addReadableWorldText`, held to the readable floor). */
export type WalkUpLabelFactory = (text: string, sizeWorldPx: number, style: Phaser.Types.GameObjects.Text.TextStyle) => WalkUpLabel;

export interface WalkUpPromptOptions {
    /** `[E] Talk to Pelipper` for the device in use (`InputDeviceService.worldPrompt`). */
    promptText(label: string): string;
    /** The prompt was clicked or tapped, or the caller's key was pressed (`use`). */
    onUse(spot: WalkUpSpot): void;
    /** A new spot came into prompt reach: say it to a screen reader (the label, in words). */
    announce?(spot: WalkUpSpot): void;
    /** Depth for both; default 60. */
    depth?: number;
    /** The prompt's authored size, world px; the readable floor raises it. Default 8. */
    promptSizePx?: number;
    /** The marker's authored size, world px. Default 10. */
    markerSizePx?: number;
    /** No bobbing marker (the player's reduced-motion preference). */
    reducedMotion?: boolean;
    /** Overrides how labels are made (specs). */
    makeLabel?: WalkUpLabelFactory;
}

/** Gold, the walk-up prompt's color on every map (`--pmd-gold`). */
const PROMPT_STYLE: Phaser.Types.GameObjects.Text.TextStyle = {
    color: '#ffd54f',
    stroke: '#20242c',
    strokeThickness: 4,
};
/** World px between the head and what hangs over it. */
const HEAD_GAP_PX = 2;
/** Fallback head height when a spot gives none (a dungeon sprite's). */
const DEFAULT_HEAD_PX = 20;

/** The bits of a Phaser pointer a press on the prompt is judged on. */
export interface PromptPressPointer {
    /** The element the press landed on (`Pointer.downElement`). */
    readonly downElement?: unknown;
    readonly manager?: { readonly game?: { readonly canvas?: unknown } | null } | null;
}

/**
 * Did this press land on the game canvas itself? Phaser hears presses on
 * the WINDOW too and hit-tests them against the scene by position, so a
 * press on anything drawn over the canvas (a 3D view in its place, the
 * HUD, a dialog) still reaches a game object under that spot. Those
 * presses belong to what they landed on (`isWalkPress`, the same rule for
 * click-to-walk). A pointer that names no element or no canvas is taken
 * as on it.
 */
export function pressedOnGameCanvas(pointer: PromptPressPointer | null | undefined): boolean {
    const target = pointer?.downElement;
    if (target === undefined || target === null) return true;
    const canvas = pointer?.manager?.game?.canvas;
    return canvas === undefined || canvas === null || target === canvas;
}

/**
 * Makes a world label a control (the walk-up rule's "a prompt you can
 * click"): a click or a tap on it does `onUse`, what the key does. The
 * press is stopped there, so it does not also reach the scene's own
 * click-to-walk underneath and send the leader somewhere else. Any map's
 * own prompt goes through this (`DistrictScene`, `PlotScene`), not a copy.
 *
 * Only a press ON the canvas counts (`pressedOnGameCanvas`): the 3D room
 * draws over the hidden 2D room, whose door prompt sits under the floor
 * two cells up, and a click there walked the leader out of the house
 * instead of across the room (home-3d e2e, 2026-12-03).
 */
export function makeWalkUpPromptClickable<T extends Pick<WalkUpLabel, 'setInteractive' | 'on'>>(label: T, onUse: () => void): T {
    label.setInteractive({ useHandCursor: true });
    label.on('pointerdown', (pointer: PromptPressPointer | undefined, _x: number, _y: number, event?: { stopPropagation(): void }) => {
        if (!pressedOnGameCanvas(pointer)) return;
        event?.stopPropagation();
        onUse();
    });
    return label;
}

/**
 * The walk-up rule's markers on their own: a gold `!` over each spot it is
 * handed, bobbing unless reduced motion. `WalkUpPrompt` draws its markers
 * with one; a map with a prompt of its own (`DistrictScene`) uses one beside
 * it for what is waiting to be talked to.
 */
export class WalkUpMarkers {
    private readonly labels: WalkUpLabel[] = [];
    private bob = 0;

    constructor(
        private readonly make: () => WalkUpLabel,
        private readonly reducedMotion: () => boolean,
    ) {}

    /** How many are showing. */
    get shown(): number {
        return this.labels.filter(label => label.visible).length;
    }

    /** Once a frame: one marker over each spot, and every other one hidden. */
    draw(spots: readonly WalkUpSpot[]): void {
        // A slow bob, the same for every marker, so a marker reads as
        // "something here" rather than as a fixed label.
        this.bob = (this.bob + 1) % 60;
        const lift = this.reducedMotion() ? 0 : Math.round(Math.sin((this.bob / 60) * Math.PI * 2) * 1.5);
        spots.forEach((spot, index) => {
            const marker = (this.labels[index] ??= this.make());
            marker.setPosition(spot.x, spot.y - (spot.headPx ?? DEFAULT_HEAD_PX) - HEAD_GAP_PX - lift).setVisible(true);
        });
        for (let index = spots.length; index < this.labels.length; index++) this.labels[index].setVisible(false);
    }

    destroy(): void {
        for (const label of this.labels) label.destroy();
        this.labels.length = 0;
    }
}

/** A marker label: the `!`, bold, over a head (origin bottom center). */
export function makeWalkUpMarkerLabel(label: WalkUpLabel, depth: number): WalkUpLabel {
    return label.setOrigin(0.5, 1).setDepth(depth).setVisible(false);
}

/** The marker's text and style, for a map that makes its own label. */
export const WALK_UP_MARKER = { text: '!', style: { color: '#ffd54f', stroke: '#20242c', strokeThickness: 4, fontStyle: 'bold' } } as const;

/** The Phaser half: one clickable prompt and a pool of markers. */
export class WalkUpPrompt {
    private prompt: WalkUpLabel | null = null;
    private readonly markers: WalkUpMarkers;
    private current: WalkUpSpot | null = null;
    private announced: string | null = null;
    private destroyed = false;

    constructor(
        private readonly scene: Phaser.Scene,
        private readonly options: WalkUpPromptOptions,
    ) {
        this.markers = new WalkUpMarkers(() => this.makeMarker(), () => !!this.options.reducedMotion);
    }

    /** The spot the prompt names right now, or null. */
    get prompted(): WalkUpSpot | null {
        return this.current;
    }

    /** How many markers are showing (specs, the test API). */
    get markersShown(): number {
        return this.markers.shown;
    }

    /** The prompt's words as drawn, or null while it is hidden. */
    get promptShown(): string | null {
        return this.prompt?.visible ? this.prompt.text : null;
    }

    /** Once a frame. Returns what it drew. */
    update(leader: WalkUpPoint | null, spots: readonly WalkUpSpot[], reach: WalkUpReach, hidden: boolean): WalkUpFrame {
        if (this.destroyed) return EMPTY_FRAME;
        const frame = walkUpFrame(leader, spots, reach, hidden);
        this.current = frame.prompt;
        this.drawPrompt(frame.prompt);
        this.markers.draw(frame.markers);
        if (frame.prompt?.key !== this.announced) {
            this.announced = frame.prompt?.key ?? null;
            if (frame.prompt) this.options.announce?.(frame.prompt);
        }
        return frame;
    }

    /** The caller's key: use the prompted spot. False when nothing is prompted. */
    use(): boolean {
        const spot = this.current;
        if (!spot || this.destroyed) return false;
        this.options.onUse(spot);
        return true;
    }

    destroy(): void {
        this.destroyed = true;
        this.current = null;
        this.prompt?.destroy();
        this.prompt = null;
        this.markers.destroy();
    }

    private drawPrompt(spot: WalkUpSpot | null): void {
        if (!spot) {
            this.prompt?.setVisible(false);
            return;
        }
        const prompt = (this.prompt ??= this.makePrompt());
        const text = this.options.promptText(spot.label);
        if (prompt.text !== text) prompt.setText(text);
        prompt.setPosition(spot.x, spot.y - (spot.headPx ?? DEFAULT_HEAD_PX) - HEAD_GAP_PX).setVisible(true);
    }

    private makePrompt(): WalkUpLabel {
        const label = this.label('', this.options.promptSizePx ?? 8, PROMPT_STYLE)
            .setOrigin(0.5, 1)
            .setDepth(this.options.depth ?? 60)
            .setVisible(false);
        // The prompt IS a control: a click or a tap does what the key does.
        return makeWalkUpPromptClickable(label, () => this.use());
    }

    private makeMarker(): WalkUpLabel {
        return makeWalkUpMarkerLabel(
            this.label(WALK_UP_MARKER.text, this.options.markerSizePx ?? 10, { ...WALK_UP_MARKER.style }),
            this.options.depth ?? 60,
        );
    }

    private label(text: string, size: number, style: Phaser.Types.GameObjects.Text.TextStyle): WalkUpLabel {
        if (this.options.makeLabel) return this.options.makeLabel(text, size, style);
        return addReadableWorldText(this.scene, this.scene.cameras.main.zoom, 0, 0, text, size, style);
    }
}
