// The world map's colour ramps, dark → light. Every entry is a colour of the
// PMDO Object palette (`object-palette.json`, the 89 dump sheets) — doc 31 §1's
// family: grey-purple #635A63 outlines, cream #FFFFC7 highlights, a 4-step
// green and a warm wood ramp. `finish.mjs` snaps anything the painter blended
// back onto exactly these, so this file IS the shipped palette (<= 64).

export const OUTLINE = '#635A63';
export const CREAM = '#FFFFC7';

export const RAMPS = {
    grass: ['#285010', '#408018', '#589818', '#88B850', '#BFE78F'],
    forest: ['#184828', '#105830', '#208850', '#30A860', '#67B797'],
    sand: ['#C7A073', '#E7BC7D', '#F7D79F', CREAM],
    shingle: ['#5A5A5A', '#848484', '#ADADA5', '#D6D6DE', '#F8F8F8'],
    snow: ['#86AED6', '#A8C8E8', '#DFDFF7', '#F8F8F8', '#FFFFFF'],
    marsh: ['#4A5A29', '#5A7B29', '#739C42', '#A5BD5A', '#D7D797'],
    sunless: ['#393142', '#4A5A29', '#5A6B29', '#739442'],
    plateau: ['#877757', '#AFA57C', '#D0C8A0', '#EAE3C0'],
    strata: ['#56443A', '#806848', '#A08868', '#C7A073'],
    rock: [OUTLINE, '#848484', '#ADADA5', '#D6D6DE'],
    cliffGrey: ['#393939', '#5A5A5A', '#848484', '#ADADA5'],
    earth: ['#403018', '#604820', '#806848', '#A08868'],
    sea: ['#385870', '#107BA5', '#189CE7', '#5AADD6', '#8CD6FF', '#DFDFF7'],
    sky: ['#5888B8', '#86AED6', '#A8C8E8', '#DFDFF7'],
    cloud: ['#8787A7', '#B7B7E7', '#DFDFF7', '#FFFFFF'],
    storm: ['#393142', '#676787', '#8787A7', '#B7B7E7'],
    wood: ['#403018', '#603818', '#885820', '#B08030'],
    lantern: ['#D07818', '#FFC700', '#F8F058', CREAM],
    reed: ['#4A5A29', '#739442', '#A5AD42'],
    void: ['#181818', '#393142'],
    paper: ['#C7A073', '#EAE3C0', CREAM],
    star: ['#F8D840', '#FFF75A', CREAM],
};
