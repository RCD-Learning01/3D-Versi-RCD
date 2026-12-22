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
const _tmpProbeB = new THREE.Vector3();
const _tmpBox = new THREE.Box3();
const _tmpSize = new THREE.Vector3();
const _tmpCenter = new THREE.Vector3();
const _activeVehicles = new Set();

function isActiveVehicleOwner(ownerId) {
  if (!ownerId) return false;
  for (const v of _activeVehicles) {
    if (v.id === ownerId) return true;
  }
  return false;
}

// Exact triangle indices verified from Honda Civic Type R FL5.glb (Civic mesh prim 0, Car_Main):
// - DRL: L-shaped top + outer vertical edge of front headlights (left & right)
// - Headlights: 3 main projector squares per side (left & right, kept OFF by default)
// - Brake: upper & lower rear red taillight shells (left & right, 200 tris, 0 outliers)
const DRL_TRI_SET = new Set([943, 944, 955, 956, 2162, 2163, 2174, 2175]);
const HEADLIGHT_TRI_SET = new Set([
  913, 914, 925, 926, 937, 938,
  2132, 2133, 2144, 2145, 2156, 2157,
]);
const BRAKE_TRI_RANGES = [
  [967, 1066],
  [2186, 2285],
];

function isBrakeTri(triIdx) {
  for (const [start, end] of BRAKE_TRI_RANGES) {
    if (triIdx >= start && triIdx <= end) return true;
  }
  return false;
}

// Module-level shared split geometries & unlit base material (never disposed by single entity)
let _sharedSplitCache = null;
let _sharedReverseGeo = null;

function getSharedSplitBodyAssets(sourceMesh) {
  if (!_sharedSplitCache && sourceMesh?.geometry?.index) {
    const srcGeo = sourceMesh.geometry;
    const srcIdx = srcGeo.index.array;
    const triCount = Math.floor(srcIdx.length / 3);

    const bodyIdx = [];
    const drlIdx = [];
    const headlightIdx = [];
    const brakeIdx = [];

    for (let ti = 0; ti < triCount; ti++) {
      const a = srcIdx[ti * 3];
      const b = srcIdx[ti * 3 + 1];
      const c = srcIdx[ti * 3 + 2];
      if (DRL_TRI_SET.has(ti)) {
        drlIdx.push(a, b, c);
      } else if (HEADLIGHT_TRI_SET.has(ti)) {
        headlightIdx.push(a, b, c);
      } else if (isBrakeTri(ti)) {
        brakeIdx.push(a, b, c);
      } else {
        bodyIdx.push(a, b, c);
      }
    }

    const makeSubGeo = (indices) => {
      const g = new THREE.BufferGeometry();
      for (const attrName of Object.keys(srcGeo.attributes)) {
        g.setAttribute(attrName, srcGeo.attributes[attrName]);
      }
      g.setIndex(indices);
      return AssetLoader.markShared(g);
    };

    // Clone base Car_Main material and disable baked-in always-on emission map
    // so all vehicle lights stay completely off when player is not driving.
    const baseMat = sourceMesh.material.clone();
    baseMat.emissive = new THREE.Color(0x000000);
    baseMat.emissiveMap = null;
    baseMat.emissiveIntensity = 0;
    AssetLoader.markShared(baseMat);

    _sharedSplitCache = {
      bodyGeo: makeSubGeo(bodyIdx),
      drlGeo: makeSubGeo(drlIdx),
      headlightGeo: makeSubGeo(headlightIdx),
      brakeGeo: makeSubGeo(brakeIdx),
      baseBodyMat: baseMat,
    };
  }
  return _sharedSplitCache;
}

