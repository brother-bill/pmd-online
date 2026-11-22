# Sudowoodo Wares: the day's stock heading (#4598)

Shot on 2026-11-22 (a Sunday), from the e2e build, by
`node scripts/capture-wares-counter.cjs` (see its header for how to rerun
it). The stock is stubbed with `page.route`, the way api-time builds it
(`waresStockResponseFor` from `@singularity/pmd-contracts`). The assets come
from the live CDN. The player's zone is America/New_York, so the time line
reads the 02:00 New York rollover as "Mon 2:00 AM".

| State | 2560×1440 | 390×844 |
|---|---|---|
| An ordinary day: the weekday set and when the stock changes | [ordinary-2560x1440.png](ordinary-2560x1440.png) | [ordinary-390x844.png](ordinary-390x844.png) |
| A seasonal day (Halloween's line and rows on today's stock, the e2e stub's `season` option) | [seasonal-2560x1440.png](seasonal-2560x1440.png) | [seasonal-390x844.png](seasonal-390x844.png) |
| The same day, the witch hat chosen: the Buy panel's sub line says "Seasonal: Halloween" | [seasonal-row-2560x1440.png](seasonal-row-2560x1440.png) | [seasonal-row-390x844.png](seasonal-row-390x844.png) |
| The closed counter (the Wares routes answer 503): none of the three lines | [closed-2560x1440.png](closed-2560x1440.png) | [closed-390x844.png](closed-390x844.png) |

What to look at:

- The three lines sit under the title, in one wrapping row, above the purse:
  gold for the weekday set, green for the season, blue for the time. On a
  desktop they take one line. On the phone the seasonal day still fits on one.
- The closed counter's header is the title, the purse and the tabs, as
  before.
- The seasonal row's cell label (not visible; a screen reader hears it) and
  the Buy panel's sub line both say which season the ware belongs to.
