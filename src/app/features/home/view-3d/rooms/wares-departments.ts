/**
 * Sudowoodo's departments: what a piece is, for a buyer looking for one.
 * The packs sell over six thousand pieces of twelve hundred kinds, so the
 * shop asks what is looked for before it lists any. Free of three.js.
 */

/** In the order the shop lists them. */
export const WARES_DEPARTMENTS = [
    'seats', 'beds', 'tables', 'storage', 'lights', 'walls', 'floors', 'plants', 'kitchen', 'food', 'bath', 'electronics', 'books', 'play', 'clothes', 'pets', 'work',
] as const;
export type WaresDepartment = (typeof WARES_DEPARTMENTS)[number];

/** The first that knows a word of the piece's name has it: a neon flower is a light, a cat's bed is the cat's. */
const WORDS: readonly (readonly [WaresDepartment, RegExp])[] = [
    ['play', /^toy (?!pillow|lamp)/],
    ['kitchen', /\bcutting board\b/], ['bath', /\biron/], ['food', /\bice cream\b(?!.*stand)|\b(food|supermarket) package\b/], ['walls', /\b(doors?|wndow)\b/],
    ['pets', /\b(pets?|cat (tree|food|litter|canned|meal)|dog (food|canned|meal)|feeder|drinking bowl|dog|cat|(little )?duck|duck coop|chicken|pig|rabbit|bird|birdhouse|carrier)\b(?!.*\b(painting|toy|sign|leg|meat|pillow)\b)/],
    ['lights', /\b(lamps?|lights?|lantern|fireplace|candles?|candlle|neon|spotlight|soft box)\b(?!.*\b(switch|holder)\b)/],
    ['play', /\b(toys?|balls?|puzzle|game|gamepad|cube|cubes|play|ping pong|racket|skateboard|skate|scooter|dumbbell|barbell|kettlebell|weight|bumper|yoga|fitness|foam|treadmill|bike|bicycle|gymnastic|hoop|skittle|volleyball|basketball|jumping rope|roller|arcade|figure|figurine|robot|monster|block|balloons?|guitar|piano|ukelele|synthesizer|microphone|easel|paint(s|brush| bucket| palette)?|oil paint|palette|canva|building|sports?|gym|medal|trophy|tent|abacus|rubiks|pull up bar|monkey bars|horizontal bar|chumbal|whistle|baton|mystery box)\b(?!.*\b(sign|painting|poster|shelf|box|pillow|holder|lamp|mat)\b)/],
    ['beds', /\b(bed|bunk|pillows?|cushion|blanket|linen)\b/],
    ['seats', /\b(couch|sofa|armchair|chair|ottoman|poufs?|puff|stool|bean ?bag|baen bag|bench|lounger|wheelchair)\b/],
    ['plants', /\b(v?plants?|flowers?|cactus|trees?|ivy|liana|vases?|bush|grass|rose|seedlings?|sprout|bonsai|hedge|planter|garden|scarecrow|stone|stones|log|fence|umbrella)\b(?!.*\b(sign|painting|pillow|carpet)\b)/],
    ['walls', /\b(paintings?|posters?|photos?|photoframe|pictures?|mirror|clo?ck|cllock|signs?|signboard|flags?|bunting|wall|curtains?|blinds?|notes?|notice|calendar|board|boards|moodboard|pegboard|chalkboard|blackboard|drawings?|decor|decorations?|decorative|star|moon|sun|cloud|planet|monster|ribbon|letter|logo|menu|label|number|numbers|wanted|partition|divider|ventilator|air condition\w*|heating battery|radiator)\b(?!.*\b(cabinet|shelf|bowl|hook|cd)\b)/],
    ['floors', /\b(carpets?|rug|mats?|path|road)\b/],
    ['tables', /\b(tables?|tablee|desk|counter|island|bedside|cashier|reception)\b/],
    ['bath', /\b(bath|bathroom|bidet|toilet|washstand|washbasin|wash basin|basin|towels?|towelt|shower|faucet|tooth\w*|mouthwash|soap|sponge|laundry\w*|washing|washng|drying|ironing|iron|detergent|mop|cleaner|cleaning|flush|sink|cream|serum|perfume|parfum|powder|lipstick|varnish|cosmetics?|shampoo|hair\w*|comb|spray|conditioner|razor|shave|curling|clipper|scales|diffuser|fragrances|washcloth|toiletries|trash|trashcan|tissue)\b/],
    ['kitchen', /\b(kitchen|fridge|freezer|stove|oven|hood|toaster|microwave|blender|fryer|kettle|teapot|pots?|pan|saucepan|plates?|cups?|mug|glass|goblet|bowls?|fork|knife|spoon|spatula|chopsticks|cutting|trays?|jars?|jart|shakers?|napkin|naplkin|coffee (machine|pot|maker|portafilter|tamper|stand)|moka|chemex|tamper|portafilter|jigger|ramekin|trivet|decanter|rolling pin|tablecloth|saucer|dispenser|jug|lid|bottles?|paper towel|cover|flask|tap)\b(?!.*\b(vitamin|medicine|disinfectant)\b)/],
    ['electronics', /\b(pc|monitor|laptop|keyboard|mouse|tv|television|speaker|phones?|telephone|headphones?|tablet|console|camera|projector|screen|vinyls?|player|radio|computer|powerbank|usb|sd card|printer|system unit|satellite|microscope|telescope|sewing machine|television|power|remote|drive|tripod|reflector|walkie|calculator|atm|vacuum|fan)\b/],
    ['storage', /\b(cabinets?|cabiner|cupboard|shelf|shelves|bookcase|dresser|drawers?|wardrobe|rack|chest|locker|baskets?|backet|boxe?s?|storage|hangers?|hanger|stand|holder|hooks?|clothing rack|crate|barrel|suitcase|safe|bucket|ladder|stepladder|trolley|cart|pedestal|parcel|package|carton)\b(?!.*\b(food|chips|popcorn|cocoa|taco|donuts?|pizza)\b)/],
    ['books', /\b(books?|boosk|boos|openbook|notebook|workbook|sketchbook|magazine|diary|pencils?|pens?|marker|eraser|ruler|binders?|documents?|folder|reports?|paper|papers|stapler|chalk|thumbtack|pin|scissors|briefcase|backpack|globe|bookend|envelope|check|list|glasses|stylus|sheets?)\b/],
    ['clothes', /\b(t shirts?|shirt|sweater|cardigan|jacket|dress|skirt|shorts|polo|croptop|culottes|hat|sombrero|shoes|boots?|slippers?|handbag|bag|helmet|mannequin|fabric|thread|needle|pincushion|wallet|cloth|apron|fitting room|backdrop|mask)\b(?!.*\b(ground|money|coffee)\b)/],
    ['food', /\b(bread|baguette|croissant|cake|cakes|donuts?|cookie|pastry|muffin|pie|pizza|dessert|ice cream|milkshake|cocktail|drinks?|water|soda|wine|beer|sushi|onigiri|ramen|taco|nachos|sandwich|sausages?|ham|bacon|meat|cheese|eggs?|chicken|fried|fries|fish|yogurt|ketchup|mustard|mayonnaise|sauce|chips|popcorn|candy|sweet|snack|canned|food|jam|sugar|flour|spices|salt|apples?|pear|orange|lemon|strawberry|blueberry|cherry|grape|watermelon|avocado|corn|carrot|beet|turnip|radish|tomatos?|cucumber|eggplant|pepper|cabbage|broccoli|onion|garlic|leek|parsnip|horseradish|mushroom|pumpkin|bean|dango|narutomaki|bagel|pretzel|honey|coffee|cappuccino|pancakes|slice|half|olive|guacamole)\b/],
];

/** Where a piece of this kind is sold; what no other department knows is for the workshop. */
export function departmentOf(kind: string): WaresDepartment {
    return WORDS.find(([, words]) => words.test(kind))?.[0] ?? 'work';
}
