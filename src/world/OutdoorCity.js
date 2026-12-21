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
import { WORLD_CONFIG } from './WorldConfig.js';

/**
 * Builds the large open-world grass plane, cosmetic 5x5 grid roads & sidewalks,
 * instanced decorative trees & street lamps along road corners (keeping plot interiors open),
 * and invisible containment bounds.
 */
export class OutdoorCity {
  constructor(scene, physics) {
    this.scene = scene;
    this.physics = physics;
    this.group = new THREE.Group();
    this.groundSurface = null;
    this.placeableSurfaces = [];

    this._buildGround();
    this._buildRoadGrid();
    this._buildInstancedDecor();
    this._buildWorldBounds();

    this.scene.add(this.group);
  }

  _buildGround() {
    const size = WORLD_CONFIG.groundSize;

    const groundGeo = new THREE.PlaneGeometry(size, size);
    const groundMat = new THREE.MeshStandardMaterial({
      color: 0x4b7746,
      roughness: 0.95,
      metalness: 0.0,
    });
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.02;
    ground.receiveShadow = true;
    ground.userData = {
      surfaceKind: 'ground',
      surfaceOwnerId: null,
    };
    this.group.add(ground);
    this.groundSurface = ground;
    this.placeableSurfaces.push(ground);

    // Physics ground floor matches full visual GROUND_SIZE (320x320)
    this.physics.addStaticBox({
      x: 0,
      y: -0.5,
      z: 0,
      width: size,
      height: 1.0,
      depth: size,
      blocksPlayer: false,
      tag: 'ground',
    });
  }

