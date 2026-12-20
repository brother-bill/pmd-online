import type { DialogService } from '../../../../core/services/dialog/dialog.service';
import type { TranslationService } from '@singularity/ngx-utils';
import type { RunStartPayload } from '../../../multiplayer/lib/protocol';

/**
 * A party run start heard anywhere in town but the square (doc 50 §7a.5).
 *
 * The square follows on the spot, as it always has — the gate is there, and
 * a member standing next to it has already seen the party set off. Anywhere
 * else the member may be in the middle of something that is theirs (a kitchen
 * shift, a table, a home edit), and someone else's click at the gate must not
 * end it. So the member is ASKED: Follow walks them to the square carrying the
 * run, and the square takes it from there on its one follow path
 * (`HubWorldScene.followPartyRun`), which is where the SOS, parked-run and
 * raid-week refusals live. Stay does nothing at all.
 *
 * The square asks too in one case: a teammate's Resume of a parked run this
 * member was not in (doc 52 §6, owner 2026-12-19, `squareRunStartWay`). The
 * party that was in the run follows on the spot; everyone else is invited.
 *
 * `session.onRunStart` is one slot and only one town scene is standing at a
 * time, so each scene takes the slot when it is ready and gives it back on
 * shutdown — through `claimRunStartSlot`, whose disposer is identity-checked
 * because a Phaser handoff creates the next scene before it shuts the last
 * one down (the same ordering `HubMenuService.setSceneGate` is written for).
 */

/** What the square is handed by a member who chose Follow somewhere else. */
export interface HubFollowArrival {
    followRun: RunStartPayload;
}

/** The run a town scene sent the square to follow, if this entry carries one. */
export function followRunIn(data: object | undefined): RunStartPayload | null {
    const followRun = (data as Partial<HubFollowArrival> | undefined)?.followRun;
    return followRun && typeof followRun.dungeonId === 'string' ? followRun : null;
}

/** The one slot a town scene listens on. */
export interface RunStartSlot {
    onRunStart?: (payload: RunStartPayload) => void;
}

/** Take the slot; the returned disposer frees it only if it is still ours. */
export function claimRunStartSlot(
    slot: RunStartSlot,
    handler: (payload: RunStartPayload) => void,
): () => void {
    slot.onRunStart = handler;
    return () => {
        if (slot.onRunStart === handler) slot.onRunStart = undefined;
    };
}

/** What a scene outside the square needs to ask, and to leave. */
export interface TownRunFollowHost {
    readonly dialogs: Pick<DialogService, 'confirm' | 'closeAll'>;
    readonly trans: Pick<TranslationService, 'instant'>;
    /** The scene is still the one standing. */
    isActive(): boolean;
    /** This client is already in (or setting off on) a run of its own. */
    runActive(): boolean;
    /** The run's name as the player reads it ("Tiny Woods", "Groudon Raid"). */
    dungeonName(dungeonId: string): string;
    /**
     * Follow: hand off to the square with `{ followRun }`. Whatever the scene
     * was doing ends through its own shutdown, as it would on any exit.
     */
    leaveToFollow(arrival: HubFollowArrival): void;
}

export type TownRunFollowOutcome = 'ignored' | 'stayed' | 'followed';

/** One scene's Follow / Stay prompt, never two at once. */
export class TownRunFollow {
    private prompting = false;

    constructor(private readonly host: TownRunFollowHost) {}

    /**
     * `body`: the prompt's line when the caller has a truer one than "leaves
     * whatever you are doing" (the square's, for a resume of a run the member
     * was not in). Absent: the town's own line.
     */
    async offer(payload: RunStartPayload, body?: string): Promise<TownRunFollowOutcome> {
        // A second start while the first is still being answered is the same
        // party setting off again — one question, not a stack of them.
        if (this.prompting || !this.host.isActive() || this.host.runActive()) return 'ignored';
        this.prompting = true;
        let follow: boolean;
        try {
            follow = await this.host.dialogs.confirm({
                title: this.host.trans.instant('story.party.follow.title', {
                    dungeon: this.host.dungeonName(payload.dungeonId),
                }),
                body: body ?? this.host.trans.instant('story.party.follow.body'),
                confirmLabel: this.host.trans.instant('story.party.follow.follow'),
                cancelLabel: this.host.trans.instant('story.party.follow.stay'),
                // Following ends whatever the member was doing, and the
                // prompt opens under a thumb that was busy with it: a press
                // that lands unread must land on Stay.
                defaultTo: 'cancel',
            });
        } finally {
            this.prompting = false;
        }
        if (!follow) return 'stayed';
        // The answer can come after the moment: the scene may have been left,
        // or this client may have set off on a run of its own meanwhile.
        if (!this.host.isActive() || this.host.runActive()) return 'ignored';
        // Anything still open over this scene (a kitchen board, a table) would
        // otherwise float over the square and gate its input.
        this.host.dialogs.closeAll();
        this.host.leaveToFollow({ followRun: payload });
        return 'followed';
    }
}
