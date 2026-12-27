import { RESTAURANT_LOBBY_BGM, RESTAURANT_RADIO_CROSSFADE_MS } from '../../../../shared/config/music-registry';
import type { KitchenState } from '../../lib/kitchen/kitchen-machine';
import type { KitchenHostInput } from '../../lib/kitchen/kitchen-protocol';
import type { CafeSongPeer, SongChoice, SongRow } from './cafe-song';
import {
    carriedDialStop,
    chosenRow,
    dialPick,
    dialRows,
    headChefPick,
    lobbyHeadChef,
    shelfRows,
} from './cafe-song';
import { lobbyTrack } from './radio-track';
import type { RadioMusic } from './index';

/** The service on screen, as far as the song goes. */
export interface CafeSongKitchen {
    readonly state: KitchenState;
    /** The kitchen session's host: the head chef while a service runs. */
    readonly hostId: string;
    /** One host input into the next frame; false on a guest. */
    host(input: KitchenHostInput): boolean;
}

export interface CafeSongDirectorDeps {
    readonly selfId: () => string;
    /** The party members standing in the café, this client excluded, with their presence pick. */
    readonly peersHere: () => readonly CafeSongPeer[];
    /** The service on screen (a watched one too), or null in the lobby. */
    readonly kitchen: () => CafeSongKitchen | null;
    /**
     * The Zosma café's head chef, by party peer id, in its crew's kitchen
     * (`ZosmaCafeKitchenService.headChefPeer`): they pick the song there,
     * whoever hosts the shift. `null` everywhere else.
     */
    readonly cafeHeadChef?: () => string | null;
    /** Say our pick in presence (`PeerPresence.cs`). */
    readonly publish: (pick: string) => void;
    readonly music: RadioMusic;
    /** This save's earned records — the lobby list's last rows. */
    readonly earnedRecords: () => readonly string[];
}

/** What the song list and the test API read. */
export interface CafeSongSnapshot {
    readonly headChef: string;
    readonly isHeadChef: boolean;
    /** The head chef's pick between services ('' = the café's own song). */
    readonly pick: string;
    readonly rows: readonly SongRow[];
    readonly chosen: number;
}

/**
 * The café's song, frame by frame (`cafe-song.ts` holds the rules; this
 * holds the state between frames).
 *
 * - **Who picks**: the kitchen's host while a service runs, `lobbyHeadChef`
 *   otherwise. In the Zosma café's crew kitchen, the café's head chef.
 * - **What the room plays between services** (`lobbyTrack`): the head
 *   chef's pick, crossfaded in when it changes, and what the radio hands
 *   the room back to after a service. During a service the radio layer
 *   plays, and reads `servicePick` where the run has no dial.
 * - **What we say** (`publish`): the pick we hear, so a new head chef
 *   carries the room's song on. Sent only when it changes.
 * - **A run that starts on "the day's own song"** after a pick between
 *   services is tuned to it by the head chef, once (`carriedDialStop`).
 */
export class CafeSongDirector {
    /** Our own pick, which counts while we are the head chef. */
    private ownPick = '';
    private published: string | null = null;
    /** The head chef's pick as last seen (null before the first frame). */
    private seenPick: string | null = null;
    /** The pick a service started under, until its dial has been tuned to it (or could not be). */
    private carry: string | null = null;

    constructor(private readonly deps: CafeSongDirectorDeps) {}

    /** Who picks the song now. */
    headChef(): string {
        const kitchen = this.deps.kitchen();
        // Never over a run's dial: its stop is a host input, and only the host has one.
        const cafes = kitchen?.state.radio ? null : (this.deps.cafeHeadChef?.() ?? null);
        if (cafes !== null) return cafes;
        if (kitchen && kitchen.hostId !== '') return kitchen.hostId;
        return lobbyHeadChef(this.deps.selfId(), this.deps.peersHere());
    }

    isHeadChef(): boolean {
        return this.headChef() === this.deps.selfId();
    }

