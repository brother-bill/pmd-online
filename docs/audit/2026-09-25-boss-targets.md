# Boss targeting

The reported tunneling exposed a real selection bug. The candidate loop kept
replacing its nearest candidate with later coordinate-scanned hostiles. The
fix keeps the nearest living visible hostile by Chebyshev distance, for bosses
and ordinary enemies alike. Wall-phased bodies are excluded during selection
so another valid target can be chosen.

Selection is recomputed every turn. Host players and remote peer mirrors use
the same rule. Equal-distance ties retain deterministic scan order; a player
who remains nearest can continue drawing attacks. There is no MMO threat table,
damage-based provocation or automatic boss rotation. Taunt restricts status
moves. Existing decoy overrides and ally IQ priorities remain in force.
Downed, disconnected and stairs-waiting peers lose their collision mirrors and
therefore cannot remain targets. Temporarily blocked visible targets may still
be attacked at range, so path blockage alone does not cause target thrashing.

Operator validation on the combined Phaser 4/cutscene baseline: 7,559 unit
tests, unchanged combat goldens, all 63 Chromium browser tests, ESLint,
25 custom rules and app/spec/editor typechecks passed. Multiplayer targeting
is exercised through host/peer-mirror regression cases; no additional live
multi-player aggro-balancing playtest is claimed.
