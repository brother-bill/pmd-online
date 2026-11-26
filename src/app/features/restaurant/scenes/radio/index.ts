import type Phaser from 'phaser';
import { BALANCE } from '../../../../shared/config/balance.config';
import {
    RESTAURANT_LOBBY_BGM,
    RESTAURANT_RADIO_CROSSFADE_MS,
    RESTAURANT_RESULTS_STING,
    RESTAURANT_RESULTS_STING_SECONDS,
} from '../../../../shared/config/music-registry';
import { cellChebyshev } from '../../lib/kitchen/kitchen-grid';
import type { KitchenGrid } from '../../lib/kitchen/kitchen-grid';
import { chefCell, gridOf } from '../../lib/kitchen/kitchen-machine';
import type { KitchenState } from '../../lib/kitchen/kitchen-machine';
import type { PlayOptions } from '../../../../core/services/music/music.service';
import { DISTRICT_DEPTHS, districtActorDepth } from '../../../../core/scenes/district-kit/district-plumbing';
import type { KitchenLayer, KitchenLayerContext } from '../kitchen-layers';
import { ROOM_CELL_PX } from '../restaurant-map';
import { CAFE_ATLAS } from '../../config/restaurant/cafe-furniture';
import { RESTAURANT_LOST_STING, RESTAURANT_LOST_STING_SECONDS, isRadioTrack, radioTitleKey, radioTrack } from './radio-track';

export {
    RESTAURANT_LOST_STING,
    dayTrack,
    isRadioTrack,
    lobbyTrack,
    radioTitleKey,
    radioTrack,
    runPlaylist,
} from './radio-track';

/**
 * The RADIO layer (doc 45 §16.1, R12): the set on the dining side and the
 * room's music.
 *
 * - **The music is state.** Each frame the layer asks `radioTrack(state)`
 *   what should be playing and, when that changes, crossfades to it on the
 *   one `MusicService` — so the volume is the player's own music setting and
 *   nothing here keeps a second level. Turning the dial is an ordinary `ia`
 *   on the radio's cell, which R4's station input already sends; this layer
 *   only listens.
 * - **The set** is drawn from primitives: a box, a speaker, a dial whose
 *   pointer sits where `state.radio.at` does, and two notes that bob (still
 *   under reduced motion). It follows the radio's cell, so a layout commit
 *   in planning moves it.
 * - **The label** — the playing track's title in small crisp text — shows
 *   while the local chef stands within reach of the set.
 */

/** The slice of `MusicService` the radio drives — structural, so a spec can hand in a fake. */
export interface RadioMusic {
    play(track: string, opts?: PlayOptions): Promise<unknown>;
    current(): string | null;
}

/**
 * The head chef's song as the radio needs it (`CafeSongDirector`): what the
 * room goes back to after a service, and the pick a service with no dial
 * plays. The defaults are the café's own theme and no pick.
 */
export interface RadioSongs {
    lobbyTrack(): string;
    servicePick(): string;
}

const NO_SONGS: RadioSongs = {
    lobbyTrack: () => RESTAURANT_LOBBY_BGM,
    servicePick: () => '',
};

/** The results stings, and how long each runs before the room's music may come back. */
const STING_SECONDS: Readonly<Record<string, number>> = {
    [RESTAURANT_RESULTS_STING]: RESTAURANT_RESULTS_STING_SECONDS,
    [RESTAURANT_LOST_STING]: RESTAURANT_LOST_STING_SECONDS,
};

const BOX_FILL = 0x8d5a3b;
const BOX_EDGE = 0x5b3620;
const GRILLE = 0x3a2416;
const DIAL = 0xf2d58a;
const NOTE = 0xffd54f;
/** How far a note bobs, world px, and how long one bob takes. */
const NOTE_BOB_PX = 1.5;
const NOTE_BOB_MS = 900;
/** How far up the café art's radio set (on its counter) stands over the drawn box's place. */
const RADIO_SET_LIFT = 7;

export function createRadioLayer(context: KitchenLayerContext, music: RadioMusic, songs: RadioSongs = NO_SONGS): KitchenLayer {
    return new RadioLayer(context, music, songs);
}

class RadioLayer implements KitchenLayer {
    private readonly scene: Phaser.Scene;
    private readonly box: Phaser.GameObjects.Graphics;
    private readonly dial: Phaser.GameObjects.Graphics;
    private readonly notes: Phaser.GameObjects.Graphics[];
    private readonly label: Phaser.GameObjects.Text;
    /** The radio's cell as last drawn (-1: this layout has none). */
    private cell = -1;
    private grid?: KitchenGrid;
    private dialAt = -1;
    private playing?: string;
    private labelFor?: string;
    private lastPhase?: KitchenState['phase'];
    private destroyed = false;

