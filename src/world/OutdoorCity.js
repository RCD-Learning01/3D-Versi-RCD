/* AIGEN - saya ingin membuat sebuah aplikasi dari 3d threejs dengan open world seperti dibawah ini. apakah anda bisa buatkan plannya dulu buat kita plan sebelum implementasi codenya?

Ide = Open World + rubik
Deskripsi:
Ceritanya dalam suatu ruangan yang ada mejanya, trus ada rubik yang bisa dipegang, dimainin, diletakkan, dilempar. Environment bisa diinteraksi seperti sakelar lampu, laptop untuk time, pintu bisa dibuka, Bisa keluar dari ruangan dan ada mapnya kecil untuk diexplore.

Konsep
Konsep Utama
Open World (mini) → https://sketchfab.com/3d-models/2025-09-29modernmodularpoolhousetypenewvi-6f9e6a6cd95a4186a382a22d65a5fe0b

Dalam ruangannya ada:
Meja, diatasnya ada rubik & laptop HP Victus untuk menampilkan stopwatch
Rubik dapat diinteraksi, bisa diputar, diambil, diletakkan, dilempar
Sofa (bisa didudukin)
Lampu ceiling & saklar lampunya (bisa interaksi)
Pintu untuk keluar rumah
Di luar rumah ada model kota statis
Stack
HTML & JS
Graphics Library: [THREE.js](http://three.js)
Models
SketchLab 3D model (meja, laptop, rubik 3x3)
https://cstimer.net/ (Opsional)
Jadi kita berada di suatu ruangan, ada meja dan diatasnya ada sebuah rubik, ketika kita klik rubik, nanti kita bisa memainkan sepuasnya dan tidak ada pop up atau warning atau apapun itu, karena ini simulator jadi gak perlu kompleks.
Optional: Kalau mau ada laptop buat sebagai timernya seperti web cstimer dan ketika rubik dimainkan, akan ada timernya.

untuk model hp victus gamingnya sudah saya masukkan di folder yaa. */
import * as THREE from 'three';

/**
 * Generates a procedural building facade window texture on an HTML canvas.
 */
function createBuildingFacadeTexture(baseHex, litWindowHex) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const cols = 4;
  const rows = 10;
  const padX = 14;
  const padY = 12;
  const winW = (canvas.width - padX * (cols + 1)) / cols;
  const winH = (canvas.height - padY * (rows + 1)) / rows;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = padX + c * (winW + padX);
      const y = padY + r * (winH + padY);
      const isLit = ((r * 7 + c * 13) % 5) !== 0;
      ctx.fillStyle = isLit ? litWindowHex : '#1e293b';
      ctx.fillRect(x, y, winW, winH);

      ctx.strokeStyle = 'rgba(255,255,255,0.18)';
      ctx.lineWidth = 2;
      ctx.strokeRect(x, y, winW, winH);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/**
 * Builds the outdoor modern modular pool house patio and surrounding static city
 * for mini open-world exploration.
 */
export class OutdoorCity {
  constructor(scene, physics) {
    this.scene = scene;
    this.physics = physics;
    this.group = new THREE.Group();
    this.poolWater = null;
    this.buildingsMeta = []; // Used by MiniMap

    this._buildGroundAndRoads();
    this._buildPoolPatio();
    this._buildStaticCity();
    this._buildWorldBounds();

    this.scene.add(this.group);
  }

