import { Injectable, computed, effect, inject, linkedSignal, signal, untracked } from '@angular/core';

import { BALANCE } from '../../../shared/config/balance.config';
import { visibleTownPeers } from '../../multiplayer/lib/town-peers';
import { ChatService } from '../../multiplayer/services/chat.service';
import { PartySessionService } from '../../multiplayer/services/party-session.service';
import { EMPTY_WATCH, nextPutAway, watchPier, type PierAngler, type PierPeer, type PierWatch } from '../lib/pier/pier-anglers';
import { placeAnglers } from '../lib/pier/pier-places';
import { PondOverlayService } from './pond-overlay.service';

interface PierState {
    readonly watch: PierWatch;
    readonly armsUp: boolean;
}

const EMPTY_PIER: PierState = { watch: EMPTY_WATCH, armsUp: false };

/**
 * The shared pier (doc 108): everyone else who is fishing at Whiscash Pond,
 * the place each stands at on this screen, and what they hold up. The lake's
 * anglers, their names, the "Fishing now" panel and the Cheer button all
 * read this, so they cannot disagree. The rules are `lib/pier/`; this is
 * their clock and their memory.
 *
 * Empty while `BALANCE.sharedPier` is off or the lake is closed, and a new
 * visit starts from nothing. The people come from `visibleTownPeers`, so a
 * mute takes a stranger away at once. Its one timer, which puts a held catch
 * away, runs only while somebody holds one up.
 */
@Injectable({ providedIn: 'root' })
export class PierService {
    private readonly pond = inject(PondOverlayService);
    private readonly session = inject(PartySessionService);
    private readonly chat = inject(ChatService);

    /** Everybody this player may see at the Landing; null with no pier to stand on. */
    private readonly visible = computed<readonly PierPeer[] | null>(() => {
        if (!this.pond.isOpen() || !BALANCE.sharedPier) return null;
        this.session.townPeersKey();
        this.chat.mutesKey();
        return untracked(() => visibleTownPeers(this.session, 'south', name => this.chat.isMuted(name)));
    });

    /** Stepped when a held catch is due to come down. */
    private readonly beat = signal(0);

    private readonly state = linkedSignal<{ visible: readonly PierPeer[] | null; beat: number }, PierState>({
        source: () => ({ visible: this.visible(), beat: this.beat() }),
        computation: ({ visible }, previous) => {
            if (!visible) return EMPTY_PIER;
            const before = previous?.value ?? EMPTY_PIER;
            const watch = watchPier(before.watch, visible, id => this.session.isPartyPeer(id), performance.now());
            const anglers = placeAnglers(watch.anglers, watch.casts);
            return { watch: { ...watch, anglers }, armsUp: before.armsUp || anglers.length > 0 };
        },
    });

    /** The others on the pier, longest here first. An angler nothing changed about is the same object, and so is the list. */
    readonly anglers = computed<readonly PierAngler[]>(() => this.state().watch.anglers, {
        equal: (a, b) => a.length === b.length && a.every((angler, i) => angler === b[i]),
    });

    /** How many others are fishing, drawn or not. You are not counted. */
    readonly count = computed(() => this.anglers().length);

    /** The pier's two arms: up from the first other angler until you leave the lake. */
    readonly armsUp = computed(() => this.state().armsUp);

    /**
     * The last rare, very rare or shiny catch somebody landed, a new object
     * for each; its `at` is on `performance.now()`. Null before one, and once
     * its angler has left or been muted.
     */
    readonly rareCatch = computed(() => this.state().watch.rare);

    constructor() {
        // Reading the state here also keeps it watching while nothing draws
        // it: a phase nobody read would be a catch or a cast missed.
        effect(onCleanup => {
            const at = nextPutAway(this.state().watch.anglers);
            if (at === null) return;
            const timer = setTimeout(() => this.beat.update(n => n + 1), Math.max(0, Math.ceil(at - performance.now())));
            onCleanup(() => clearTimeout(timer));
        });
    }
}
