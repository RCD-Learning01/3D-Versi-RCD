/**
 * Single source of truth for world dimensions, cosmetic road grid layout,
 * modular entity definitions, and default sandbox world snapshot.
 */

export const GROUND_SIZE = 320;
export const WORLD_BOUND = 110; // playable area [-110, 110] = 220m x 220m

// Cosmetic 5x5 plot road grid (layout/aesthetics only, no plot ownership lock)
const PLOT_COUNT = 5;
const PLOT_SIZE = 34;
const ROAD_WIDTH = 7;
const STEP = PLOT_SIZE + ROAD_WIDTH; // 41m per block + road
const HALF_SPAN = (PLOT_COUNT * PLOT_SIZE + (PLOT_COUNT + 1) * ROAD_WIDTH) / 2; // 106m

function buildRoadGrid() {
  const roads = [];
  const lineCoords = [];
  for (let i = 0; i <= PLOT_COUNT; i++) {
    const coord = -HALF_SPAN + ROAD_WIDTH / 2 + i * STEP;
    lineCoords.push(coord);
  }
  const totalLen = HALF_SPAN * 2;

  for (const z of lineCoords) {
    roads.push({ x: 0, z, w: totalLen, d: ROAD_WIDTH, horiz: true });
  }
  for (const x of lineCoords) {
    roads.push({ x, z: 0, w: ROAD_WIDTH, d: totalLen, horiz: false });
  }

  const plots = [];
  for (let ix = 0; ix < PLOT_COUNT; ix++) {
    for (let iz = 0; iz < PLOT_COUNT; iz++) {
      const px = -HALF_SPAN + ROAD_WIDTH + PLOT_SIZE / 2 + ix * STEP;
      const pz = -HALF_SPAN + ROAD_WIDTH + PLOT_SIZE / 2 + iz * STEP;
      plots.push({ x: px, z: pz, size: PLOT_SIZE, ix, iz });
    }
  }

  return {
    plotCount: PLOT_COUNT,
    plotSize: PLOT_SIZE,
    roadWidth: ROAD_WIDTH,
    step: STEP,
    halfSpan: HALF_SPAN,
    lineCoords,
    roads,
    plots,
  };
}

export const WORLD_CONFIG = {
  groundSize: GROUND_SIZE,
  worldBound: WORLD_BOUND,
  cameraFar: 450,
  fogColor: 0x9bd0f5,
  fogNear: 65,
  fogFar: 220,
  grid: buildRoadGrid(),
};

/**
 * Category, valid placement surfaces, and rotation snap settings for each modular entity.
 */
