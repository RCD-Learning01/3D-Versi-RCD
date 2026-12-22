/* AIGEN -
Tolong buatkan saya implementasi mobil yang dapat digunakan oleh pemain. mobil berada dalam folder honda-civic. Buatkan kontrolnya sebagai berikut:
w = maju
s = berhenti/mundur
a = belok kiri
d = belok kanan
e = masuk/keluar
p = handbrake

Pastikan juga roda kendaraan bergerak mengikuti input keyboard, sehingga saat kendaraan berbelok, rodanya bergerak menuju arah yang dituju.
Gunakan library threejs dan sesuaikan kode dengan struktur project yang sudah ada. Untuk kendaraan saat ini hanya bisa dispawn dengan menu build. */
import * as THREE from 'three';
import civicGlbUrl from '../../honda-civic-type-r-low-poly-stylized/source/Honda Civic Type R FL5.glb?url';
import { BaseEntity } from './BaseEntity.js';
import { ENTITY_TYPES, WORLD_CONFIG } from '../world/WorldConfig.js';
import { AssetLoader } from '../core/AssetLoader.js';

const _tmpProbe = new THREE.Vector3();
const _tmpBox = new THREE.Box3();
const _tmpSize = new THREE.Vector3();
const _tmpCenter = new THREE.Vector3();

/**
 * Drivable Honda Civic Type R FL5 entity loaded from GLB.
 * Local coordinate convention (verified from GLB):
 *   +Z = forward (nose), +Y = up, +X = left side, -X = right side.
 *
 * Supports:
 * - W: maju (accelerate forward)
 * - S: berhenti / mundur (brake if moving forward, reverse when stopped)
 * - A / D: belok kiri / kanan (front wheels steer around true tire center)
 * - P: handbrake (strong brake + locks rear wheels from spinning)
 * - E: masuk / keluar (handled by main.js via getChaseCameraPose / getExitPose)
 */
export class HondaCivicEntity extends BaseEntity {
  constructor(data, physics, assetLoader) {
    const spec = ENTITY_TYPES.car_honda_civic;
    super(
      {
        id: data.id,
        type: 'car_honda_civic',
        category: spec.category,
        parentId: data.parentId || null,
        props: {
          label: data.props?.label ?? 'Honda Civic Type R',
        },
        footprint: spec.footprint,
      },
      physics
    );

    this.assetLoader = assetLoader;
    this._ghostValid = true;
    this._isDriven = false;

    // Driving physics state
    this.speed = 0; // m/s along local +Z
    this.steerAngle = 0; // rad (+ = left / +X, - = right / -X)
    this.handbrakeActive = false;
    this._frontWheelSpin = 0;
    this._rearWheelSpin = 0;

    // Vehicle tuning
    this.maxForwardSpeed = 18.0;
    this.maxReverseSpeed = 6.5;
    this.accel = 9.5;
    this.reverseAccel = 6.0;
    this.brakeDecel = 18.0;
    this.handbrakeDecel = 24.0;
    this.coastDrag = 3.8;
    this.maxSteerAngle = THREE.MathUtils.degToRad(32);
    this.minHighSpeedSteerAngle = THREE.MathUtils.degToRad(11);
    this.steerSpeedLow = 4.0;
    this.steerSpeedHigh = 0.95;
    this.steerReturnSpeedLow = 5.2;
    this.steerReturnSpeedHigh = 2.2;

    // Dimensions updated automatically from GLB after load
    this.wheelRadius = 0.338;
    this.wheelbase = 2.742;

    // Wheel rigs: front has steer pivot + spin child; rear has spin group
    this.frontSteerPivots = [];
    this.frontSpinGroups = [];
    this.rearSpinGroups = [];

    // Body collider (synced with BaseEntity; blocks player on foot & Rubik)
    this.defineLocalCollider({
      x: 0,
      y: 0.72,
      z: 0.14,
      w: 2.02,
      h: 1.4,
      d: 4.5,
      blocksPlayer: true,
      tag: 'vehicle',
    });

    this.group.position.fromArray(data.position || [0, 0, 0]);
    this.group.rotation.y = data.rotationY || 0;

    this._loadModel();
  }