    constructor(
        private readonly context: KitchenLayerContext,
        private readonly music: RadioMusic,
        private readonly songs: RadioSongs,
    ) {
        this.scene = context.scene;
        this.box = this.scene.add.graphics();
        this.dial = this.scene.add.graphics();
        this.notes = [0, 1].map(() => this.drawNote(this.scene.add.graphics()));
        this.label = context
            .text(0, 0, '', 8, { color: '#ffd54f' })
            .setOrigin(0.5, 1)
            .setDepth(DISTRICT_DEPTHS.ghostLabel)
            .setVisible(false);
        this.setVisible(false);
    }

    render(state: KitchenState, _prev: KitchenState, _alpha: number): void {
        if (this.destroyed) return;
        this.lastPhase = state.phase;
        this.playTrack(radioTrack(state, this.songs.servicePick()));

        const grid = gridOf(state);
        if (grid !== this.grid) {
            this.grid = grid;
            this.place(grid.stations.find(station => station.kind === 'radio')?.c ?? -1, grid.w);
        }
        if (this.cell < 0) return;
        this.drawDial(state);
        this.bobNotes();
        this.showLabel(state, grid);
    }

    destroy(): void {
        if (this.destroyed) return;
        this.destroyed = true;
        this.box.destroy();
        this.dial.destroy();
        for (const note of this.notes) note.destroy();
        this.label.destroy();
        this.handBack();
    }

    // ─── music ───

    private playTrack(track: string): void {
        if (track === this.playing) return;
        this.playing = track;
        const sting = STING_SECONDS[track] !== undefined;
        // One MusicService channel: the sting crossfades the day's track out,
        // which is the radio ducked for as long as it plays.
        void this.music.play(track, {
            crossfadeMs: RESTAURANT_RADIO_CROSSFADE_MS,
            fadeInMs: RESTAURANT_RADIO_CROSSFADE_MS,
            loop: !sting,
        });
        // The lost jingle is three seconds, not a song: once it has run, the
        // room's own music fades back in under the results rather than
        // leaving a lost day in silence.
        if (track === RESTAURANT_LOST_STING) this.afterSting(track);
    }

    /** The room's song between services (the head chef's pick, or the café's theme), unless it is already on. */
    private lobby(): void {
        const track = this.songs.lobbyTrack();
        if (this.music.current() !== track) {
            void this.music.play(track, {
                crossfadeMs: RESTAURANT_RADIO_CROSSFADE_MS,
                fadeInMs: RESTAURANT_RADIO_CROSSFADE_MS,
            });
        }
    }

    /**
     * The lobby theme once `sting` has run — on the scene's own clock, so it
     * is cleared with the scene, and whatever replaced the sting meanwhile
     * (a new service, the planning radio) keeps the room.
     */
    private afterSting(sting: string): void {
        this.scene.time.delayedCall(STING_SECONDS[sting] * 1000, () => {
            if (this.music.current() === sting) this.lobby();
        });
    }

    /**
     * The service is over and the room is the café's again. A scene that is
     * shutting down plays nothing — whatever it hands over to plays its own.
     * Otherwise the lobby theme comes back: straight away, or once the
     * results sting has run, if the service ended on it.
     */
    private handBack(): void {
        if (!this.scene.scene.isActive()) return;
        const ended = this.lastPhase === 'ended' || this.lastPhase === 'over';
        const sting = this.playing !== undefined && STING_SECONDS[this.playing] !== undefined ? this.playing : undefined;
        if (!ended || !sting) {
            this.lobby();
            return;
        }
        // The lost sting scheduled its own hand-back when it started.
        if (sting !== RESTAURANT_LOST_STING) this.afterSting(sting);
    }

    // ─── the set ───

    private setVisible(visible: boolean): void {
        this.box.setVisible(visible);
        this.dial.setVisible(visible);
        for (const note of this.notes) note.setVisible(visible);
        if (!visible) this.label.setVisible(false);
    }

    /** Move the set to `cell`, or hide it when the layout has no radio. */
    private place(cell: number, w: number): void {
        if (cell === this.cell) return;
        this.cell = cell;
        this.dialAt = -1;
        if (cell < 0) {
            this.setVisible(false);
            return;
        }
        const x = (cell % w) * ROOM_CELL_PX;
        const y = Math.floor(cell / w) * ROOM_CELL_PX;
        // Sorted by its foot like any body in the room, so a chef standing
        // below the set is drawn over it and one above it behind it.
        const depth = districtActorDepth(y + ROOM_CELL_PX);
        this.box.setPosition(x, y).setDepth(depth);
        this.dial.setPosition(x, y).setDepth(depth + 0.01);
        for (const note of this.notes) note.setDepth(DISTRICT_DEPTHS.ghostLabel - 1);
        this.label.setPosition(x + ROOM_CELL_PX / 2, y - 7 - this.lift());
        this.drawBox();
        this.setVisible(true);
    }

