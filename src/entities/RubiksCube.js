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
import * as CANNON from 'cannon-es';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const FACE_DEFS = [
  { id: 'U', normal: new THREE.Vector3(0, 1, 0), color: 0xf8fafc, axis: 'y', val: 1 },
  { id: 'D', normal: new THREE.Vector3(0, -1, 0), color: 0xfacc15, axis: 'y', val: -1 },
  { id: 'R', normal: new THREE.Vector3(1, 0, 0), color: 0xdc2626, axis: 'x', val: 1 },
  { id: 'L', normal: new THREE.Vector3(-1, 0, 0), color: 0xf97316, axis: 'x', val: -1 },
  { id: 'F', normal: new THREE.Vector3(0, 0, 1), color: 0x16a34a, axis: 'z', val: 1 },
  { id: 'B', normal: new THREE.Vector3(0, 0, -1), color: 0x2563eb, axis: 'z', val: -1 },
];

const MOVE_TABLE = {
  U: { axis: 'y', slice: 1, dir: -1 },
  D: { axis: 'y', slice: -1, dir: 1 },
  R: { axis: 'x', slice: 1, dir: -1 },
  L: { axis: 'x', slice: -1, dir: 1 },
  F: { axis: 'z', slice: 1, dir: -1 },
  B: { axis: 'z', slice: -1, dir: 1 },
};

/**
 * Interactive 3x3 Rubik's Cube simulator built from 26 procedural cubies
 * with cannon-es rigid body support for placing and throwing.
 */
export class RubiksCube {
  constructor(scene, physics, initialPosition, onFirstMoveCallback, onSolvedCallback) {
    this.scene = scene;
    this.physics = physics;
    this.onFirstMove = onFirstMoveCallback;
    this.onSolved = onSolvedCallback;

    this.stepSize = 0.06;
    this.cubieSize = 0.056;
    this.halfExtent = this.stepSize * 1.5; // 0.09m -> 18cm cube

    this.root = new THREE.Group();
    this.root.position.copy(initialPosition);
    this.scene.add(this.root);

    this.pivot = new THREE.Group();
    this.root.add(this.pivot);

    this.cubies = [];
    this.stickers = [];
    this.pickables = [];

    // State: 'WORLD' | 'HELD'
    this.holdState = 'WORLD';
    this.remoteControlled = false;
    this._remoteTargetPos = initialPosition.clone();
    this._remoteTargetQuat = new THREE.Quaternion();
    this.onLayerMove = null;
    this.inspectQuat = new THREE.Quaternion();
    this.inspectQuat.setFromEuler(new THREE.Euler(0.35, -0.45, 0));

    // Move animation queue
    this.moveQueue = [];
    this.activeMove = null;
    this.hasScrambledSinceLastSolve = false;
    this.firstMoveFired = false;

    this._buildCubies();

    // Cannon-es rigid body
    this.body = this.physics.createCubeBody(this.halfExtent, initialPosition);
  }