  _buildGroundAndRoads() {
    // Base grass/ground
    const groundGeo = new THREE.PlaneGeometry(140, 140);
    const groundMat = new THREE.MeshStandardMaterial({
      color: 0x4b7746,
      roughness: 0.95,
      metalness: 0.0,
    });
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.02;
    ground.receiveShadow = true;
    this.group.add(ground);

    // Physics ground floor (covers whole world at y=0)
    this.physics.addStaticBox({
      x: 0,
      y: -0.5,
      z: 0,
      width: 140,
      height: 1.0,
      depth: 140,
      blocksPlayer: false,
      tag: 'ground',
    });

    // House yard concrete pad (under & around house)
    const yardMat = new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      roughness: 0.85,
    });
    const yard = new THREE.Mesh(new THREE.BoxGeometry(15, 0.04, 16), yardMat);
    yard.position.set(0, -0.01, 2.0);
    yard.receiveShadow = true;
    this.group.add(yard);

    // Walkway from front door (z=4.5) to front street (z=12)
    const walkMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.75,
    });
    const walkway = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.05, 8.0), walkMat);
    walkway.position.set(0, 0.0, 8.2);
    walkway.receiveShadow = true;
    this.group.add(walkway);

    // Asphalt Roads loop
    const roadMat = new THREE.MeshStandardMaterial({
      color: 0x262930,
      roughness: 0.9,
    });
    const stripeMat = new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      roughness: 0.6,
    });

    const roadSegments = [
      { x: 0, z: 15, w: 60, d: 6, horiz: true },
      { x: 0, z: -23, w: 60, d: 6, horiz: true },
      { x: -21, z: -4, w: 6, d: 44, horiz: false },
      { x: 21, z: -4, w: 6, d: 44, horiz: false },
    ];

    for (const seg of roadSegments) {
      const road = new THREE.Mesh(
        new THREE.BoxGeometry(seg.w, 0.03, seg.d),
        roadMat
      );
      road.position.set(seg.x, 0.0, seg.z);
      road.receiveShadow = true;
      this.group.add(road);

      // Dashed center lines
      const length = seg.horiz ? seg.w - 8 : seg.d - 8;
      const count = Math.floor(length / 4);
      for (let i = 0; i < count; i++) {
        const offset = -length / 2 + 2 + i * 4;
        const stripe = new THREE.Mesh(
          new THREE.BoxGeometry(seg.horiz ? 1.8 : 0.16, 0.035, seg.horiz ? 0.16 : 1.8),
          stripeMat
        );
        stripe.position.set(
          seg.horiz ? seg.x + offset : seg.x,
          0.005,
          seg.horiz ? seg.z : seg.z + offset
        );
        this.group.add(stripe);
      }
    }
  }

  _buildPoolPatio() {
    // Timber deck outside front-right & left
    const deckMat = new THREE.MeshStandardMaterial({
      color: 0x8b5a3c,
      roughness: 0.78,
    });
    const deckLeft = new THREE.Mesh(new THREE.BoxGeometry(4.8, 0.06, 6.2), deckMat);
    deckLeft.position.set(-4.0, 0.01, 7.6);
    deckLeft.receiveShadow = true;
    this.group.add(deckLeft);

    // Modern pool on right side of patio (x: 2.0..6.0, z: 5.4..10.2)
    const poolRimMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.5,
    });
    const poolBasinMat = new THREE.MeshStandardMaterial({
      color: 0x0f766e,
      roughness: 0.4,
    });

    const basin = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.12, 4.8), poolBasinMat);
    basin.position.set(4.0, -0.02, 7.8);
    basin.receiveShadow = true;
    this.group.add(basin);

    // Pool rim borders
    const rims = [
      { x: 4.0, z: 5.3, w: 4.6, d: 0.25 },
      { x: 4.0, z: 10.3, w: 4.6, d: 0.25 },
      { x: 1.82, z: 7.8, w: 0.25, d: 4.8 },
      { x: 6.18, z: 7.8, w: 0.25, d: 4.8 },
    ];
    for (const r of rims) {
      const rim = new THREE.Mesh(new THREE.BoxGeometry(r.w, 0.12, r.d), poolRimMat);
      rim.position.set(r.x, 0.05, r.z);
      rim.castShadow = true;
      rim.receiveShadow = true;
      this.group.add(rim);
    }

    // Animated translucent water surface
    const waterGeo = new THREE.PlaneGeometry(4.1, 4.7, 16, 16);
    const waterMat = new THREE.MeshPhysicalMaterial({
      color: 0x38bdf8,
      roughness: 0.12,
      metalness: 0.05,
      transmission: 0.45,
      transparent: true,
      opacity: 0.82,
    });
    this.poolWater = new THREE.Mesh(waterGeo, waterMat);
    this.poolWater.rotation.x = -Math.PI / 2;
    this.poolWater.position.set(4.0, 0.06, 7.8);
    this.group.add(this.poolWater);

    // Pergola beams over front patio
    const beamMat = new THREE.MeshStandardMaterial({
      color: 0x292524,
      roughness: 0.6,
      metalness: 0.2,
    });
    for (const px of [-5.2, 5.2]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.16, 3.4, 0.16), beamMat);
      post.position.set(px, 1.7, 7.2);
      post.castShadow = true;
      this.group.add(post);
      this.physics.addStaticBox({
        x: px,
        y: 1.7,
        z: 7.2,
        width: 0.22,
        height: 3.4,
        depth: 0.22,
        blocksPlayer: true,
        tag: 'pergola-post',
      });
    }
    const header = new THREE.Mesh(new THREE.BoxGeometry(10.8, 0.18, 0.18), beamMat);
    header.position.set(0, 3.4, 7.2);
    header.castShadow = true;
    this.group.add(header);

    for (let x = -4.6; x <= 4.6; x += 0.92) {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.12, 2.7), beamMat);
      slat.position.set(x, 3.42, 5.85);
      slat.castShadow = true;
      this.group.add(slat);
    }

    // Two modern patio loungers on left deck
    for (const lz of [6.4, 8.6]) {
      this._createLounger(-4.0, lz);
    }
  }

  _createLounger(x, z) {
    const g = new THREE.Group();
    const frameMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.5 });
    const cushionMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.85 });

    const base = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.15, 0.78), frameMat);
    base.position.set(0, 0.22, 0);
    base.castShadow = true;
    g.add(base);

    const cushion = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.1, 0.72), cushionMat);
    cushion.position.set(0.24, 0.34, 0);
    cushion.castShadow = true;
    g.add(cushion);

    const backrest = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.1, 0.72), cushionMat);
    backrest.position.set(-0.68, 0.5, 0);
    backrest.rotation.z = 0.55;
    backrest.castShadow = true;
    g.add(backrest);

    g.position.set(x, 0.02, z);
    this.group.add(g);

    this.physics.addStaticBox({
      x,
      y: 0.3,
      z,
      width: 1.9,
      height: 0.6,
      depth: 0.8,
      blocksPlayer: true,
      tag: 'lounger',
    });
  }

  _buildStaticCity() {
    const palette = [
      ['#475569', '#bae6fd'],
      ['#64748b', '#fde68a'],
      ['#334155', '#93c5fd'],
      ['#52525b', '#e0f2fe'],
      ['#3f3f46', '#fef08a'],
    ];

    const buildingSpecs = [
      // Across front road (z > 20)
      { x: -14, z: 26, w: 9, d: 8, h: 14 },
      { x: -2, z: 27, w: 10, d: 9, h: 20 },
      { x: 11, z: 26, w: 9, d: 8, h: 12 },
      { x: 29, z: 25, w: 10, d: 10, h: 24 },
      { x: -29, z: 25, w: 10, d: 9, h: 18 },

      // Left city block (x < -26)
      { x: -31, z: 10, w: 9, d: 10, h: 16 },
      { x: -32, z: -4, w: 10, d: 11, h: 25 },
      { x: -31, z: -17, w: 9, d: 9, h: 13 },

      // Right city block (x > 26)
      { x: 31, z: 10, w: 9, d: 10, h: 15 },
      { x: 32, z: -4, w: 10, d: 11, h: 22 },
      { x: 31, z: -17, w: 9, d: 9, h: 17 },

      // Back city block (z < -28)
      { x: -14, z: -33, w: 10, d: 9, h: 19 },
      { x: 0, z: -34, w: 11, d: 9, h: 27 },
      { x: 14, z: -33, w: 9, d: 9, h: 15 },
    ];

    buildingSpecs.forEach((b, idx) => {
      const [baseHex, winHex] = palette[idx % palette.length];
      const tex = createBuildingFacadeTexture(baseHex, winHex);
      tex.repeat.set(Math.max(1, Math.round(b.w / 5)), Math.max(1, Math.round(b.h / 6)));

      const wallMat = new THREE.MeshStandardMaterial({
        map: tex,
        roughness: 0.7,
        metalness: 0.15,
      });
      const roofMat = new THREE.MeshStandardMaterial({
        color: 0x1e293b,
        roughness: 0.9,
      });

      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(b.w, b.h, b.d),
        [wallMat, wallMat, roofMat, roofMat, wallMat, wallMat]
      );
      mesh.position.set(b.x, b.h / 2, b.z);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.group.add(mesh);

      // Rooftop detail box
      const cap = new THREE.Mesh(
        new THREE.BoxGeometry(b.w * 0.45, 1.1, b.d * 0.45),
        roofMat
      );
      cap.position.set(b.x, b.h + 0.55, b.z);
      cap.castShadow = true;
      this.group.add(cap);

      this.physics.addStaticBox({
        x: b.x,
        y: b.h / 2,
        z: b.z,
        width: b.w,
        height: b.h,
        depth: b.d,
        blocksPlayer: true,
        tag: 'city-building',
      });

      this.buildingsMeta.push({ x: b.x, z: b.z, w: b.w, d: b.d });
    });

    // Streetlamps & Stylized Trees along sidewalks
    const treeCoords = [
      [-12, 10.5],
      [12, 10.5],
      [-14, -10],
      [14, -10],
      [-14, 19.5],
      [14, 19.5],
      [-15, -18],
      [15, -18],
    ];
    for (const [tx, tz] of treeCoords) {
      this._createTree(tx, tz);
    }

    const lampCoords = [
      [-8, 11.6],
      [8, 11.6],
      [-17.5, 4],
      [17.5, 4],
      [-17.5, -12],
      [17.5, -12],
    ];
    for (const [lx, lz] of lampCoords) {
      this._createStreetLamp(lx, lz);
    }
  }

  _createTree(x, z) {
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6b4423, roughness: 0.9 });
    const leafMat = new THREE.MeshStandardMaterial({ color: 0x2f855a, roughness: 0.85 });

    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.25, 1.8, 8), trunkMat);
    trunk.position.set(x, 0.9, z);
    trunk.castShadow = true;
    this.group.add(trunk);

    const crown1 = new THREE.Mesh(new THREE.ConeGeometry(1.3, 2.2, 8), leafMat);
    crown1.position.set(x, 2.6, z);
    crown1.castShadow = true;
    this.group.add(crown1);

    const crown2 = new THREE.Mesh(new THREE.ConeGeometry(0.95, 1.8, 8), leafMat);
    crown2.position.set(x, 3.6, z);
    crown2.castShadow = true;
    this.group.add(crown2);

    this.physics.addStaticBox({
      x,
      y: 1.5,
      z,
      width: 0.6,
      height: 3.0,
      depth: 0.6,
      blocksPlayer: true,
      tag: 'tree',
    });
  }

  _createStreetLamp(x, z) {
    const poleMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      metalness: 0.6,
      roughness: 0.4,
    });
    const bulbMat = new THREE.MeshStandardMaterial({
      color: 0xfef08a,
      emissive: 0xfde047,
      emissiveIntensity: 1.2,
    });

    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.11, 4.2, 8), poleMat);
    pole.position.set(x, 2.1, z);
    pole.castShadow = true;
    this.group.add(pole);

    const head = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.14, 0.35), poleMat);
    head.position.set(x, 4.2, z);
    this.group.add(head);

    const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.08, 0.25), bulbMat);
    bulb.position.set(x, 4.12, z);
    this.group.add(bulb);

    this.physics.addStaticBox({
      x,
      y: 2.0,
      z,
      width: 0.3,
      height: 4.0,
      depth: 0.3,
      blocksPlayer: true,
      tag: 'lamp-pole',
    });
  }

  _buildWorldBounds() {
    // Invisible containment walls around [-40, 40] x [-40, 40]
    const bounds = [
      { x: 0, z: 40, w: 82, d: 1 },
      { x: 0, z: -40, w: 82, d: 1 },
      { x: -40, z: 0, w: 1, d: 82 },
      { x: 40, z: 0, w: 1, d: 82 },
    ];
    for (const b of bounds) {
      this.physics.addStaticBox({
        x: b.x,
        y: 3,
        z: b.z,
        width: b.w,
        height: 6,
        depth: b.d,
        blocksPlayer: true,
        tag: 'world-bound',
      });
    }
  }

  update(elapsedTime) {
    if (this.poolWater) {
      this.poolWater.position.y = 0.055 + Math.sin(elapsedTime * 2.0) * 0.008;
    }
  }
}
