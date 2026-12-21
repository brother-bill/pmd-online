import {
    SeededInputLogSchema,
    SeededInputLogWriter,
    type SeededInputLog,
    type SeededLogAction,
    type SeededLogActionType,
    type SeededLogChoice,
    type SeededLogDirection,
    type SeededLogEntry,
} from '@singularity/pmd-contracts';
import type { Direction8 } from '../../../../shared/types/grid';
import type { EntityAction, EntityActionType } from '../turn-system/entity-types';
import type { PlayerInput } from '../turn-system/player-input';

/**
 * A recorded seeded attempt's input log (doc 87 §5.3, ticket SR-6): one
 * entry per command the turn engine accepted (`TurnEngine.onPlayerInput`),
 * in pmd-contracts' bounded form (`SeededInputLogWriter`), uploaded with the
 * attempt's end.
 *
 * **What a reload does to it.** A reload resumes the attempt at the floor it
 * had reached, as it stood on arrival (SR-3's checkpoint), and plays that
 * floor again. So the log is kept (`seeded-log-store.ts`) as it stood on
 * each floor's arrival too, and a resume reopens that copy: the commands of
 * the floor's first try are dropped with the try, and an `r` marks that the
 * floor was played again, which a reviewer wants to see. A resume that
 * finds no copy of this floor (cleared storage, another device) marks a
 * gap (`~`) before the floor rather than pretend the log is whole.
 *
 * Pure apart from the writer: no clock, no random draw. Recording never
 * changes a run (`combat-replay.golden.spec.ts` stays identical).
 */
export class SeededInputRecorder {
    private writer = new SeededInputLogWriter();

    constructor(readonly attemptKey: string) {}

    /**
     * A floor of the attempt came up. `resumed` when it is the floor a
     * reload (or a return from town) picked the attempt up on, rather than
     * one reached by its stairs; `kept` is then the log as kept on that
     * floor's arrival (`keptSeededLog`), which replaces whatever this
     * recorder held. Read only for a resume.
     */
    arrive(floor: number, resumed: boolean, kept: unknown = null): void {
        if (resumed) {
            this.writer = new SeededInputLogWriter(parseKept(kept));
            const last = this.writer.lastFloor();
            if (last?.floor !== floor || last.since) {
                this.writer.append({ kind: 'gap' });
                this.writer.append({ kind: 'floor', floor });
            }
            this.writer.append({ kind: 'resumed' });
            return;
        }
        const last = this.writer.lastFloor();
        // The same arrival heard twice (a floor set up again with no command
        // between) is one floor.
        if (last?.floor === floor && !last.since) return;
        // A log that starts past the first floor is missing its start.
        if (this.writer.count === 0 && floor > 1) this.writer.append({ kind: 'gap' });
        this.writer.append({ kind: 'floor', floor });
    }

    /** One command the engine accepted. Those the log cannot say are dropped. */
    hear(input: PlayerInput): void {
        const entry = seededLogEntryOf(input);
        if (entry) this.writer.append(entry);
    }

    /** The log as it stands. */
    log(): SeededInputLog {
        return this.writer.toLog();
    }
}

function parseKept(kept: unknown): SeededInputLog | null {
    if (kept === null || kept === undefined) return null;
    const parsed = SeededInputLogSchema.safeParse(kept);
    return parsed.success ? parsed.data : null;
}

/**
 * The engine's action types are the log's, one for one (a new one fails to
 * compile here). Null for one the log has no op for yet, which is dropped:
 * `placeItem` (Discord 2026-12-17) waits on an op in `SEEDED_LOG_ACTION_OPS`,
 * a `@singularity/pmd-contracts` change.
 */
const ACTION_TYPES: Readonly<Record<EntityActionType, SeededLogActionType | null>> = {
    move: 'move',
    attack: 'attack',
    useItem: 'useItem',
    throwItem: 'throwItem',
    giveItem: 'giveItem',
    placeItem: null,
    takeItem: 'takeItem',
    sellItem: 'sellItem',
    wait: 'wait',
    megaEvolve: 'megaEvolve',
    useMove: 'useMove',
    breakWall: 'breakWall',
};

/** The grid's eight directions are the log's, by name. */
function logDirection(direction: Direction8 | undefined): SeededLogDirection | undefined {
    return direction satisfies SeededLogDirection | undefined;
}

/**
 * The log entry for one accepted command, or null for one that is not the
 * player's (an MP world tick). Only what the command chose is kept: a step's
 * direction and not the tile it lands on (the direction says it), a cast's
 * move, an item's key and target.
 */
export function seededLogEntryOf(input: PlayerInput): SeededLogEntry | null {
    if (input.kind === 'action') return seededLogActionOf(input.action);
    // A Secret Bazaar sheet's answer has no token yet, so it is dropped as
    // `placeItem` is: the token is a `@singularity/pmd-contracts` change
    // (doc 87 §5.3.2, "What is recorded"), and the engine already hands the
    // answer over here, so recording it is that pin and one line.
    if (input.prompt === 'bazaar') return null;
    // The Trawl pick (doc 95 §4) has its `T` token in pmd-contracts, on the
    // library's side of this same ticket. A pin from before it types no such
    // choice, and its writer refuses one it cannot say (`append` is false)
    // and stays readable, so the pick is handed over either way and is
    // recorded from the pin that has the token.
    if (input.prompt === 'trawl') {
        const pick: { readonly kind: 'choice' } = input;
        return pick as SeededLogChoice;
    }
    return input satisfies SeededLogChoice;
}

function seededLogActionOf(action: EntityAction): SeededLogAction | null {
    const type = ACTION_TYPES[action.type];
    if (action.synthetic || type === null) return null;
    const direction = logDirection(action.direction);
    const confused = action.confused ? { confused: true } : {};
    const at = action.targetPosition ? { at: { x: action.targetPosition.x, y: action.targetPosition.y } } : {};
    const target = action.targetId !== undefined ? { target: action.targetId } : {};
    switch (action.type) {
        case 'move':
            return { kind: 'action', type, ...(direction ? { direction } : {}), ...confused };
        case 'attack':
        case 'useMove':
            return {
                kind: 'action',
                type,
                ...(direction ? { direction } : {}),
                ...(action.moveName !== undefined ? { name: action.moveName } : {}),
                ...confused,
            };
        case 'useItem':
            return {
                kind: 'action',
                type,
                ...(action.itemKey !== undefined ? { name: action.itemKey } : {}),
                ...target,
                ...(action.targetMove !== undefined ? { targetMove: action.targetMove } : {}),
            };
        case 'throwItem':
            return {
                kind: 'action',
                type,
                ...(direction ? { direction } : {}),
                ...(action.itemKey !== undefined ? { name: action.itemKey } : {}),
                ...at,
            };
        case 'giveItem':
        case 'sellItem':
            return { kind: 'action', type, ...(action.itemKey !== undefined ? { name: action.itemKey } : {}), ...target };
        case 'takeItem':
            // The holder's live held item is what comes back (`takeItem`'s
            // doc), so the item key a menu may set says nothing.
            return { kind: 'action', type, ...target };
        case 'breakWall':
            return { kind: 'action', type, ...at };
        case 'wait':
        case 'megaEvolve':
            return { kind: 'action', type };
        case 'placeItem':
            // No op yet (`ACTION_TYPES`): never reached, `type` is null.
            return null;
    }
}
