import type { PackRoomSet } from './pack-room';

/**
 * The itch.io packs, laid out piece by piece on display floors to see how they
 * look in the game's 3D view, and a camp through the year three ways: the
 * nature pack alone, the game's own models with the pack's small plants
 * (`…Mixed`), and the game's own models alone (`…Own`).
 * Only to look at: none of it is offered in the wares preview.
 */
const DISPLAYS = {
    nature: [[2101, 6, 6.2], [2102, 5.9, 5.5], [2103, 9.1, 9.3], [2104, 9.1, 8], [2105, 5.2, 4], [2106, 11.9, 12.4], [2107, 7.3, 13.7], [2108, 14.3, 13.8], [2109, 12, 13.7], [2110, 14.3, 13.9], [2111, 12.9, 14.3], [2112, 7.3, 10], [2113, 11.1, 11], [2114, 9.2, 10], [2115, 9.2, 10.2]],
    beach: [[1001, 6.3, 6.1], [1002, 6, 4], [1003, 9.3, 9.2], [1004, 9.2, 8.7], [1005, 8.7, 9.3], [1006, 14.2, 13.7], [1007, 14.2, 14]],
    christmas: [[1101, 6.2, 6.3], [1102, 6.3, 4], [1103, 9.2, 9.2], [1104, 9, 6.8], [1105, 13.7, 12.5], [1106, 13.8, 13.5], [1107, 5.3, 5.7]],
    farmPack: [[1201, 6.2, 5.9], [1202, 6.2, 6.1], [1203, 6.2, 6.1], [1204, 5.9, 5.9], [1205, 6.2, 6.2], [1206, 6, 4], [1207, 8.8, 9.3], [1208, 9.1, 8.9], [1209, 8.8, 9.3], [1210, 8.8, 9.2], [1211, 9.3, 8.6], [1212, 7.5, 4.6], [1213, 12.3, 13.2], [1214, 11.3, 14.1], [1215, 12.5, 13.7], [1216, 13.2, 14.3], [1217, 12.4, 14], [1218, 10, 13.3], [1219, 9.3, 11], [1220, 8.8, 13], [1221, 8.5, 13.8], [1222, 9, 13], [1223, 14.1, 13.9], [1224, 12.8, 14.1], [1225, 12.2, 10.9], [1226, 11.1, 14.1]],
    food: [[1301, 6.3, 6.2], [1302, 6.3, 6.2], [1303, 6.2, 6.3], [1304, 4, 4], [1305, 9.1, 9.1], [1306, 9.2, 7]],
    obstacles: [[1401, 6.3, 4], [1402, 9.2, 9.1], [1403, 8.9, 9], [1404, 8.5, 8.7], [1405, 8, 8.7], [1406, 5.2, 4], [1407, 13.8, 14.1], [1408, 11.7, 4]],
    officePack: [[1501, 6.3, 6.2], [1502, 6.3, 4], [1503, 9.2, 9], [1504, 8.4, 4], [1505, 8.9, 4]],
    adventure: [[1601, 6.1, 6.3], [1602, 6.3, 6.2], [1603, 6.3, 6], [1604, 6.2, 4], [1605, 9, 9.2], [1606, 9.2, 8.3], [1607, 5.7, 4], [1608, 13.4, 12.1]],
    school: [[1701, 6.2, 6], [1702, 6.3, 6.1], [1703, 6.3, 6.2], [1704, 5.8, 5.4], [1705, 9.2, 9.1], [1706, 9.2, 9.3], [1707, 9, 9.2], [1708, 9.1, 9.3], [1709, 9, 4], [1710, 12.6, 13.7], [1711, 12.8, 7.2]],
    transport: [[1801, 6.1, 4], [1802, 4, 4], [1803, 14, 14.2], [1804, 13.6, 14], [1805, 14, 14.1], [1806, 14, 13.6], [1807, 14, 13.4], [1808, 14, 13.3], [1809, 14, 14.2], [1810, 14, 14.3], [1811, 14, 13.9], [1812, 14, 13.8], [1813, 14, 13.5], [1814, 14, 13.5], [1815, 11.7, 14], [1816, 13.8, 13.6], [1817, 13.8, 13.6], [1818, 13.8, 13.6], [1819, 13.8, 13.6], [1820, 13.8, 13.6], [1821, 14, 13.3], [1822, 14, 13.2], [1823, 14, 13.7], [1824, 14, 12.8], [1825, 14, 12.8], [1826, 14, 14], [1827, 13.3, 14]],
    warehousePack: [[1901, 6.2, 4.9], [1902, 8.9, 8.3], [1903, 4, 4], [1904, 13.1, 14.1], [1905, 14.3, 14.2], [1906, 14.2, 14.3], [1907, 13.8, 14.2], [1908, 13.7, 9.4]],
} as const satisfies Readonly<Record<string, readonly (readonly [file: number, w: number, d: number])[]>>;

/** A camp in each season, and its trees in all their colors. */
const SCENES = {
    campSpring: [2191, 18.4, 18.4],
    campSummer: [2192, 18.4, 18.4],
    campAutumn: [2193, 18.4, 18.4],
    campWinter: [2194, 18.4, 18.4],
    campSpringMixed: [2195, 20.4, 20.4],
    campSpringOwn: [2201, 20.4, 20.4],
    campSummerMixed: [2196, 20.4, 20.4],
    campSummerOwn: [2202, 20.4, 20.4],
    campAutumnMixed: [2197, 20.4, 20.4],
    campAutumnOwn: [2203, 20.4, 20.4],
    campWinterMixed: [2198, 20.4, 20.4],
    campWinterOwn: [2204, 20.4, 20.4],
    treeColors: [2190, 28, 18],
} as const satisfies Readonly<Record<string, readonly [file: number, w: number, d: number]>>;

export const PACK_ROOM_EXTRA_NAMES = [...Object.keys(SCENES), ...Object.keys(DISPLAYS)];

const extra = (name: string, [file, w, d]: readonly [number, number, number], number?: number): PackRoomSet => ({
    id: `room-${file}`,
    labelKey: `packRooms.extra.${name}`,
    number,
    parts: [{ file, col: 0, row: 0, size: [w, d] }],
});

export const PACK_ROOM_EXTRAS: readonly PackRoomSet[] = [
    ...Object.entries(SCENES).map(([name, floor]) => extra(name, floor)),
    ...Object.entries(DISPLAYS).flatMap(([name, floors]) => floors.map((floor, i) => extra(name, floor, floors.length > 1 ? i + 1 : undefined))),
];
