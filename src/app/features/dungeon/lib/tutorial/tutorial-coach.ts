import { FACE_IN_PLACE_BUTTON, FACE_IN_PLACE_KEYS } from '../../../../shared/config/dungeon-grid/dungeon.config';
import { TUTORIAL_TIPS } from '../../../story/config/tutorial-lines';
import type { TutorialTipId } from '../../../story/config/tutorial-lines';
import { padGlyph } from '../../../../core/services/input/input-device.service';
import type { InputDevice, PadFamily } from '../../../../core/services/input/input-device.service';
import type { GridPosition } from '../../../../shared/types/grid';

/** Scene-owned observations; enemiesNear counts living enemies within DANGER_RANGE_TILES. */
export interface TutorialSnapshot {
    turn: number;
    leaderLevel: number;
    enemiesNear: number;
    /** A living enemy stands on a neighbouring tile that is not the one the leader faces. */
    unfacedEnemyBeside: boolean;
    belly: number;
    bellyMax: number;
    hpRatio: number;
    floor: number;
    onStairsRoom: boolean;
    /**
     * The nearest living enemy's tile (chebyshev from the leader), or null
     * with none on the floor. Between equals, one the leader is not facing,
     * so the facing lesson points at the enemy it is about.
     */
    nearestEnemy: GridPosition | null;
    /** The floor's stairs, or null on a floor without any (the memory room). */
    stairs: GridPosition | null;
    /** Where each item key was last picked up this floor (`ITEM_PICKED_UP`'s tile). */
    lastPickupAt: Readonly<Record<string, GridPosition>>;
}

/** The pickups a tip teaches, by the item key `pickedUp` hears. */
const PICKUP_TIPS: ReadonlyMap<string, TutorialTipId> = new Map([
    ['apple_red', 'belly'],
    ['oran_berry', 'oran'],
    ['reviver_seed', 'reviver'],
]);

/** What a tip is about, as the Partner points at it before the box. */
export type TipSubject = 'enemy' | 'pickup' | 'stairs' | 'leader';

/** The glyph the Partner gives before a tip, by `CutsceneDirector.emote`. */
export type TipGlyph = '!' | '?' | '♪' | '…';

export interface TipFocus {
    subject: TipSubject;
    /** The subject's tile; null for the leader, whose body the scene reads live. */
    tile: GridPosition | null;
    /** Null: the Partner turns and the camera looks, with no glyph. */
    glyph: TipGlyph | null;
}

/** Each tip's glyph: the alarm, the question, the good news and the sigh. Unlisted tips give none. */
const TIP_GLYPHS: Readonly<Partial<Record<TutorialTipId, TipGlyph>>> = {
    'enemy-near': '!',
    facing: '!',
    journal: '?',
    levels: '♪',
    coop: '♪',
    belly: '…',
};

/**
 * Where a tip points before its box (the cutscene staging audit's
 * row 7): the nearest enemy for the fight's lessons, the item just
 * picked up for the pickups', the stairs for the journal's, and the leader
 * for the rest. A subject that is gone by the time the tip speaks (the
 * enemy fainted, no stairs) falls back to the leader. Pure: the scene
 * plays it through the shared staging executor.
 */
export function tipFocus(tip: TutorialTipId, snapshot: Pick<TutorialSnapshot, 'nearestEnemy' | 'stairs' | 'lastPickupAt'>): TipFocus {
    const glyph = TIP_GLYPHS[tip] ?? null;
    const at = (subject: TipSubject, tile: GridPosition | null | undefined): TipFocus =>
        tile ? { subject, tile: { x: tile.x, y: tile.y }, glyph } : { subject: 'leader', tile: null, glyph };
    switch (tip) {
        case 'enemy-near':
        case 'facing':
            return at('enemy', snapshot.nearestEnemy);
        case 'belly':
        case 'oran':
        case 'reviver': {
            const key = [...PICKUP_TIPS].find(([, taught]) => taught === tip)?.[0];
            return at('pickup', key === undefined ? null : snapshot.lastPickupAt[key]);
        }
        case 'journal':
            return at('stairs', snapshot.stairs);
        case 'turns':
        case 'levels':
        case 'coop':
            return at('leader', null);
    }
}