  setGhostMode(active, valid = true) {
    this._ghostValid = valid;
    super.setGhostMode(active, valid);
  }

  setDriven(active) {
    this._isDriven = active;
    if (!active) {
      this.handbrakeActive = false;
    }
  }

  async _loadModel() {
    try {
      const gltf = await this.assetLoader.loadGLTF(civicGlbUrl);
      const modelRoot = gltf.scene;

      // Mark shared resources so disposing one car doesn't destroy cached GPU assets
      modelRoot.traverse((child) => {
        if (child.isMesh) {
          child.castShadow = true;
          child.receiveShadow = true;
          if (child.geometry) AssetLoader.markShared(child.geometry);
          const mats = Array.isArray(child.material) ? child.material : [child.material];
          for (const m of mats) {
            if (m) AssetLoader.markShared(m);
          }
          this.registerInteractable(child, 'vehicle');
        }
      });

      this._setupWheelRigs(modelRoot);

      // Ground tires flush on y = 0
      modelRoot.updateMatrixWorld(true);
      _tmpBox.setFromObject(modelRoot);
      if (Number.isFinite(_tmpBox.min.y)) {
        modelRoot.position.y -= _tmpBox.min.y;
      }

      this.group.add(modelRoot);

      // If GLB finished loading while in BUILD_PLACE ghost preview, apply ghost styling
      if (this._isGhost) {
        if (!this._savedMaterials) this._savedMaterials = new Map();
        const tint = this._ghostValid ? 0x22c55e : 0xef4444;
        const ghostMat = new THREE.MeshStandardMaterial({
          color: tint,
          emissive: tint,
          emissiveIntensity: 0.35,
          transparent: true,
          opacity: 0.42,
          depthWrite: false,
        });
        ghostMat.userData = { ghostTemp: true };
        modelRoot.traverse((child) => {
          if (child.isMesh) {
            this._savedMaterials.set(child, child.material);
            child.material = ghostMat;
          }
        });
      }
    } catch (err) {
      console.warn('Gagal memuat model Honda Civic Type R GLB, menggunakan fallback:', err);
      this._buildFallbackCar();
    }
  }

  _setupWheelRigs(modelRoot) {
    const wheelDefs = [
      { name: 'Wheel_FL', isFront: true },
      { name: 'Wheel_FR', isFront: true },
      { name: 'Wheel_RL', isFront: false },
      { name: 'Wheel_RR', isFront: false },
    ];

    let frontZ = null;
    let rearZ = null;
    this.frontSteerPivots = [];
    this.frontSpinGroups = [];
    this.rearSpinGroups = [];

    for (const def of wheelDefs) {
      const wheelObj = modelRoot.getObjectByName(def.name);
      if (!wheelObj || !wheelObj.parent) continue;

      const parent = wheelObj.parent;

      // Measure wheel mesh bounding box in wheelObj's local space so we pivot around the true tire center
      let localCenterX = 0;
      let localCenterY = 0;
      let localCenterZ = 0;
      let radius = this.wheelRadius;

      if (wheelObj.isMesh && wheelObj.geometry) {
        wheelObj.geometry.computeBoundingBox();
        const bb = wheelObj.geometry.boundingBox;
        if (bb) {
          bb.getCenter(_tmpCenter);
          bb.getSize(_tmpSize);
          localCenterX = _tmpCenter.x;
          localCenterY = _tmpCenter.y;
          localCenterZ = _tmpCenter.z;
          radius = Math.max(0.1, _tmpSize.y * 0.5);
        }
      }

      const pivotPos = new THREE.Vector3(
        wheelObj.position.x + localCenterX,
        wheelObj.position.y + localCenterY,
        wheelObj.position.z + localCenterZ
      );

      const spinGroup = new THREE.Group();
      spinGroup.name = `${def.name}_spin`;

      // Remove wheelObj from parent and place inside spinGroup offset so tire center sits at (0, 0, 0)
      parent.remove(wheelObj);
      wheelObj.position.set(-localCenterX, -localCenterY, -localCenterZ);
      spinGroup.add(wheelObj);

      if (def.isFront) {
        this.wheelRadius = radius;
        frontZ = pivotPos.z;
        const steerPivot = new THREE.Group();
        steerPivot.name = `${def.name}_steer`;
        steerPivot.position.copy(pivotPos);
        steerPivot.add(spinGroup);
        parent.add(steerPivot);

        this.frontSteerPivots.push(steerPivot);
        this.frontSpinGroups.push(spinGroup);
      } else {
        rearZ = pivotPos.z;
        spinGroup.position.copy(pivotPos);
        parent.add(spinGroup);

        this.rearSpinGroups.push(spinGroup);
      }
    }

    if (frontZ !== null && rearZ !== null) {
      this.wheelbase = Math.max(1.2, Math.abs(frontZ - rearZ));
    }
  }