function getSharedReverseGeometry() {
  if (!_sharedReverseGeo) {
    _sharedReverseGeo = AssetLoader.markShared(new THREE.BoxGeometry(0.15, 0.026, 0.008));
  }
  return _sharedReverseGeo;
}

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
    // Handbrake defaults ON when spawned/unoccupied, locking front (FWD) wheels
    this.handbrakeActive = true;
    this._frontWheelSpin = 0;
    this._rearWheelSpin = 0;

    // Dynamic impact / knockback state (horizontal bounce & shove only)
    this.knockX = 0; // world-space bounce / shove velocity (m/s)
    this.knockZ = 0;
    this.angularVel = 0; // yaw spin velocity from off-center hits (rad/s)
    this._impactCooldown = 0;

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

    // Basic lighting system (all OFF when player is not in the car)
    this._drlMat = null;
    this._headlightMat = null;
    this._brakeMat = null;
    this._reverseMat = null;
    this._reverseMeshes = [];
    this._lightState = { drl: null, brake: null, reverse: null };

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

    _activeVehicles.add(this);
    this._loadModel();
  }

  dispose() {
    _activeVehicles.delete(this);
    super.dispose();
  }

  setGhostMode(active, valid = true) {
    this._ghostValid = valid;
    if (active) {
      this.speed = 0;
      this.knockX = 0;
      this.knockZ = 0;
      this.angularVel = 0;
    }
    super.setGhostMode(active, valid);
  }

  setDriven(active) {
    this._isDriven = active;
    if (!active) {
      // Auto-engage handbrake when player leaves the vehicle
      this.handbrakeActive = true;
    }
    this._updateLights(null);
  }

  toggleHandbrake() {
    this.handbrakeActive = !this.handbrakeActive;
    this._updateLights(null);
    return this.handbrakeActive;
  }

  _setupLights(modelRoot) {
    const civicObj = modelRoot.getObjectByName('Civic');
    if (!civicObj) return;

    // Locate the Car_Main primitive mesh of the Civic body (not wheels, not glass)
    let bodyMesh = null;
    civicObj.traverse((child) => {
      if (bodyMesh || !child.isMesh) return;
      if (child.name.startsWith('Wheel_')) return;
      if (child.material?.name === 'Car_Main') {
        bodyMesh = child;
      }
    });
    if (!bodyMesh) return;

    const split = getSharedSplitBodyAssets(bodyMesh);
    if (!split) return;

    bodyMesh.geometry = split.bodyGeo;
    bodyMesh.material = split.baseBodyMat;

    // Per-instance light materials so multiple spawned cars have independent light states
    this._drlMat = new THREE.MeshStandardMaterial({
      color: 0x3b444f,
      emissive: 0xffffff,
      emissiveIntensity: 0,
      roughness: 0.2,
      metalness: 0.1,
      side: THREE.DoubleSide,
    });
    // Main 3-projector headlights remain OFF by default (even when occupied) until toggle button is added
    this._headlightMat = new THREE.MeshStandardMaterial({
      color: 0x3b444f,
      emissive: 0xffffff,
      emissiveIntensity: 0,
      roughness: 0.2,
      metalness: 0.1,
      side: THREE.DoubleSide,
    });
    this._brakeMat = new THREE.MeshStandardMaterial({
      color: 0x5c0a10,
      emissive: 0xff0d0d,
      emissiveIntensity: 0,
      roughness: 0.2,
      metalness: 0.1,
      side: THREE.DoubleSide,
    });
    this._reverseMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xffffff,
      emissiveIntensity: 3.0,
      roughness: 0.15,
      metalness: 0.0,
    });

    const drlMesh = new THREE.Mesh(split.drlGeo, this._drlMat);
    drlMesh.name = 'Civic_DRL';
    drlMesh.position.copy(bodyMesh.position);
    drlMesh.quaternion.copy(bodyMesh.quaternion);
    drlMesh.scale.copy(bodyMesh.scale);
    this.registerInteractable(drlMesh, 'vehicle');
    civicObj.add(drlMesh);

    const headlightMesh = new THREE.Mesh(split.headlightGeo, this._headlightMat);
    headlightMesh.name = 'Civic_Headlights';
    headlightMesh.position.copy(bodyMesh.position);
    headlightMesh.quaternion.copy(bodyMesh.quaternion);
    headlightMesh.scale.copy(bodyMesh.scale);
    this.registerInteractable(headlightMesh, 'vehicle');
    civicObj.add(headlightMesh);

    const brakeMesh = new THREE.Mesh(split.brakeGeo, this._brakeMat);
    brakeMesh.name = 'Civic_BrakeLights';
    brakeMesh.position.copy(bodyMesh.position);
    brakeMesh.quaternion.copy(bodyMesh.quaternion);
    brakeMesh.scale.copy(bodyMesh.scale);
    this.registerInteractable(brakeMesh, 'vehicle');
    civicObj.add(brakeMesh);

    // Reverse lights placed inside the black gap between upper and lower rear lights (t601 / t1821).
    // Build an explicit orthonormal basis from worldUp so the bar always stays strictly horizontal.
    const revGeo = getSharedReverseGeometry();
    const worldUp = new THREE.Vector3(0, 1, 0);
    const gapNormal = new THREE.Vector3();
    const gapRight = new THREE.Vector3();
    const gapUp = new THREE.Vector3();
    const basisMat = new THREE.Matrix4();
    this._reverseMeshes = [];
    for (const side of [1, -1]) {
      const mesh = new THREE.Mesh(revGeo, this._reverseMat);
      mesh.name = side > 0 ? 'Civic_Reverse_L' : 'Civic_Reverse_R';
      gapNormal.set(side * 0.174, 0.153, -0.973).normalize();
      gapRight.crossVectors(worldUp, gapNormal).normalize();
      gapUp.crossVectors(gapNormal, gapRight).normalize();
      basisMat.makeBasis(gapRight, gapUp, gapNormal);
      // Centered cleanly between lower red bar (y<=0.888) and upper red bar (y>=0.941),
      // offset +0.008 outward along the black gap surface normal.
      mesh.position.set(side * 0.516, 0.915, -1.949);
      mesh.quaternion.setFromRotationMatrix(basisMat);
      mesh.visible = false;
      this.registerInteractable(mesh, 'vehicle');
      civicObj.add(mesh);
      this._reverseMeshes.push(mesh);
    }

    // Force initial sync (all OFF unless player is already inside)
    this._lightState = { drl: null, brake: null, reverse: null };
    this._updateLights(null);
  }

  _updateLights(keys = null) {
    const drlOn = this._isDriven;
    const isStopped = Math.abs(this.speed) <= 0.15;
    const holdingS = Boolean(keys?.has('KeyS'));
    const holdingW = Boolean(keys?.has('KeyW'));
    // Lampu rem aktif saat user di dalam mobil dan mobil diam, menekan S, handbrake (P) aktif,
    // atau menekan W untuk mengerem saat melaju mundur.
    const brakeOn =
      this._isDriven &&
      (isStopped || holdingS || this.handbrakeActive || (holdingW && this.speed < -0.15));

    // Lampu mundur putih hanya aktif saat user di dalam mobil dan mobil sedang mundur.
    const reverseOn = this._isDriven && this.speed < -0.15;

    if (this._drlMat && drlOn !== this._lightState.drl) {
      this._lightState.drl = drlOn;
      this._drlMat.color.setHex(drlOn ? 0xffffff : 0x3b444f);
      this._drlMat.emissiveIntensity = drlOn ? 2.6 : 0;
    }
    if (this._brakeMat && brakeOn !== this._lightState.brake) {
      this._lightState.brake = brakeOn;
      this._brakeMat.color.setHex(brakeOn ? 0xff2222 : 0x5c0a10);
      this._brakeMat.emissiveIntensity = brakeOn ? 3.0 : 0;
    }
    if (reverseOn !== this._lightState.reverse) {
      this._lightState.reverse = reverseOn;
      for (const m of this._reverseMeshes) {
        m.visible = reverseOn;
      }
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
      this._setupLights(modelRoot);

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
    const handbrake = this.handbrakeActive;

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
    this._updateLights(keys);
  }

  /**
   * Called each frame by WorldEntityManager; coasts/slides parked cars if rolling or hit.
   */
  update(dt) {
    if (this._isGhost || this._isDriven) return;
    /* AIFIX - Perbaiki logika bounce pada kendaraan saat mengenai objek lain, saat ini kendaraan hanya berubah menjadi statis saat mengenai objek lain */
    const hasMotion =
      Math.abs(this.speed) > 0.01 ||
      Math.abs(this.knockX) > 0.01 ||
      Math.abs(this.knockZ) > 0.01 ||
      Math.abs(this.angularVel) > 0.005;

    if (hasMotion) {
      const decel = this.handbrakeActive ? this.handbrakeDecel : this.coastDrag * 1.4;
      this.speed = this._moveToward(this.speed, 0, decel * dt);
      this._integrateMotion(dt, this.physics, this.handbrakeActive);
    } else {
      this.speed = 0;
      this.knockX = 0;
      this.knockZ = 0;
      this.angularVel = 0;
    }

    // Keep steering wheels synced even when stationary
    for (const pivot of this.frontSteerPivots) {
      pivot.rotation.y = this.steerAngle;
    }
  }

  _integrateMotion(dt, physics, lockFrontWheels) {
    if (this._impactCooldown > 0) this._impactCooldown -= dt;

    const oldX = this.group.position.x;
    const oldZ = this.group.position.z;
    const oldYaw = this.group.rotation.y;

    // Bicycle kinematics + impact angular spin
    if (Math.abs(this.speed) > 0.05 && Math.abs(this.steerAngle) > 0.001) {
      const steerAngVel = (this.speed / this.wheelbase) * Math.tan(this.steerAngle);
      this.group.rotation.y += steerAngVel * dt;
    }
    this.group.rotation.y += this.angularVel * dt;

    const yaw = this.group.rotation.y;
    const forwardX = Math.sin(yaw);
    const forwardZ = Math.cos(yaw);

    // Combine longitudinal engine speed + world-space knockback/recoil velocity
    const totalVx = forwardX * this.speed + this.knockX;
    const totalVz = forwardZ * this.speed + this.knockZ;
    this.group.position.x += totalVx * dt;
    this.group.position.z += totalVz * dt;

    // World bounds bounce
    const limit = WORLD_CONFIG.worldBound - 2.6;
    if (this.group.position.x > limit) {
      this.group.position.x = limit;
      this._applyStaticBounce(-1, 0, 1.2);
    } else if (this.group.position.x < -limit) {
      this.group.position.x = -limit;
      this._applyStaticBounce(1, 0, 1.2);
    }
    if (this.group.position.z > limit) {
      this.group.position.z = limit;
      this._applyStaticBounce(0, -1, 1.2);
    } else if (this.group.position.z < -limit) {
      this.group.position.z = -limit;
      this._applyStaticBounce(0, 1, 1.2);
    }

    // Static world obstacles (trees, house walls, furniture, poles)
    if (physics) {
      this._resolveVehicleCollisions(physics);
    }

    // Dynamic vehicle-to-vehicle impulse collisions
    this._resolveCarToCarCollisions();

    // Decay knockback velocity & angular spin
    const knockLen = Math.hypot(this.knockX, this.knockZ);
    if (knockLen > 0.001) {
      const decel = lockFrontWheels ? 17.0 : 13.5;
      const nextLen = Math.max(0, knockLen - decel * dt);
      const scale = nextLen / knockLen;
      this.knockX *= scale;
      this.knockZ *= scale;
    } else {
      this.knockX = 0;
      this.knockZ = 0;
    }

    this.angularVel = this._moveToward(this.angularVel, 0, 10.5 * dt);

    // Actual displacement projected onto car forward axis drives tire rotation accurately.
    // Handbrake locks the front (FWD) wheels while rear wheels keep rolling freely (powerless).
    const dx = this.group.position.x - oldX;
    const dz = this.group.position.z - oldZ;
    const actualDist = dx * forwardX + dz * forwardZ;

    const wheelDelta = actualDist / Math.max(0.1, this.wheelRadius);
    if (!lockFrontWheels) {
      this._frontWheelSpin += wheelDelta;
    }
    this._rearWheelSpin += wheelDelta;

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
    if (
      Math.abs(dx) > 0.0005 ||
      Math.abs(dz) > 0.0005 ||
      Math.abs(this.group.rotation.y - oldYaw) > 0.0005
    ) {
      this.syncColliders();
    }
  }

  _applyStaticBounce(nx, nz, probeOffsetZ, hitOffsetX = 0, hitOffsetZ = 0) {
    const yaw = this.group.rotation.y;
    const fwdX = Math.sin(yaw);
    const fwdZ = Math.cos(yaw);

    const vx = fwdX * this.speed + this.knockX;
    const vz = fwdZ * this.speed + this.knockZ;
    const vn = vx * nx + vz * nz;
    if (vn >= -0.05) return;

    const impactSpeed = -vn;
    const vtX = vx - vn * nx;
    const vtZ = vz - vn * nz;

    // Soft realistic recoil: gentle bounce back & damped glancing slide
    const restitution = impactSpeed > 4.0 ? 0.16 : 0.08;
    const slideKeep = 0.55;
    const newVx = vtX * slideKeep - vn * restitution * nx;
    const newVz = vtZ * slideKeep - vn * restitution * nz;

    // Damp engine speed so player isn't glued forward into the obstacle
    this.speed *= impactSpeed > 4.0 ? 0.12 : 0.3;
    this.knockX = newVx - fwdX * this.speed;
    this.knockZ = newVz - fwdZ * this.speed;

    if (impactSpeed > 3.5 && this._impactCooldown <= 0) {
      this._impactCooldown = 0.14;

      // Subtle off-center yaw kick
      const rX = fwdX * probeOffsetZ + hitOffsetX;
      const rZ = fwdZ * probeOffsetZ + hitOffsetZ;
      const crossY = rZ * nx - rX * nz;
      const spinKick = THREE.MathUtils.clamp(crossY * impactSpeed * 0.035, -0.85, 0.85);
      this.angularVel = THREE.MathUtils.clamp(this.angularVel + spinKick, -1.0, 1.0);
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

    for (const oz of probeOffsetsZ) {
      _tmpProbe.set(
        this.group.position.x + sinY * oz,
        0,
        this.group.position.z + cosY * oz
      );

      for (const c of physics.playerColliders) {
        if (!c.enabled || c.ownerId === this.id) continue;
        // Dynamic car-to-car collisions are handled separately in _resolveCarToCarCollisions
        if (isActiveVehicleOwner(c.ownerId)) continue;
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
          const wLen = Math.hypot(wx, wz);

          this.group.position.x += wx;
          this.group.position.z += wz;
          _tmpProbe.x += wx;
          _tmpProbe.z += wz;

          if (wLen > 0.0001) {
            const nx = wx / wLen;
            const nz = wz / wLen;
            const contactOffX = -nx * radius;
            const contactOffZ = -nz * radius;
            this._applyStaticBounce(nx, nz, oz, contactOffX, contactOffZ);
          }
        }
      }
    }
  }

  _resolveCarToCarCollisions() {
    const yawA = this.group.rotation.y;
    const sinA = Math.sin(yawA);
    const cosA = Math.cos(yawA);
    const probeOffsetsZ = [1.2, -1.05];
    const radius = 0.98;
    const minDist = radius * 2;
    const minDistSq = minDist * minDist;

    for (const other of _activeVehicles) {
      if (other === this || other._isGhost || this._isGhost) continue;
      // Vertical clearance check so cars jumping cleanly over each other don't clip
      if (
        this.group.position.y + 1.35 <= other.group.position.y + 0.05 ||
        this.group.position.y + 0.05 >= other.group.position.y + 1.35
      ) {
        continue;
      }

      const yawB = other.group.rotation.y;
      const sinB = Math.sin(yawB);
      const cosB = Math.cos(yawB);

      let collided = false;
      for (const ozA of probeOffsetsZ) {
        for (const ozB of probeOffsetsZ) {
          const ax = this.group.position.x + sinA * ozA;
          const az = this.group.position.z + cosA * ozA;
          _tmpProbeB.set(
            other.group.position.x + sinB * ozB,
            0,
            other.group.position.z + cosB * ozB
          );

          const dx = ax - _tmpProbeB.x;
          const dz = az - _tmpProbeB.z;
          const distSq = dx * dx + dz * dz;
          if (distSq >= minDistSq) continue;

          const dist = Math.sqrt(distSq);
          const nx = dist > 0.0001 ? dx / dist : sinA || 1;
          const nz = dist > 0.0001 ? dz / dist : cosA || 0;
          const overlap = minDist - dist;

          // Separate both cars symmetrically so neither gets glued in place
          const sep = overlap * 0.52;
          this.group.position.x += nx * sep;
          this.group.position.z += nz * sep;
          other.group.position.x -= nx * sep;
          other.group.position.z -= nz * sep;

          // Total world velocities before impact
          const vAx = sinA * this.speed + this.knockX;
          const vAz = cosA * this.speed + this.knockZ;
          const vBx = sinB * other.speed + other.knockX;
          const vBz = cosB * other.speed + other.knockZ;

          const relVn = (vAx - vBx) * nx + (vAz - vBz) * nz;
          if (relVn < -0.05) {
            const impactSpeed = -relVn;
            const restitution = 0.18;
            const impulse = (1 + restitution) * impactSpeed * 0.5;

            const newVAx = vAx + nx * impulse;
            const newVAz = vAz + nz * impulse;
            const newVBx = vBx - nx * impulse;
            const newVBz = vBz - nz * impulse;

            // Split new velocity cleanly between forward speed and knockback vector
            this.speed = THREE.MathUtils.clamp(
              newVAx * sinA + newVAz * cosA,
              -this.maxReverseSpeed,
              this.maxForwardSpeed
            );
            this.knockX = newVAx - sinA * this.speed;
            this.knockZ = newVAz - cosA * this.speed;

            other.speed = THREE.MathUtils.clamp(
              newVBx * sinB + newVBz * cosB,
              -other.maxReverseSpeed,
              other.maxForwardSpeed
            );
            other.knockX = newVBx - sinB * other.speed;
            other.knockZ = newVBz - cosB * other.speed;

            // Moderate off-center yaw spin on both cars
            const rAX = sinA * ozA;
            const rAZ = cosA * ozA;
            const rBX = sinB * ozB;
            const rBZ = cosB * ozB;
            const torqueA = rAZ * nx - rAX * nz;
            const torqueB = rBZ * -nx - rBX * -nz;

            this.angularVel = THREE.MathUtils.clamp(
              this.angularVel + torqueA * impactSpeed * 0.045,
              -1.0,
              1.0
            );
            other.angularVel = THREE.MathUtils.clamp(
              other.angularVel + torqueB * impactSpeed * 0.05,
              -1.0,
              1.0
            );
          }

          collided = true;
        }
      }

      if (collided) {
        other.syncColliders();
      }
    }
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