/** Simultaneous candidates always use this order, regardless of callback order. */
const TIP_PRIORITY = [
    'turns', 'enemy-near', 'facing', 'levels', 'belly', 'oran', 'reviver', 'coop', 'journal',
] as const satisfies readonly TutorialTipId[];

/** One instance per run. No scene, event bus, clock or gameplay state is mutated. */
export class TutorialCoach {
    private readonly pending = new Set<TutorialTipId>();
    private readonly fired = new Set<TutorialTipId>();
    private turn: number | null = null;
    private emittedTurn: number | null = null;
    private leaderLevel: number | null = null;
    private floor: number | null = null;
    private enemyTurn: number | null = null;
    private fightResolved = false;

    observe(snapshot: TutorialSnapshot): void {
        this.turn = snapshot.turn;
        if (this.floor !== snapshot.floor) this.queue('turns');
        this.floor = snapshot.floor;

        if (this.leaderLevel !== null && snapshot.leaderLevel > this.leaderLevel) this.queue('levels');
        this.leaderLevel = snapshot.leaderLevel;

        if (snapshot.enemiesNear > 0) {
            this.queue('enemy-near');
            if (!this.fightResolved) this.enemyTurn = snapshot.turn;
        } else if (this.enemyTurn !== null) {
            this.fightResolved = true;
        }
        // A clear observed again during the fight's turn cannot speak until the next turn.
        if (this.fightResolved && this.enemyTurn !== null && snapshot.turn > this.enemyTurn) {
            this.queue('coop');
        }
        // The moment turning in place pays: the enemy is in reach but not in front.
        if (snapshot.unfacedEnemyBeside) this.queue('facing');
        if (snapshot.onStairsRoom) this.queue('journal');
    }

    pickedUp(itemKey: string): void {
        const tip = PICKUP_TIPS.get(itemKey);
        if (tip) this.queue(tip);
    }

    /** Drains one candidate only when an observed turn has an unused speaking slot. */
    next(): TutorialTipId | null {
        if (this.turn === null || this.emittedTurn === this.turn) return null;
        const tip = TIP_PRIORITY.find(id => this.pending.has(id));
        if (!tip) return null;
        this.pending.delete(tip);
        this.fired.add(tip);
        this.emittedTurn = this.turn;
        return tip;
    }

    /** A detached record in emission order, suitable for the scene's test API. */
    firedTips(): readonly TutorialTipId[] {
        return [...this.fired];
    }

    private queue(tip: TutorialTipId): void {
        if (!this.fired.has(tip)) this.pending.add(tip);
    }
}

/**
 * A tip as the player reads it, on the device they last used
 * (`InputDeviceService.device()`). A line that names a control gets its
 * glyph as `{{button}}`: the first key `DungeonPlayer` binds, or the pad
 * button drawn by `padGlyph`, which is also the touch deck's (it plays as a
 * pad), so nothing here spells a binding out. A hardware pad's button is
 * printed the way `family` (`InputDeviceService.padFamily()`) prints it;
 * the touch deck's is always the Xbox letter it shows.
 */
export function tutorialTipLine(
    tip: TutorialTipId,
    device: InputDevice,
    family: PadFamily = 'xbox',
): { key: string; params: Record<string, string> } {
    if (tip !== 'facing') return { key: TUTORIAL_TIPS[tip], params: {} };
    const button =
        device === 'keyboard'
            ? FACE_IN_PLACE_KEYS[0]
            : padGlyph(FACE_IN_PLACE_BUTTON, device === 'gamepad' ? family : 'xbox');
    return { key: TUTORIAL_TIPS.facing[device], params: { button } };
}
