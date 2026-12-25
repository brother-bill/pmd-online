# When each guildmate was last online

Doc 102 §4: the member list on the player's own Guild's card, with when each
member was last online beside the team name. Every name is made up, and so are
the server's answers.

| Screen | The leader, with buttons | A member |
|---|---|---|
| Desktop, 1440×810 | [picture](desktop-leader.png) | [picture](desktop-member.png) |
| Phone upright, 390×844 | [picture](phone-upright-leader.png) | [picture](phone-upright-member.png) |

`node scripts/capture-guild-last-online.cjs` takes these again, over a built
e2e app; `--lang es` or `--lang ja` takes them in that language.