  _buildRoadGrid() {
    const { roads, plots, plotSize } = WORLD_CONFIG.grid;

    const roadMat = new THREE.MeshStandardMaterial({
      color: 0x262930,
      roughness: 0.9,
    });
    const stripeMat = new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      roughness: 0.65,
    });
    const sidewalkMat = new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      roughness: 0.85,
    });
    const plotGrassMat = new THREE.MeshStandardMaterial({
      color: 0x55844f,
      roughness: 0.95,
    });

    const padGeo = new THREE.BoxGeometry(plotSize, 0.02, plotSize);
    const innerGeo = new THREE.BoxGeometry(plotSize - 2.2, 0.026, plotSize - 2.2);
    for (const p of plots) {
      const pad = new THREE.Mesh(padGeo, sidewalkMat);
      pad.position.set(p.x, -0.01, p.z);
      pad.receiveShadow = true;
      pad.userData = { surfaceKind: 'ground', surfaceOwnerId: null };
      this.group.add(pad);
      this.placeableSurfaces.push(pad);

      const grass = new THREE.Mesh(innerGeo, plotGrassMat);
      grass.position.set(p.x, -0.008, p.z);
      grass.receiveShadow = true;
      grass.userData = { surfaceKind: 'ground', surfaceOwnerId: null };
      this.group.add(grass);
      this.placeableSurfaces.push(grass);
    }

    const stripeMatrices = [];
    const dummy = new THREE.Object3D();

    for (const seg of roads) {
      const road = new THREE.Mesh(
        new THREE.BoxGeometry(seg.w, 0.024, seg.d),
        roadMat
      );
      road.position.set(seg.x, -0.004, seg.z);
      road.receiveShadow = true;
      road.userData = { surfaceKind: 'ground', surfaceOwnerId: null };
      this.group.add(road);
      this.placeableSurfaces.push(road);

      const length = seg.horiz ? seg.w : seg.d;
      const step = 6;
      const count = Math.floor(length / step);
      for (let i = 0; i < count; i++) {
        const offset = -length / 2 + 3 + i * step;
        const sx = seg.horiz ? seg.x + offset : seg.x;
        const sz = seg.horiz ? seg.z : seg.z + offset;
        dummy.position.set(sx, 0.011, sz);
        dummy.rotation.set(0, seg.horiz ? 0 : Math.PI / 2, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        stripeMatrices.push(dummy.matrix.clone());
      }
    }

    const stripeGeo = new THREE.BoxGeometry(2.2, 0.008, 0.18);
    const stripesMesh = new THREE.InstancedMesh(
      stripeGeo,
      stripeMat,
      stripeMatrices.length
    );
    stripeMatrices.forEach((m, i) => stripesMesh.setMatrixAt(i, m));
    stripesMesh.instanceMatrix.needsUpdate = true;
    this.group.add(stripesMesh);
  }

  _buildInstancedDecor() {
    const { plots, plotSize } = WORLD_CONFIG.grid;
    const cornerOffset = plotSize / 2 - 0.85;

    const treePositions = [];
    const lampPositions = [];

    for (const p of plots) {
      const corners = [
        [p.x - cornerOffset, p.z - cornerOffset],
        [p.x + cornerOffset, p.z - cornerOffset],
        [p.x - cornerOffset, p.z + cornerOffset],
        [p.x + cornerOffset, p.z + cornerOffset],
      ];

      treePositions.push(corners[0], corners[3]);
      lampPositions.push(corners[1], corners[2]);
    }

    const dummy = new THREE.Object3D();

    const trunkGeo = new THREE.CylinderGeometry(0.18, 0.25, 1.8, 7);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6b4423, roughness: 0.9 });
    const crown1Geo = new THREE.ConeGeometry(1.25, 2.1, 7);
    const crown2Geo = new THREE.ConeGeometry(0.9, 1.7, 7);
    const leafMat = new THREE.MeshStandardMaterial({ color: 0x2f855a, roughness: 0.85 });

    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treePositions.length);
    const crowns1 = new THREE.InstancedMesh(crown1Geo, leafMat, treePositions.length);
    const crowns2 = new THREE.InstancedMesh(crown2Geo, leafMat, treePositions.length);
    trunks.castShadow = true;
    crowns1.castShadow = true;
    crowns2.castShadow = true;

    treePositions.forEach(([x, z], i) => {
      dummy.position.set(x, 0.9, z);
      dummy.rotation.set(0, (i * 1.1) % (Math.PI * 2), 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      trunks.setMatrixAt(i, dummy.matrix);

      dummy.position.set(x, 2.55, z);
      dummy.updateMatrix();
      crowns1.setMatrixAt(i, dummy.matrix);

      dummy.position.set(x, 3.55, z);
      dummy.updateMatrix();
      crowns2.setMatrixAt(i, dummy.matrix);

      this.physics.addStaticBox({
        x,
        y: 1.4,
        z,
        width: 0.52,
        height: 2.8,
        depth: 0.52,
        blocksPlayer: true,
        tag: 'tree',
      });
    });

    trunks.instanceMatrix.needsUpdate = true;
    crowns1.instanceMatrix.needsUpdate = true;
    crowns2.instanceMatrix.needsUpdate = true;
    this.group.add(trunks, crowns1, crowns2);

    const poleGeo = new THREE.CylinderGeometry(0.075, 0.1, 4.2, 7);
    const poleMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      metalness: 0.6,
      roughness: 0.4,
    });
    const headGeo = new THREE.BoxGeometry(0.5, 0.14, 0.34);
    const bulbGeo = new THREE.BoxGeometry(0.36, 0.07, 0.22);
    const bulbMat = new THREE.MeshStandardMaterial({
      color: 0xfef08a,
      emissive: 0xfde047,
      emissiveIntensity: 1.1,
    });

    const poles = new THREE.InstancedMesh(poleGeo, poleMat, lampPositions.length);
    const heads = new THREE.InstancedMesh(headGeo, poleMat, lampPositions.length);
    const bulbs = new THREE.InstancedMesh(bulbGeo, bulbMat, lampPositions.length);
    poles.castShadow = true;

    lampPositions.forEach(([x, z], i) => {
      dummy.position.set(x, 2.1, z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      poles.setMatrixAt(i, dummy.matrix);

      dummy.position.set(x, 4.2, z);
      dummy.updateMatrix();
      heads.setMatrixAt(i, dummy.matrix);

      dummy.position.set(x, 4.12, z);
      dummy.updateMatrix();
      bulbs.setMatrixAt(i, dummy.matrix);

      this.physics.addStaticBox({
        x,
        y: 2.0,
        z,
        width: 0.28,
        height: 4.0,
        depth: 0.28,
        blocksPlayer: true,
        tag: 'lamp-pole',
      });
    });

    poles.instanceMatrix.needsUpdate = true;
    heads.instanceMatrix.needsUpdate = true;
    bulbs.instanceMatrix.needsUpdate = true;
    this.group.add(poles, heads, bulbs);
  }

  _buildWorldBounds() {
    const bound = WORLD_CONFIG.worldBound;
    const span = bound * 2 + 2;
    const bounds = [
      { x: 0, z: bound, w: span, d: 1 },
      { x: 0, z: -bound, w: span, d: 1 },
      { x: -bound, z: 0, w: 1, d: span },
      { x: bound, z: 0, w: 1, d: span },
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

  update(_elapsedTime) {
    // Pool water animation is handled by PatioPoolEntity
  }
}