  _buildCubies() {
    const bodyGeo = new RoundedBoxGeometry(
      this.cubieSize,
      this.cubieSize,
      this.cubieSize,
      3,
      0.006
    );
    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0x111827,
      roughness: 0.35,
      metalness: 0.1,
    });

    const stickerGeo = new THREE.PlaneGeometry(
      this.cubieSize * 0.8,
      this.cubieSize * 0.8
    );

    const stickerMaterials = {};
    for (const f of FACE_DEFS) {
      stickerMaterials[f.id] = new THREE.MeshStandardMaterial({
        color: f.color,
        roughness: 0.25,
        metalness: 0.05,
      });
    }

    for (let x = -1; x <= 1; x++) {
      for (let y = -1; y <= 1; y++) {
        for (let z = -1; z <= 1; z++) {
          if (x === 0 && y === 0 && z === 0) continue;

          const cubie = new THREE.Group();
          cubie.position.set(
            x * this.stepSize,
            y * this.stepSize,
            z * this.stepSize
          );

          const coreMesh = new THREE.Mesh(bodyGeo, bodyMat);
          coreMesh.castShadow = true;
          coreMesh.receiveShadow = true;
          coreMesh.userData = { interactType: 'rubik', cubie };
          cubie.add(coreMesh);
          this.pickables.push(coreMesh);

          const coords = { x, y, z };
          for (const f of FACE_DEFS) {
            if (coords[f.axis] === f.val) {
              const sticker = new THREE.Mesh(stickerGeo, stickerMaterials[f.id]);
              const offset = this.cubieSize / 2 + 0.0008;
              sticker.position.copy(f.normal).multiplyScalar(offset);
              sticker.quaternion.setFromUnitVectors(
                new THREE.Vector3(0, 0, 1),
                f.normal
              );
              sticker.userData = {
                interactType: 'rubik',
                cubie,
                colorId: f.id,
                baseNormal: f.normal.clone(),
              };
              cubie.add(sticker);
              this.stickers.push(sticker);
              this.pickables.push(sticker);
            }
          }

          this.root.add(cubie);
          this.cubies.push(cubie);
        }
      }
    }
  }

  /**
   * Picks up the cube into the player's hands.
   */
  /* AI FIX - When player A is currently holding a rubik
  When another player (take player B) is snatching the rubik
  The snatching player will be unable to move and the rubik's behavior is weird
  Ensure smoothness between individuals rubik wielding alterization

  PS: Allow snatching with clean ownership transfer - Player B smoothly takes the Rubik from Player A, Player A cleanly drops back to Explore mode with a toast notification, and race conditions are prevented via server epoch + state invariants. */
  pickUp() {
    this.remoteControlled = false;
    this.holdState = 'HELD';
    this.body.type = CANNON.Body.KINEMATIC;
    this.body.collisionResponse = false;
    this.body.velocity.setZero();
    this.body.angularVelocity.setZero();
    this.body.sleep();
    // Preserve current visual tilt nicely or reset to readable angle
    this.inspectQuat.setFromEuler(new THREE.Euler(0.32, -0.45, 0));
  }

  /**
   * Places the cube neatly onto a surface point + normal.
   */
  placeAt(worldPos, surfaceNormal) {
    this.holdState = 'WORLD';
    const pos = worldPos
      .clone()
      .addScaledVector(surfaceNormal, this.halfExtent + 0.003);

    this.body.type = CANNON.Body.DYNAMIC;
    this.body.mass = 0.35;
    this.body.updateMassProperties();
    this.body.collisionResponse = true;
    this.body.wakeUp();
    this.body.position.set(pos.x, pos.y, pos.z);
    this.body.velocity.setZero();
    this.body.angularVelocity.setZero();

    // Keep upright yaw from current cube orientation
    const euler = new THREE.Euler().setFromQuaternion(this.root.quaternion, 'YXZ');
    const flatQuat = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(0, euler.y, 0)
    );
    this.body.quaternion.set(flatQuat.x, flatQuat.y, flatQuat.z, flatQuat.w);

    this.root.position.copy(pos);
    this.root.quaternion.copy(flatQuat);
    /* AI FIX - When player A is currently holding a rubik
    When another player (take player B) is snatching the rubik
    The snatching player will be unable to move and the rubik's behavior is weird
    Ensure smoothness between individuals rubik wielding alterization

    PS: Allow snatching with clean ownership transfer - Player B smoothly takes the Rubik from Player A, Player A cleanly drops back to Explore mode with a toast notification, and race conditions are prevented via server epoch + state invariants. */
    this._remoteTargetPos.copy(pos);
    this._remoteTargetQuat.copy(flatQuat);
  }

  /**
   * Throws the cube forward with physics impulse and spin.
   */
  /* AI FIX - When player A is currently holding a rubik
  When another player (take player B) is snatching the rubik
  The snatching player will be unable to move and the rubik's behavior is weird
  Ensure smoothness between individuals rubik wielding alterization

  PS: Allow snatching with clean ownership transfer - Player B smoothly takes the Rubik from Player A, Player A cleanly drops back to Explore mode with a toast notification, and race conditions are prevented via server epoch + state invariants. */
  throwFrom(originPos, forwardDir, power = 10.5) {
    this.remoteControlled = false;
    this.holdState = 'WORLD';
    this.body.type = CANNON.Body.DYNAMIC;
    this.body.mass = 0.35;
    this.body.updateMassProperties();
    this.body.collisionResponse = true;
    this.body.wakeUp();

    this.body.position.set(originPos.x, originPos.y, originPos.z);
    this.body.quaternion.set(
      this.root.quaternion.x,
      this.root.quaternion.y,
      this.root.quaternion.z,
      this.root.quaternion.w
    );
    this.root.position.copy(originPos);
    this._remoteTargetPos.copy(originPos);
    this._remoteTargetQuat.copy(this.root.quaternion);

    this.body.velocity.set(
      forwardDir.x * power,
      forwardDir.y * power + 2.2,
      forwardDir.z * power
    );
    this.body.angularVelocity.set(
      (Math.random() - 0.5) * 14,
      (Math.random() - 0.5) * 14,
      (Math.random() - 0.5) * 14
    );
  }

  /**
   * Enqueues a layer rotation move.
   */
  enqueueMove(axis, slice, dir, duration = 0.16, isScramble = false) {
    this.moveQueue.push({ axis, slice, dir, duration, isScramble });
  }

  /**
   * Executes a standard notation move like 'R', "U'", 'F'.
   */
  enqueueNotation(notation) {
    const base = notation[0].toUpperCase();
    const prime = notation.includes("'");
    const spec = MOVE_TABLE[base];
    if (!spec) return;
    this.enqueueMove(spec.axis, spec.slice, prime ? -spec.dir : spec.dir, 0.16, false);
  }

  /**
   * Scrambles the cube cleanly and returns the scramble notation string.
   */
  scramble(count = 18) {
    // Finish any pending move immediately first
    this._flushPendingMovesInstant();

    const faces = ['U', 'D', 'L', 'R', 'F', 'B'];
    const modifiers = ['', "'"];
    const seq = [];
    let lastFace = '';

    for (let i = 0; i < count; i++) {
      let f = faces[Math.floor(Math.random() * faces.length)];
      while (f === lastFace) {
        f = faces[Math.floor(Math.random() * faces.length)];
      }
      lastFace = f;
      const mod = modifiers[Math.floor(Math.random() * modifiers.length)];
      seq.push(f + mod);

      const spec = MOVE_TABLE[f];
      const dir = mod === "'" ? -spec.dir : spec.dir;
      this._applyMoveInstant(spec.axis, spec.slice, dir);
    }

    this.hasScrambledSinceLastSolve = true;
    this.firstMoveFired = false;
    return seq.join(' ');
  }

  /**
   * Applies an exact scramble sequence string (e.g. "R U' F ...") received over network.
   */
  applyScrambleSequence(seqStr) {
    this._flushPendingMovesInstant();
    const tokens = String(seqStr || '').trim().split(/\s+/).filter(Boolean);
    for (const token of tokens) {
      const base = token[0]?.toUpperCase();
      const prime = token.includes("'");
      const spec = MOVE_TABLE[base];
      if (!spec) continue;
      this._applyMoveInstant(spec.axis, spec.slice, prime ? -spec.dir : spec.dir);
    }
    this.hasScrambledSinceLastSolve = true;
    this.firstMoveFired = false;
  }

  /**
   * Switches local physics body between KINEMATIC (when another player owns the cube)
   * and DYNAMIC (when released back to the world).
   */
  /* AI FIX - When player A is currently holding a rubik
  When another player (take player B) is snatching the rubik
  The snatching player will be unable to move and the rubik's behavior is weird
  Ensure smoothness between individuals rubik wielding alterization

  PS: Allow snatching with clean ownership transfer - Player B smoothly takes the Rubik from Player A, Player A cleanly drops back to Explore mode with a toast notification, and race conditions are prevented via server epoch + state invariants. */
  setRemoteControlled(isRemote) {
    this.remoteControlled = Boolean(isRemote);
    if (this.remoteControlled) {
      this.holdState = 'WORLD';
      this._remoteTargetPos.copy(this.root.position);
      this._remoteTargetQuat.copy(this.root.quaternion);
      this.body.type = CANNON.Body.KINEMATIC;
      this.body.collisionResponse = false;
      this.body.velocity.setZero();
      this.body.angularVelocity.setZero();
      this.body.sleep();
    } else if (this.holdState === 'WORLD') {
      this.body.type = CANNON.Body.DYNAMIC;
      this.body.mass = 0.35;
      this.body.updateMassProperties();
      this.body.collisionResponse = true;
      this.body.position.set(this.root.position.x, this.root.position.y, this.root.position.z);
      this.body.quaternion.set(
        this.root.quaternion.x,
        this.root.quaternion.y,
        this.root.quaternion.z,
        this.root.quaternion.w
      );
      this.body.wakeUp();
    }
  }

  applyRemotePose(positionArr, quaternionArr) {
    if (Array.isArray(positionArr) && positionArr.length === 3) {
      this._remoteTargetPos.set(positionArr[0], positionArr[1], positionArr[2]);
    }
    if (Array.isArray(quaternionArr) && quaternionArr.length === 4) {
      this._remoteTargetQuat.set(
        quaternionArr[0],
        quaternionArr[1],
        quaternionArr[2],
        quaternionArr[3]
      );
    }
  }

  /**
   * Resets the Rubik's cube back to solved state.
   */
  resetSolved() {
    this._flushPendingMovesInstant();
    for (const c of this.cubies) {
      this.root.remove(c);
    }
    this.cubies = [];
    this.stickers = [];
    this.pickables = [];
    this._buildCubies();
    this.hasScrambledSinceLastSolve = false;
    this.firstMoveFired = false;
  }

  /**
   * Computes a layer move from a raycast hit on the cube + 2D screen drag vector.
   */
  triggerDragMove(hitObject, hitFaceNormal, dragDx, dragDy, camera) {
    if (!hitObject || !hitObject.userData || !hitObject.userData.cubie) return false;
    const cubie = hitObject.userData.cubie;

    // Convert hit normal from hitObject local space -> cube root local space
    const worldNormal = hitFaceNormal
      .clone()
      .transformDirection(hitObject.matrixWorld);
    const rootInvQuat = this.root.quaternion.clone().invert();
    const localNormal = worldNormal.applyQuaternion(rootInvQuat);

    // Snap to dominant cube axis
    const ax = Math.abs(localNormal.x);
    const ay = Math.abs(localNormal.y);
    const az = Math.abs(localNormal.z);
    const snappedNormal = new THREE.Vector3();
    if (ax >= ay && ax >= az) snappedNormal.set(Math.sign(localNormal.x), 0, 0);
    else if (ay >= ax && ay >= az) snappedNormal.set(0, Math.sign(localNormal.y), 0);
    else snappedNormal.set(0, 0, Math.sign(localNormal.z));

    // Candidate tangent axes perpendicular to snappedNormal
    const tangents = [];
    if (snappedNormal.x === 0) tangents.push(new THREE.Vector3(1, 0, 0));
    if (snappedNormal.y === 0) tangents.push(new THREE.Vector3(0, 1, 0));
    if (snappedNormal.z === 0) tangents.push(new THREE.Vector3(0, 0, 1));

    const cubeWorldPos = new THREE.Vector3();
    this.root.getWorldPosition(cubeWorldPos);
    const originNDC = cubeWorldPos.clone().project(camera);

    const dragVec = new THREE.Vector2(dragDx, -dragDy).normalize();
    let bestTangent = null;
    let bestDot = -Infinity;

    for (const t of tangents) {
      for (const sign of [1, -1]) {
        const localT = t.clone().multiplyScalar(sign);
        const worldT = localT.clone().applyQuaternion(this.root.quaternion);
        const tipNDC = cubeWorldPos.clone().addScaledVector(worldT, 0.2).project(camera);
        const screenDir = new THREE.Vector2(
          tipNDC.x - originNDC.x,
          tipNDC.y - originNDC.y
        );
        if (screenDir.lengthSq() < 1e-8) continue;
        screenDir.normalize();
        const dot = dragVec.dot(screenDir);
        if (dot > bestDot) {
          bestDot = dot;
          bestTangent = localT;
        }
      }
    }

    if (!bestTangent) return false;

    // Cross(normal, tangent) yields exact rotation axis & sign
    const rotAxisVec = new THREE.Vector3().crossVectors(snappedNormal, bestTangent);
    let axis = 'x';
    let dir = 1;
    if (Math.abs(rotAxisVec.x) > 0.5) {
      axis = 'x';
      dir = Math.sign(rotAxisVec.x);
    } else if (Math.abs(rotAxisVec.y) > 0.5) {
      axis = 'y';
      dir = Math.sign(rotAxisVec.y);
    } else {
      axis = 'z';
      dir = Math.sign(rotAxisVec.z);
    }

    const slice = Math.round(cubie.position[axis] / this.stepSize);
    this.enqueueMove(axis, slice, dir, 0.16, false);
    if (this.onLayerMove) {
      this.onLayerMove({ axis, slice, dir });
    }
    return true;
  }

  /**
   * Rotates the whole cube in hand when inspecting via right-drag.
   */
  rotateInspection(deltaX, deltaY, camera) {
    const camUp = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
    const camRight = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);

    const qYaw = new THREE.Quaternion().setFromAxisAngle(camUp, deltaX * 0.008);
    const qPitch = new THREE.Quaternion().setFromAxisAngle(camRight, deltaY * 0.008);

    // Apply in world-camera relative space mapped into camera local
    const invCam = camera.quaternion.clone().invert();
    const localDelta = invCam
      .clone()
      .multiply(qYaw)
      .multiply(qPitch)
      .multiply(camera.quaternion);
    this.inspectQuat.premultiply(localDelta).normalize();
  }

  _flushPendingMovesInstant() {
    if (this.activeMove) {
      this._finishActiveMove();
    }
    while (this.moveQueue.length > 0) {
      const m = this.moveQueue.shift();
      this._applyMoveInstant(m.axis, m.slice, m.dir);
    }
  }

  _applyMoveInstant(axis, slice, dir) {
    const sliceCubies = this.cubies.filter(
      (c) => Math.round(c.position[axis] / this.stepSize) === slice
    );
    this.pivot.rotation.set(0, 0, 0);
    this.pivot.updateMatrixWorld(true);
    for (const c of sliceCubies) {
      this.pivot.attach(c);
    }
    this.pivot.rotation[axis] = dir * (Math.PI / 2);
    this.pivot.updateMatrixWorld(true);
    for (const c of sliceCubies) {
      this.root.attach(c);
      this._snapCubie(c);
    }
    this.pivot.rotation.set(0, 0, 0);
  }

  _startNextMove() {
    if (this.activeMove || this.moveQueue.length === 0) return;
    const move = this.moveQueue.shift();

    if (!move.isScramble && this.hasScrambledSinceLastSolve && !this.firstMoveFired) {
      this.firstMoveFired = true;
      if (this.onFirstMove) this.onFirstMove();
    }

    const sliceCubies = this.cubies.filter(
      (c) => Math.round(c.position[move.axis] / this.stepSize) === move.slice
    );

    this.pivot.rotation.set(0, 0, 0);
    this.pivot.updateMatrixWorld(true);
    for (const c of sliceCubies) {
      this.pivot.attach(c);
    }

    this.activeMove = {
      ...move,
      elapsed: 0,
      targetAngle: move.dir * (Math.PI / 2),
      cubies: sliceCubies,
    };
  }

  _finishActiveMove() {
    if (!this.activeMove) return;
    const { axis, targetAngle, cubies, isScramble } = this.activeMove;

    this.pivot.rotation[axis] = targetAngle;
    this.pivot.updateMatrixWorld(true);

    for (const c of cubies) {
      this.root.attach(c);
      this._snapCubie(c);
    }
    this.pivot.rotation.set(0, 0, 0);
    this.activeMove = null;

    if (!isScramble && this.hasScrambledSinceLastSolve && this.isSolved()) {
      this.hasScrambledSinceLastSolve = false;
      this.firstMoveFired = false;
      if (this.onSolved) this.onSolved();
    }
  }

  _snapCubie(cubie) {
    cubie.position.set(
      Math.round(cubie.position.x / this.stepSize) * this.stepSize,
      Math.round(cubie.position.y / this.stepSize) * this.stepSize,
      Math.round(cubie.position.z / this.stepSize) * this.stepSize
    );

    // Snap basis vectors of rotation matrix to nearest exact axis (-1, 0, 1)
    const m = new THREE.Matrix4().makeRotationFromQuaternion(cubie.quaternion);
    const e = m.elements;
    for (let i = 0; i < 16; i++) {
      if (i % 4 === 3 || i >= 12) continue;
      e[i] = Math.abs(e[i]) > 0.5 ? Math.sign(e[i]) : 0;
    }
    cubie.quaternion.setFromRotationMatrix(m).normalize();
  }

  /**
   * Checks whether all 6 outer faces each have 9 stickers of the same color.
   */
  isSolved() {
    const faceColors = {
      '+x': new Set(),
      '-x': new Set(),
      '+y': new Set(),
      '-y': new Set(),
      '+z': new Set(),
      '-z': new Set(),
    };

    const rootInvQuat = this.root.quaternion.clone().invert();
    this.root.updateMatrixWorld(true);

    for (const s of this.stickers) {
      const worldN = new THREE.Vector3(0, 0, 1).transformDirection(s.matrixWorld);
      const localN = worldN.applyQuaternion(rootInvQuat);

      let key = '';
      if (Math.abs(localN.x) > 0.7) key = localN.x > 0 ? '+x' : '-x';
      else if (Math.abs(localN.y) > 0.7) key = localN.y > 0 ? '+y' : '-y';
      else if (Math.abs(localN.z) > 0.7) key = localN.z > 0 ? '+z' : '-z';

      if (key) {
        faceColors[key].add(s.userData.colorId);
      }
    }

    return Object.values(faceColors).every((set) => set.size === 1);
  }

  update(dt, camera, isPlayMode) {
    // Animate active layer turn
    if (!this.activeMove && this.moveQueue.length > 0) {
      this._startNextMove();
    }

    if (this.activeMove) {
      this.activeMove.elapsed += dt;
      const t = Math.min(1, this.activeMove.elapsed / this.activeMove.duration);
      const eased = 1 - Math.pow(1 - t, 3);
      this.pivot.rotation[this.activeMove.axis] =
        this.activeMove.targetAngle * eased;

      if (t >= 1) {
        this._finishActiveMove();
      }
    }

    // Sync world/held transform
    if (this.remoteControlled) {
      const t = Math.min(1, dt * 16);
      this.root.position.lerp(this._remoteTargetPos, t);
      this.root.quaternion.slerp(this._remoteTargetQuat, t);
      this.body.position.set(this.root.position.x, this.root.position.y, this.root.position.z);
      this.body.quaternion.set(
        this.root.quaternion.x,
        this.root.quaternion.y,
        this.root.quaternion.z,
        this.root.quaternion.w
      );
    } else if (this.holdState === 'HELD') {
      // In Play Mode (cursor unlocked): center in front of camera; in Walk Mode: comfortable right-hand hold
      const offset = isPlayMode
        ? new THREE.Vector3(0, -0.02, -0.52)
        : new THREE.Vector3(0.26, -0.18, -0.48);

      const targetPos = offset.applyQuaternion(camera.quaternion).add(camera.position);
      const targetQuat = camera.quaternion.clone().multiply(this.inspectQuat);

      this.root.position.lerp(targetPos, Math.min(1, dt * 16));
      this.root.quaternion.slerp(targetQuat, Math.min(1, dt * 16));
    } else {
      this.root.position.set(
        this.body.position.x,
        this.body.position.y,
        this.body.position.z
      );
      this.root.quaternion.set(
        this.body.quaternion.x,
        this.body.quaternion.y,
        this.body.quaternion.z,
        this.body.quaternion.w
      );
    }
  }
}
