/**
 * What each IQ skill does, in this project's own words (audit action 13,
 * epic 74), keyed by skill name (`IQ_SKILL_ROWS` in pmd-iq-data.generated.ts,
 * and `OWN_IQ_SKILL_ROWS` in pmd-iq.ts).
 *
 * Hand-written, not generated: the IQ data generator emits names, thresholds
 * and groups only, which are facts. Each line describes THIS game's rule, the
 * one `features/dungeon/lib/turn-system/iq-skills.ts` applies, so a change
 * to a skill's numbers there is a change to its line here.
 */
export const IQ_SKILL_EFFECTS: Readonly<Record<string, string>> = {
    'Item Gatherer': 'As an ally, it picks up the items and money it steps on for the team.',
    Escapist:
        'At a quarter of its HP or less, it backs away from every foe it can see. If it is cornered it still fights.',
    'Course Checker': 'As an ally, it only uses a move that can reach its target.',
    'Item Catcher':
        'It catches items thrown its way and puts them in the bag, even ones that would go off on it.',
    'Item Master':
        'As an ally, it uses its held item when it needs it, and a held Reviver Seed revives it on the spot.',
    'Exclusive Move-User': 'As an ally, it picks a real move over the regular attack.',
    'Dedicated Traveler': 'As an ally, it catches up with the leader before it starts a fight.',
    'Efficiency Expert': 'As an ally, it goes after the foe with the least HP first.',
    'Status Checker':
        'As an ally, it will not use a status move on a foe that already has that condition.',
    Cheerleader: 'Teammates standing next to it get their Attack and Special Attack raised.',
    Nontraitor: 'Even when confused, it never strikes its own teammates.',
    'Acute Sniffer': 'On arriving on a floor, it tells you how many items are lying around.',
    'PP Saver': 'Now and then (8% of the time) a move it uses costs no PP.',
    Bodyguard: 'It steps in and takes a hit meant for a badly hurt teammate beside it.',
    'Self-Curer': 'Its bad status conditions wear off faster.',
    'Brick Tough': 'Its maximum HP goes up by 10.',
    'Type-Advantage Master': 'Its super-effective hits are more likely to be critical hits.',
    'Weak-Type Picker': "As an ally, it strongly favors the moves that hit a foe's weakness.",
    'Power Pitcher': 'Items it throws do more damage.',
    Survivalist:
        'When it leads, the Belly holds 10% more. Half the time it shrugs off what spoiled food would do to it.',
    'Coin Watcher': 'It picks up 20% more money.',
    Nonsleeper: 'Nothing can put it to sleep.',
    'Gap Prober': 'Items it throws and moves that hit in a line fly past teammates to reach the foe behind them.',
    'Wise Healer': 'Healing moves and HP-restoring items heal it 15% more.',
    'Wary Fighter': 'After it misses, it steps back one tile.',
    Concentrator: 'Its attacks land more often, but it is also easier to hit.',
    'Deep Breather': 'On arriving on a floor, one of its moves that is short on PP gets 1 PP back.',
    'Practice Swinger': 'After it misses, its Attack and Special Attack go up for its next turn.',
    'Exp. Go-Getter': 'As an ally, it goes after the strongest foe first, for the most experience.',
    Aggressor: 'Its Attack and Special Attack go up, and its Defense and Special Defense go down.',
    Defender: 'Its Defense and Special Defense go up, and its Attack and Special Attack go down.',
    'Trap Avoider': 'As an ally, it walks around trap tiles.',
    'Energy Saver': "When it leads, the team's Belly empties more slowly.",
    'Sharp Shooter': 'It lands critical hits more often.',
    'Hit-and-Runner': "A third of the time, its attack sets off none of the foe's counterattacks.",
    'Counter Basher':
        'When a physical attack hits it, there is a small chance it sends all that damage back.',
    'Quick Healer': 'It recovers HP on its own twice as fast.',
    'Lava Evader': 'As an ally, it walks around lava.',
    Multitalent: 'Every one of its moves gets 5 more maximum PP.',
    'Exp. Elite': 'It earns 10% more experience.',
    'Counter Hitter':
        'When a physical attack hits it, there is a small chance it sends a quarter of that damage back.',
    'Erratic Player':
        'Type matchups swing harder both ways: strong hits get stronger and weak hits weaker. A hit that is close to neutral stays neutral.',
    Haggler: 'When it leads, the Kecleon shops buy and sell at 20% better prices.',
    'Clutch Performer': 'At a quarter of its HP or less, it becomes much harder to hit.',
    Collector: 'A foe it knocks out sometimes leaves a box behind.',
    'All-Terrain Hiker': 'It can cross water and lava.',
    'Trap Buster': 'A third of the time, it smashes a trap it sets off before the trap can work.',
    'Critical Dodger': 'Critical hits never land on it.',
    'Stair Sensor':
        'On arriving on a floor, the team knows where the stairs are, whether or not it leads.',
    'Sure-Hit Attacker': 'Its regular attacks never miss.',
    'Extra Striker': 'A third of the time, it gets a second regular attack in the same turn.',
    'Quick Dodger': 'Attacks aimed at it miss a little more often.',
    'Fast Friend': 'When it leads, foes are a little more willing to join the team.',
    Intimidator: "A third of the time, it stops a foe's close-range attack cold.",
    'No-Charger': 'Moves that need a turn to charge go off at once, for 1 extra PP.',
    'Map Surveyor':
        'On arriving on a floor, the team knows the whole layout, whether or not it leads.',
    'Trap Seer': 'A hidden trap it steps on is revealed instead of going off.',
    'Quick Striker': 'It always gets two regular attacks in one turn.',
    'House Avoider': 'As an ally, it keeps out of a Monster House that has not sprung yet.',
    'Pierce Hurler': 'Items it throws fly through everything in their path.',
    'Nature Gifter':
        'When it leads, a helpful berry or seed it eats also works on every ally on the floor that needs it.',
    'Time Tripper':
        'It moves one speed level faster on every floor of a run. The stairs and a Wonder Tile never take it away.',
    'Absolute Mover': 'It can break through walls.',
    'Berry Booster':
        'The first berry it eats on a floor also raises its Attack, Defense, Special Attack and Special Defense until it leaves the floor.',
    'Giant Toppler': 'Its attacks do 20% more damage to a foe of a stronger species than its own.',
    'Nimble Stepper': 'While a foe of a stronger species is near, it can take one extra step each turn before it acts.',
    'Big-Hit Softener':
        'No single hit takes more than half of its maximum HP. One-hit knockout moves still knock it out.',
    'Sly Dodger': 'Foes of a stronger species than its own miss it more often.',
};