    /** The head chef's pick between services, or in a service with no dial. */
    pick(): string {
        return headChefPick(this.headChef(), this.deps.selfId(), this.ownPick, this.deps.peersHere());
    }

    /** What the room plays between services. */
    lobbyTrack(): string {
        return lobbyTrack(this.pick());
    }

    /** What a service with no dial plays instead of day 1's track ('' for that track). */
    servicePick(): string {
        return this.pick();
    }

    /** The list as it stands: a run's dial, or the shelf. */
    rows(): SongRow[] {
        const radio = this.deps.kitchen()?.state.radio;
        return radio ? dialRows(radio) : shelfRows(this.deps.earnedRecords());
    }

    snapshot(): CafeSongSnapshot {
        const rows = this.rows();
        const radio = this.deps.kitchen()?.state.radio;
        const pick = this.pick();
        return {
            headChef: this.headChef(),
            isHeadChef: this.isHeadChef(),
            pick,
            rows,
            chosen: chosenRow(rows, radio, pick),
        };
    }

    /**
     * The head chef asks for a song: a run's dial stop through the host
     * input every client applies, otherwise our own pick, which presence
     * carries. False for anyone else: only the head chef changes the song.
     */
    choose(choice: SongChoice): boolean {
        if (!this.isHeadChef()) return false;
        const kitchen = this.deps.kitchen();
        if (choice.kind === 'dial') {
            if (!kitchen?.state.radio) return false;
            this.carry = null;
            return kitchen.host({ kind: 'radio', at: choice.at });
        }
        if (kitchen?.state.radio) return false;
        this.ownPick = choice.track;
        this.update();
        return true;
    }

    /**
     * A service is about to begin (call it before the scene holds the new
     * link): remember the pick the room had, which its dial may take.
     */
    serviceStarting(): void {
        this.carry = this.pick();
    }

    /** Once a frame. */
    update(): void {
        const kitchen = this.deps.kitchen();
        if (kitchen) this.carryInto(kitchen);
        // What we hear as a pick is what we say, and what we would carry on
        // as head chef. Only a head chef between dials keeps its own.
        const radio = kitchen?.state.radio;
        const heard = radio ? dialPick(radio) : this.pick();
        if (radio || !this.isHeadChef()) this.ownPick = heard;
        if (heard !== this.published) {
            this.published = heard;
            this.deps.publish(heard);
        }
        if (kitchen) this.seenPick = this.pick();
        else this.followLobby();
    }

    /** Leaving the café: say nothing any more. */
    destroy(): void {
        if (this.published !== '') this.deps.publish('');
        this.published = '';
    }

    /**
     * Between services, crossfade to the head chef's pick when it CHANGES —
     * a pick is somebody choosing a song, so it plays at once, even over the
     * results sting. Only a change: what a service left behind is the
     * radio's hand-back to play once its sting has run (`lobbyTrack`), and a
     * story cue the café plays is never talked over every frame.
     */
    private followLobby(): void {
        const pick = this.pick();
        if (pick === this.seenPick) return;
        const first = this.seenPick === null;
        this.seenPick = pick;
        const want = lobbyTrack(pick);
        // Walking in: the map already plays the café's own theme.
        if (first && want === RESTAURANT_LOBBY_BGM) return;
        if (this.deps.music.current() === want) return;
        void this.deps.music.play(want, {
            crossfadeMs: RESTAURANT_RADIO_CROSSFADE_MS,
            fadeInMs: RESTAURANT_RADIO_CROSSFADE_MS,
        });
    }

    private carryInto(kitchen: CafeSongKitchen): void {
        const carry = this.carry;
        if (carry === null) return;
        const radio = kitchen.state.radio;
        // No dial (a one-day service): the pick plays there anyway (`servicePick`).
        if (!radio) {
            this.carry = null;
            return;
        }
        // A watcher's link names its host with the first snapshot.
        if (kitchen.hostId === '') return;
        this.carry = null;
        if (kitchen.hostId !== this.deps.selfId()) return;
        const stop = carriedDialStop(radio, carry);
        if (stop !== null) kitchen.host({ kind: 'radio', at: stop });
    }
}