export const ENTITY_TYPES = {
  house_modern: {
    type: 'house_modern',
    label: 'Rumah Modular',
    category: 'building',
    validParents: ['ground'],
    canBeParent: true,
    defaultRotSnapDeg: 90,
    altRotSnapDeg: 15,
    footprint: { w: 11.4, h: 3.9, d: 10.4 },
    summary: 'Ruangan modern, jendela kaca, pintu engsel & lampu saklar',
  },
  patio_pool: {
    type: 'patio_pool',
    label: 'Patio & Kolam',
    category: 'building',
    validParents: ['ground'],
    canBeParent: false,
    defaultRotSnapDeg: 90,
    altRotSnapDeg: 15,
    footprint: { w: 12.6, h: 3.5, d: 6.2 },
    summary: 'Dek kayu, kolam renang animasi, pergola & lounger',
  },
  desk_modern: {
    type: 'desk_modern',
    label: 'Meja Kerja',
    category: 'furniture',
    validParents: ['ground', 'house_floor'],
    canBeParent: true,
    defaultRotSnapDeg: 15,
    altRotSnapDeg: 90,
    footprint: { w: 2.8, h: 0.78, d: 1.1 },
    summary: 'Meja lebar tempat menaruh Laptop, PC & Rubik',
  },
  chair_office: {
    type: 'chair_office',
    label: 'Kursi Kantor',
    category: 'furniture',
    validParents: ['ground', 'house_floor'],
    canBeParent: false,
    defaultRotSnapDeg: 15,
    altRotSnapDeg: 90,
    footprint: { w: 0.68, h: 1.05, d: 0.68 },
    summary: 'Kursi kerja yang bisa diduduki dengan [E]',
  },
  sofa_modern: {
    type: 'sofa_modern',
    label: 'Sofa Modern',
    category: 'furniture',
    validParents: ['ground', 'house_floor'],
    canBeParent: false,
    defaultRotSnapDeg: 15,
    altRotSnapDeg: 90,
    footprint: { w: 1.1, h: 0.9, d: 2.3 },
    summary: 'Sofa ruang santai yang bisa diduduki dengan [E]',
  },
  laptop_victus: {
    type: 'laptop_victus',
    label: 'HP Victus Laptop',
    category: 'workstation',
    validParents: ['desk_top', 'house_floor', 'ground'],
    canBeParent: false,
    defaultRotSnapDeg: 15,
    altRotSnapDeg: 90,
    footprint: { w: 0.42, h: 0.28, d: 0.34 },
    summary: 'Laptop FBX PBR dengan layar csTimer (siap VNC Phase 2)',
  },
  desktop_pc: {
    type: 'desktop_pc',
    label: 'Desktop PC Set',
    category: 'workstation',
    validParents: ['desk_top', 'house_floor', 'ground'],
    canBeParent: false,
    defaultRotSnapDeg: 15,
    altRotSnapDeg: 90,
    footprint: { w: 0.95, h: 0.52, d: 0.56 },
    summary: 'Monitor 16:9 + Tower RGB + Keyboard + Mouse (csTimer / siap VNC)',
  },
  car_honda_civic: {
    type: 'car_honda_civic',
    label: 'Honda Civic Type R',
    category: 'vehicle',
    validParents: ['ground'],
    canBeParent: false,
    defaultRotSnapDeg: 90,
    altRotSnapDeg: 15,
    footprint: { w: 2.1, h: 1.42, d: 4.59 },
    summary: 'Mobil yang bisa dikendarai ([E] masuk/keluar, WASD, [P] handbrake)',
  },
};

/**
 * Default seed world snapshot matching the server/data/world.json schema.
 */
export function createDefaultWorldState() {
  return {
    schemaVersion: 1,
    worldName: 'Main Sandbox',
    updatedAt: new Date().toISOString(),
    entities: [
      {
        id: 'house-01',
        type: 'house_modern',
        parentId: null,
        position: [0, 0, -2.0],
        rotationY: 0,
        props: { lampOn: true, doorOpen: false, label: 'Pool House' },
      },
      {
        id: 'patio-01',
        type: 'patio_pool',
        parentId: null,
        position: [0, 0, 5.6],
        rotationY: 0,
        props: { label: 'Main Patio' },
      },
      {
        id: 'desk-01',
        type: 'desk_modern',
        parentId: 'house-01',
        position: [0, 0, -2.2],
        rotationY: 0,
        props: { width: 2.8, depth: 1.1 },
      },
      {
        id: 'chair-01',
        type: 'chair_office',
        parentId: 'house-01',
        position: [0, 0, -1.15],
        rotationY: Math.PI,
        props: {},
      },
      {
        id: 'sofa-01',
        type: 'sofa_modern',
        parentId: 'house-01',
        position: [-3.3, 0, 0.3],
        rotationY: 0,
        props: {},
      },
      {
        id: 'laptop-01',
        type: 'laptop_victus',
        parentId: 'desk-01',
        position: [0.85, 0.78, -0.05],
        rotationY: -0.28,
        props: {
          mode: 'cstimer',
          label: 'HP Victus',
          vnc: { targetId: null, host: '127.0.0.1', port: 5900, shared: true },
        },
      },
      {
        id: 'pc-01',
        type: 'desktop_pc',
        parentId: 'desk-01',
        position: [-0.55, 0.78, -0.14],
        rotationY: 0.08,
        props: {
          mode: 'cstimer',
          label: 'Desktop PC #1',
          vnc: { targetId: null, host: '127.0.0.1', port: 5901, shared: true },
        },
      },
    ],
    rubik: {
      position: [0.22, 0.875, -4.02],
      quaternion: [0, 0, 0, 1],
    },
  };
}
