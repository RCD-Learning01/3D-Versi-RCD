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

const Y_AXIS = new CANNON.Vec3(0, 1, 0);

/**
 * Manages the cannon-es physics simulation for dynamic objects (Rubik's cube)
 * and static world colliders (floors, walls, desks, doors, outdoor ground),
 * plus 2D OBB collision helpers for the first-person player so rotated houses
 * and furniture collide accurately without invisible walls.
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

    // Player horizontal 2D OBB colliders
    this.playerColliders = [];
    this.staticBodies = [];
    this.dynamicBodies = [];
  }

  /**
   * Adds a static box collider (supports rotationY) to cannon-es and optionally player OBB list.
   * Returns a handle `{ body, colliderRecord, ownerId }` that can be updated or removed.
   */
  addStaticBox({
    x,
    y,
    z,
    width,
    height,
    depth,
    rotationY = 0,
    blocksPlayer = true,
    tag = 'static',
    ownerId = null,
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
    if (rotationY !== 0) {
      body.quaternion.setFromAxisAngle(Y_AXIS, rotationY);
    }
    this.world.addBody(body);
    this.staticBodies.push(body);

    const record = {
      body,
      colliderRecord: null,
      ownerId,
      tag,
    };

    if (blocksPlayer) {
      const cosR = Math.cos(rotationY);
      const sinR = Math.sin(rotationY);
      record.colliderRecord = {
        cx: x,
        cz: z,
        halfW: width / 2,
        halfD: depth / 2,
        minY: y - height / 2,
        maxY: y + height / 2,
        rotationY,
        cosR,
        sinR,
        enabled: true,
        tag,
        ownerId,
        body,
      };
      this.playerColliders.push(record.colliderRecord);
    }

    return record;
  }

  /**
   * Updates position, rotationY, vertical span, or enabled state of an existing static box handle.
   */
  updateStaticBox(record, { x, y, z, rotationY, height, enabled, collisionResponse } = {}) {
    if (!record) return;
    const { body, colliderRecord } = record;

    if (body) {
      const nx = x !== undefined ? x : body.position.x;
      const ny = y !== undefined ? y : body.position.y;
      const nz = z !== undefined ? z : body.position.z;
      body.position.set(nx, ny, nz);

      if (rotationY !== undefined) {
        body.quaternion.setFromAxisAngle(Y_AXIS, rotationY);
      }
      if (enabled !== undefined && collisionResponse === undefined) {
        body.collisionResponse = enabled;
      }
      if (collisionResponse !== undefined) {
        body.collisionResponse = collisionResponse;
      }
    }

    if (colliderRecord) {
      if (x !== undefined) colliderRecord.cx = x;
      if (z !== undefined) colliderRecord.cz = z;
      if (y !== undefined) {
        const halfH = height !== undefined ? height / 2 : (colliderRecord.maxY - colliderRecord.minY) / 2;
        colliderRecord.minY = y - halfH;
        colliderRecord.maxY = y + halfH;
      }
      if (rotationY !== undefined) {
        colliderRecord.rotationY = rotationY;
        colliderRecord.cosR = Math.cos(rotationY);
        colliderRecord.sinR = Math.sin(rotationY);
      }
      if (enabled !== undefined) {
        colliderRecord.enabled = enabled;
      }
    }

    this.wakeDynamicBodies();
  }

  /**
   * Removes a single static box collider handle cleanly.
   */
  removeStaticBox(record) {
    if (!record) return;
    if (record.body) {
      this.world.removeBody(record.body);
      const bodyIdx = this.staticBodies.indexOf(record.body);
      if (bodyIdx !== -1) this.staticBodies.splice(bodyIdx, 1);
    }
    if (record.colliderRecord) {
      const colIdx = this.playerColliders.indexOf(record.colliderRecord);
      if (colIdx !== -1) this.playerColliders.splice(colIdx, 1);
    }
    this.wakeDynamicBodies();
  }

  /**
   * Removes all static colliders belonging to a specific entity ownerId.
   */
  removeOwnerColliders(ownerId) {
    if (!ownerId) return;
    const toRemove = this.playerColliders
      .filter((c) => c.ownerId === ownerId)
      .map((c) => ({ body: c.body, colliderRecord: c }));

    for (const r of toRemove) {
      if (r.body) {
        this.world.removeBody(r.body);
        const bodyIdx = this.staticBodies.indexOf(r.body);
        if (bodyIdx !== -1) this.staticBodies.splice(bodyIdx, 1);
      }
      const colIdx = this.playerColliders.indexOf(r.colliderRecord);
      if (colIdx !== -1) this.playerColliders.splice(colIdx, 1);
    }
    this.wakeDynamicBodies();
  }

  /**
   * Wakes sleeping dynamic bodies (e.g. Rubik's cube) when support geometry moves or disappears.
   */
  wakeDynamicBodies() {
    for (const body of this.dynamicBodies) {
      if (body.type === CANNON.Body.DYNAMIC) {
        body.wakeUp();
      }
    }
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
    this.dynamicBodies.push(body);
    return body;
  }

  step(dt) {
    const clampedDt = Math.min(dt, 0.05);
    this.world.step(1 / 60, clampedDt, 4);
  }

  /**
   * Resolves player horizontal circle vs. 2D OBB collision against active colliders.
   * Transforms player (x, z) into box local space via -rotationY, clamps to half extents,
   * then rotates the push vector back to world space.
   */
  resolvePlayerHorizontal(pos, radius = 0.38, playerBottomY = 0, playerHeight = 1.7) {
    const playerTopY = playerBottomY + playerHeight;
    for (const c of this.playerColliders) {
      if (!c.enabled) continue;
      if (playerTopY <= c.minY + 0.05 || playerBottomY >= c.maxY - 0.05) continue;

      const rx = pos.x - c.cx;
      const rz = pos.z - c.cz;

      // World -> local (inverse Y rotation: Three.js/Cannon +Y rotates +Z toward +X)
      const lx = rx * c.cosR - rz * c.sinR;
      const lz = rx * c.sinR + rz * c.cosR;

      const closestX = THREE.MathUtils.clamp(lx, -c.halfW, c.halfW);
      const closestZ = THREE.MathUtils.clamp(lz, -c.halfD, c.halfD);

      const dlx = lx - closestX;
      const dlz = lz - closestZ;
      const distSq = dlx * dlx + dlz * dlz;

      if (distSq < radius * radius) {
        let plx = 0;
        let plz = 0;
        const dist = Math.sqrt(distSq);

        if (dist > 0.0001) {
          const push = radius - dist;
          plx = (dlx / dist) * push;
          plz = (dlz / dist) * push;
        } else {
          // Inside box fallback: push out along shallowest local axis
          const penLeft = Math.abs(lx + c.halfW);
          const penRight = Math.abs(c.halfW - lx);
          const penFront = Math.abs(lz + c.halfD);
          const penBack = Math.abs(c.halfD - lz);
          const minPen = Math.min(penLeft, penRight, penFront, penBack);

          if (minPen === penLeft) plx = (-c.halfW - radius) - lx;
          else if (minPen === penRight) plx = (c.halfW + radius) - lx;
          else if (minPen === penFront) plz = (-c.halfD - radius) - lz;
          else plz = (c.halfD + radius) - lz;
        }

        // Local push -> world push (+rotationY)
        pos.x += plx * c.cosR + plz * c.sinR;
        pos.z += -plx * c.sinR + plz * c.cosR;
      }
    }
  }
}