    /**
     * The room draws the radio's own cabinet from the café atlas
     * (`station_radio`: the set on a counter, its top 4 px over the cell),
     * so then only the dial, the notes and the title are this layer's —
     * lifted onto the set. Without the atlas the box is drawn here.
     */
    private lift(): number {
        return this.scene.textures.exists(CAFE_ATLAS.key) ? RADIO_SET_LIFT : 0;
    }

    private drawBox(): void {
        const g = this.box.clear();
        if (this.lift() > 0) return;
        g.fillStyle(BOX_FILL, 1).fillRoundedRect(2, 4, 12, 10, 2);
        g.lineStyle(1, BOX_EDGE, 1).strokeRoundedRect(2.5, 4.5, 11, 9, 2);
        // The §4.5 highlight edge, as every counter carries.
        g.fillStyle(0xffffff, 0.2).fillRect(4, 5, 8, 1);
        // Speaker grille on the left, the aerial off the top right.
        g.fillStyle(GRILLE, 1).fillCircle(6, 9.5, 2.5);
        g.lineStyle(1, BOX_EDGE, 1).lineBetween(11, 4, 13, 1);
    }

    /** The dial's pointer turns with `state.radio.at` — the station a chef can see from across the room. */
    private drawDial(state: KitchenState): void {
        const radio = state.radio;
        const at = radio ? radio.at : 0;
        if (at === this.dialAt) return;
        this.dialAt = at;
        const stops = radio ? radio.playlist.length + 1 : 1;
        const angle = -Math.PI / 2 + (at / stops) * Math.PI * 2;
        const cx = this.lift() > 0 ? 12 : 11;
        const cy = 9.5 - this.lift();
        const g = this.dial.clear();
        g.fillStyle(DIAL, 1).fillCircle(cx, cy, 2);
        g.lineStyle(1, GRILLE, 1).lineBetween(cx, cy, cx + Math.cos(angle) * 2, cy + Math.sin(angle) * 2);
    }

    private drawNote(g: Phaser.GameObjects.Graphics): Phaser.GameObjects.Graphics {
        // An eighth note: head, stem, flag.
        g.fillStyle(NOTE, 1).fillEllipse(0, 0, 3, 2.2);
        g.lineStyle(1, NOTE, 1).lineBetween(1.2, 0, 1.2, -4.5);
        g.lineBetween(1.2, -4.5, 2.8, -3.2);
        return g;
    }

    /** Two notes over the set, bobbing out of step; held still under reduced motion. */
    private bobNotes(): void {
        const w = this.grid?.w ?? 1;
        const x = (this.cell % w) * ROOM_CELL_PX;
        const y = Math.floor(this.cell / w) * ROOM_CELL_PX;
        const t = this.context.reducedMotion ? 0 : this.scene.time.now / NOTE_BOB_MS;
        this.notes.forEach((note, i) => {
            const phase = t * Math.PI * 2 + i * Math.PI;
            note.setPosition(x + 5 + i * 6, y + 2 - this.lift() - i * 2 + Math.sin(phase) * NOTE_BOB_PX);
        });
    }

    /** The title, while the local chef could reach the dial (the machine's own reach). */
    private showLabel(state: KitchenState, grid: KitchenGrid): void {
        const chef = state.chefs[this.context.self];
        const near =
            !!chef && cellChebyshev(grid, chefCell(grid, chef), this.cell) <= BALANCE.restaurant.reachCells;
        const pick = this.songs.servicePick();
        const today = state.radio ? state.radio.at === 0 : pick === '' || !isRadioTrack(pick);
        // What the room is actually playing: past the lost sting that is the
        // lobby theme, while `playing` still names the sting the state asked for.
        const playing = this.music.current() ?? this.playing;
        const wanted = `${playing}|${today}`;
        if (near && playing && this.labelFor !== wanted) {
            this.labelFor = wanted;
            const title = this.context.storyText(radioTitleKey(playing));
            this.label.setText(
                this.context.storyText(
                    today ? 'story.restaurant.radio.today' : 'story.restaurant.radio.nowPlaying',
                    { title },
                ),
            );
        }
        if (this.label.visible !== near) this.label.setVisible(near);
    }
}
