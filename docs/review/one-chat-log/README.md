# One chat log everywhere (owner 2026-11-06)

Two clients in one real P2P party, captured from the e2e build (`pnpm run
e2e:build`, served by `e2e:serve`). The two browser contexts share one
Chromium. Signalling went through `e2e/helpers/nostr-relay.ts` and the
WebRTC link through a loopback TURN relay (`e2e/helpers/turn-server.ts`),
the same setup `dojo-seal.spec.ts` uses. `/api` answered 503, so the
"Can't reach the game servers" banner in every frame comes from the capture
setup, not from this change.

- Client A, "Team Ember": desktop, 1280×720.
- Client B, "Team Sprout": phone, 390×844 at DPR 2, touch emulated.

| File | What it shows |
|---|---|
| `hub-desktop.png` | Square, A at rest: the HUD-family panel bottom-left in the dock, both lines, an unread count on the footer |
| `hub-desktop-composing.png` | Square, A composing (T): the same panel grown in place, a gold focus ring on the field, help line and close button |
| `hub-phone.png` | Square, B: the touch corner under the canvas strip, folded to the newest line (the phone's default fold) |
| `dungeon-desktop.png` | Tiny Woods B1F, A: the same panel beside the bottom bar, scrolled to the newest chat lines |
| `dungeon-phone.png` | Tiny Woods B1F, B: the same panel, named LOG on a floor |

Read from the DOM on both clients, the transcript on the floor was:

```
Team Ember  hello from the square     (said in the square)
Team Sprout hi! meet at the gate      (said in the square)
Tiny Woods, B1F                       (the floor's log line)
Team Ember  made it to the floor
Team Sprout same, stairs soon
Team Ember  Wait!                     (Quick Chat, sent on the floor)
```
