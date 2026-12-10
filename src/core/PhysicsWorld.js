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
import * as CANNON from 'cannon-es';
import * as THREE from 'three';

/**
 * Manages the cannon-es physics simulation for dynamic objects (Rubik's cube)
 * and static world colliders (floors, walls, desk, outdoor ground),
 * plus AABB collision helpers for the first-person player.
 */
export class PhysicsWorld {
  constructor() {
    this.world = new CANNON.World({
      gravity: new CANNON.Vec3(0, -14, 0),
    });
    this.world.broadphase = new CANNON.SAPBroadphase(this.world);
    this.world.allowSleep = true;

    this.defaultMaterial = new CANNON.Material('default');
    this.cubeMaterial = new CANNON.Material('cube');

    this.world.addContactMaterial(
      new CANNON.ContactMaterial(this.defaultMaterial, this.cubeMaterial, {
        friction: 0.45,
        restitution: 0.32,
      })
    );

    // Player horizontal AABB colliders: { minX, maxX, minZ, maxZ, minY, maxY, enabled, tag }
    this.playerColliders = [];
    this.staticBodies = [];
  }

  /**
   * Adds a static box collider to both cannon-es and (optionally) player AABB list.
   */
  addStaticBox({
    x,
    y,
    z,
    width,
    height,
    depth,
    blocksPlayer = true,
    tag = 'static',
  }) {
    const shape = new CANNON.Box(
      new CANNON.Vec3(width / 2, height / 2, depth / 2)
    );
    const body = new CANNON.Body({
      mass: 0,
      material: this.defaultMaterial,
      shape,
      position: new CANNON.Vec3(x, y, z),
    });
    this.world.addBody(body);
    this.staticBodies.push(body);

    let colliderRecord = null;
    if (blocksPlayer) {
      colliderRecord = {
        minX: x - width / 2,
        maxX: x + width / 2,
        minY: y - height / 2,
        maxY: y + height / 2,
        minZ: z - depth / 2,
        maxZ: z + depth / 2,
        enabled: true,
        tag,
        body,
      };
      this.playerColliders.push(colliderRecord);
    }

    return { body, colliderRecord };
  }

  /**
   * Creates a dynamic box body for the Rubik's cube.
   */
  createCubeBody(halfExtent, initialPos) {
    const shape = new CANNON.Box(
      new CANNON.Vec3(halfExtent, halfExtent, halfExtent)
    );
    const body = new CANNON.Body({
      mass: 0.35,
      material: this.cubeMaterial,
      shape,
      position: new CANNON.Vec3(initialPos.x, initialPos.y, initialPos.z),
      linearDamping: 0.12,
      angularDamping: 0.18,
    });
    this.world.addBody(body);
    return body;
  }

  step(dt) {
    const clampedDt = Math.min(dt, 0.05);
    this.world.step(1 / 60, clampedDt, 4);
  }

  /**
   * Resolves player horizontal circle/AABB collision against active colliders.
   */
  resolvePlayerHorizontal(pos, radius = 0.38, playerBottomY = 0, playerHeight = 1.7) {
    const playerTopY = playerBottomY + playerHeight;
    for (const c of this.playerColliders) {
      if (!c.enabled) continue;
      if (playerTopY <= c.minY + 0.05 || playerBottomY >= c.maxY - 0.05) continue;

      const closestX = THREE.MathUtils.clamp(pos.x, c.minX, c.maxX);
      const closestZ = THREE.MathUtils.clamp(pos.z, c.minZ, c.maxZ);
      const dx = pos.x - closestX;
      const dz = pos.z - closestZ;
      const distSq = dx * dx + dz * dz;

      if (distSq < radius * radius) {
        const dist = Math.sqrt(distSq);
        if (dist > 0.0001) {
          const push = radius - dist;
          pos.x += (dx / dist) * push;
          pos.z += (dz / dist) * push;
        } else {
          // Inside box fallback: push out along shallowest axis
          const penLeft = Math.abs(pos.x - c.minX);
          const penRight = Math.abs(c.maxX - pos.x);
          const penFront = Math.abs(pos.z - c.minZ);
          const penBack = Math.abs(c.maxZ - pos.z);
          const minPen = Math.min(penLeft, penRight, penFront, penBack);
          if (minPen === penLeft) pos.x = c.minX - radius;
          else if (minPen === penRight) pos.x = c.maxX + radius;
          else if (minPen === penFront) pos.z = c.minZ - radius;
          else pos.z = c.maxZ + radius;
        }
      }
    }
  }
}