  _buildFallbackCar() {
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.35, metalness: 0.3 });
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.9 });

    const chassis = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.58, 4.3), bodyMat);
    chassis.position.set(0, 0.56, 0.1);
    chassis.castShadow = true;
    chassis.receiveShadow = true;
    this.registerInteractable(chassis, 'vehicle');
    this.group.add(chassis);

    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.58, 0.5, 2.1), bodyMat);
    cabin.position.set(0, 1.08, -0.15);
    cabin.castShadow = true;
    this.registerInteractable(cabin, 'vehicle');
    this.group.add(cabin);

    const wheelGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.24, 18);
    wheelGeo.rotateZ(Math.PI / 2);

    const positions = [
      { x: 0.82, y: 0.34, z: 1.35, isFront: true },
      { x: -0.82, y: 0.34, z: 1.35, isFront: true },
      { x: 0.82, y: 0.34, z: -1.25, isFront: false },
      { x: -0.82, y: 0.34, z: -1.25, isFront: false },
    ];
    for (const p of positions) {
      const mesh = new THREE.Mesh(wheelGeo, tireMat);
      mesh.castShadow = true;
      this.registerInteractable(mesh, 'vehicle');
      const spinGroup = new THREE.Group();
      spinGroup.add(mesh);
      if (p.isFront) {
        const steerPivot = new THREE.Group();
        steerPivot.position.set(p.x, p.y, p.z);
        steerPivot.add(spinGroup);
        this.group.add(steerPivot);
        this.frontSteerPivots.push(steerPivot);
        this.frontSpinGroups.push(spinGroup);
      } else {
        spinGroup.position.set(p.x, p.y, p.z);
        this.group.add(spinGroup);
        this.rearSpinGroups.push(spinGroup);
      }
    }
  }

  /**
   * Advances vehicle physics from keyboard inputs (`keys` Set of KeyboardEvent.code).
   */
  updateDrive(dt, keys, physics) {
    if (this._isGhost) return;

    const gas = keys.has('KeyW');
    const brakeRev = keys.has('KeyS');
    const left = keys.has('KeyA');
    const right = keys.has('KeyD');
    const handbrake = keys.has('KeyP');
    this.handbrakeActive = handbrake;

    // --- Steering (A = left = +angle, D = right = -angle) ---
    // Kecepatan & sudut belok setir menyesuaikan kecepatan mobil (semakin cepat -> semakin pelan/stabil)
    let steerInput = 0;
    if (left) steerInput += 1;
    if (right) steerInput -= 1;

    const speedRatio = Math.min(1, Math.abs(this.speed) / this.maxForwardSpeed);
    const dynamicMaxSteer = THREE.MathUtils.lerp(
      this.maxSteerAngle,
      this.minHighSpeedSteerAngle,
      Math.pow(speedRatio, 0.9)
    );
    const dynamicSteerSpeed = THREE.MathUtils.lerp(
      this.steerSpeedLow,
      this.steerSpeedHigh,
      Math.pow(speedRatio, 0.85)
    );
    const dynamicReturnSpeed = THREE.MathUtils.lerp(
      this.steerReturnSpeedLow,
      this.steerReturnSpeedHigh,
      speedRatio
    );
    const targetSteer = steerInput * dynamicMaxSteer;

    if (steerInput !== 0) {
      this.steerAngle = this._moveToward(this.steerAngle, targetSteer, dynamicSteerSpeed * dt);
    } else {
      this.steerAngle = this._moveToward(this.steerAngle, 0, dynamicReturnSpeed * dt);
    }

    // --- Longitudinal Speed (W = maju, S = berhenti / mundur, P = handbrake) ---
    if (handbrake) {
      this.speed = this._moveToward(this.speed, 0, this.handbrakeDecel * dt);
    } else if (gas && !brakeRev) {
      if (this.speed < -0.15) {
        this.speed = this._moveToward(this.speed, 0, this.brakeDecel * dt);
      } else {
        this.speed = Math.min(this.maxForwardSpeed, this.speed + this.accel * dt);
      }
    } else if (brakeRev && !gas) {
      if (this.speed > 0.15) {
        // S acts as brake while moving forward
        this.speed = this._moveToward(this.speed, 0, this.brakeDecel * dt);
      } else {
        // S acts as reverse once stopped
        this.speed = Math.max(-this.maxReverseSpeed, this.speed - this.reverseAccel * dt);
      }
    } else {
      this.speed = this._moveToward(this.speed, 0, this.coastDrag * dt);
    }

    this._integrateMotion(dt, physics, handbrake);
  }

  /**
   * Called each frame by WorldEntityManager; coasts the car to a stop if player exited while rolling.
   */
  update(dt) {
    if (this._isGhost || this._isDriven) return;

    // Smoothly return steering and coast down if still rolling after exit
    const hadMotion = Math.abs(this.speed) > 0.01;
    if (hadMotion) {
      this.speed = this._moveToward(this.speed, 0, this.coastDrag * 1.4 * dt);
      this._integrateMotion(dt, this.physics, false);
    } else {
      this.speed = 0;
    }

    // Keep steering wheels synced even when stationary
    for (const pivot of this.frontSteerPivots) {
      pivot.rotation.y = this.steerAngle;
    }
  }

  _integrateMotion(dt, physics, lockRearWheels) {
    const oldX = this.group.position.x;
    const oldZ = this.group.position.z;
    const oldYaw = this.group.rotation.y;

    // Bicycle kinematics:
    // Forward is +Z, left is +X, +Y rotation turns +Z toward +X (left).
    let yawDelta = 0;
    if (Math.abs(this.speed) > 0.05 && Math.abs(this.steerAngle) > 0.001) {
      const angularVel = (this.speed / this.wheelbase) * Math.tan(this.steerAngle);
      const driftBoost = lockRearWheels && Math.abs(this.speed) > 2.0 ? 1.45 : 1.0;
      yawDelta = angularVel * driftBoost * dt;
      this.group.rotation.y += yawDelta;
    }

    const yaw = this.group.rotation.y;
    const forwardX = Math.sin(yaw);
    const forwardZ = Math.cos(yaw);

    this.group.position.x += forwardX * this.speed * dt;
    this.group.position.z += forwardZ * this.speed * dt;

    // World bounds clamp
    const limit = WORLD_CONFIG.worldBound - 2.6;
    let collided = false;
    if (Math.abs(this.group.position.x) > limit) {
      this.group.position.x = THREE.MathUtils.clamp(this.group.position.x, -limit, limit);
      collided = true;
    }
    if (Math.abs(this.group.position.z) > limit) {
      this.group.position.z = THREE.MathUtils.clamp(this.group.position.z, -limit, limit);
      collided = true;
    }

    if (physics && this._resolveVehicleCollisions(physics)) {
      collided = true;
    }

    if (collided) {
      this.speed *= 0.25;
      if (Math.abs(this.speed) < 0.25) this.speed = 0;
    }

    // Actual displacement projected onto car forward axis drives tire rotation accurately
    const dx = this.group.position.x - oldX;
    const dz = this.group.position.z - oldZ;
    const actualDist = dx * forwardX + dz * forwardZ;

    const wheelDelta = actualDist / Math.max(0.1, this.wheelRadius);
    this._frontWheelSpin += wheelDelta;
    if (!lockRearWheels) {
      this._rearWheelSpin += wheelDelta;
    }

    // Apply steering to front wheel pivots & rolling spin to all wheels
    for (const pivot of this.frontSteerPivots) {
      pivot.rotation.y = this.steerAngle;
    }
    for (const spin of this.frontSpinGroups) {
      spin.rotation.x = this._frontWheelSpin;
    }
    for (const spin of this.rearSpinGroups) {
      spin.rotation.x = this._rearWheelSpin;
    }

    // Sync world collider only when the car actually moved (avoids waking Rubik physics every frame)
    if (Math.abs(dx) > 0.0005 || Math.abs(dz) > 0.0005 || Math.abs(this.group.rotation.y - oldYaw) > 0.0005) {
      this.syncColliders();
    }
  }

  _resolveVehicleCollisions(physics) {
    const yaw = this.group.rotation.y;
    const sinY = Math.sin(yaw);
    const cosY = Math.cos(yaw);
    const probeOffsetsZ = [1.2, -1.05];
    const radius = 0.98;
    const minY = this.group.position.y + 0.1;
    const maxY = this.group.position.y + 1.45;

    let hitAny = false;

    for (const oz of probeOffsetsZ) {
      _tmpProbe.set(
        this.group.position.x + sinY * oz,
        0,
        this.group.position.z + cosY * oz
      );

      for (const c of physics.playerColliders) {
        if (!c.enabled || c.ownerId === this.id) continue;
        if (maxY <= c.minY + 0.05 || minY >= c.maxY - 0.05) continue;

        const rx = _tmpProbe.x - c.cx;
        const rz = _tmpProbe.z - c.cz;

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
            const penLeft = Math.abs(lx + c.halfW);
            const penRight = Math.abs(c.halfW - lx);
            const penFront = Math.abs(lz + c.halfD);
            const penBack = Math.abs(c.halfD - lz);
            const minPen = Math.min(penLeft, penRight, penFront, penBack);

            if (minPen === penLeft) plx = -c.halfW - radius - lx;
            else if (minPen === penRight) plx = c.halfW + radius - lx;
            else if (minPen === penFront) plz = -c.halfD - radius - lz;
            else plz = c.halfD + radius - lz;
          }

          const wx = plx * c.cosR + plz * c.sinR;
          const wz = -plx * c.sinR + plz * c.cosR;

          this.group.position.x += wx;
          this.group.position.z += wz;
          _tmpProbe.x += wx;
          _tmpProbe.z += wz;
          hitAny = true;
        }
      }
    }

    return hitAny;
  }

  getChaseCameraPose(orbit = null) {
    this.group.updateMatrixWorld(true);
    const yawOffset = orbit?.yawOffset ?? 0;
    const pitch = orbit?.pitch ?? 0.26;
    const distance = orbit?.distance ?? 6.2;

    const cosP = Math.cos(pitch);
    const sinP = Math.sin(pitch);
    const focusZ = THREE.MathUtils.lerp(1.6, 0.15, Math.min(1, Math.abs(yawOffset) / 0.8));

    const camLocal = new THREE.Vector3(
      -Math.sin(yawOffset) * distance * cosP,
      1.0 + sinP * distance,
      0.15 - Math.cos(yawOffset) * distance * cosP
    );
    const lookLocal = new THREE.Vector3(0, 1.0, focusZ);

    return {
      camPos: this.group.localToWorld(camLocal),
      lookTarget: this.group.localToWorld(lookLocal),
    };
  }

  getExitPose() {
    this.group.updateMatrixWorld(true);
    return {
      standPos: this.group.localToWorld(new THREE.Vector3(1.85, 0, 0.2)),
      lookTarget: this.group.localToWorld(new THREE.Vector3(0, 1.0, 0.2)),
    };
  }

  _moveToward(current, target, maxDelta) {
    if (Math.abs(target - current) <= maxDelta) return target;
    return current + Math.sign(target - current) * maxDelta;
  }

  getPrompt() {
    return '[E] Masuk Honda Civic • [F] Pindah • [Del] Hapus';
  }
}
