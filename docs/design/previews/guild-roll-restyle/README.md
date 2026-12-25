# The Guild Roll's look

Doc 87 §6.6, for the owner (2026-12-25): "Make the guild roll look nicer.
Aligned columns, use portraits or icons. More color and having more character
is important." Every name is made up, and so are the server's answers.

| What | Picture |
|---|---|
| Members, as the leader, on a computer | [picture](desktop-members-leader.png) |
| Members, as the leader, on a phone upright | [picture](phone-upright-members-leader.png) |
| Members, as the leader, on a phone sideways | [picture](phone-sideways-members-leader.png) |
| Members, as a plain member, on a computer | [picture](desktop-as-member-members.png) |
| Another Guild's card, on a computer | [picture](desktop-card.png) |
| The player's own Guild's card, on a phone upright | [picture](phone-upright-card.png) |
| The list of Guilds | [picture](desktop-roll.png) |
| The leader's Edit page, at "Anyone can join without asking" | [picture](desktop-edit.png) |

Sol has no look on the server, so the Guild's emblem stands in for a portrait.

`node scripts/capture-guild-roll-restyle.cjs` takes these again, over a built
e2e app; `--lang es` or `--lang ja` takes them in that language.
