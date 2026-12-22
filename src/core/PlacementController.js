import * as THREE from 'three';
import { ENTITY_TYPES, WORLD_CONFIG } from '../world/WorldConfig.js';

/**
 * 2D Separating Axis Theorem (SAT) overlap test for two oriented boxes in the XZ plane.
 * Uses Three.js right-handed +Y rotation convention:
 *   local +X -> (cosR, -sinR), local +Z -> (sinR, cosR)
 */
function obbsOverlapXZ(a, b) {
  const cosA = Math.cos(a.rotY);
  const sinA = Math.sin(a.rotY);
  const cosB = Math.cos(b.rotY);
  const sinB = Math.sin(b.rotY);

  const axX = cosA, axZ = -sinA;
  const azX = sinA, azZ = cosA;
  const bxX = cosB, bxZ = -sinB;
  const bzX = sinB, bzZ = cosB;

  const dx = b.cx - a.cx;
  const dz = b.cz - a.cz;

  const axes = [
    [axX, axZ],
    [azX, azZ],
    [bxX, bxZ],
    [bzX, bzZ],
  ];

  for (const [ux, uz] of axes) {
    const projD = Math.abs(dx * ux + dz * uz);
    const projA =
      a.halfW * Math.abs(axX * ux + axZ * uz) +
      a.halfD * Math.abs(azX * ux + azZ * uz);
    const projB =
      b.halfW * Math.abs(bxX * ux + bxZ * uz) +
      b.halfD * Math.abs(bzX * ux + bzZ * uz);
    if (projD >= projA + projB) return false;
  }
  return true;
}

/**
 * 2D circle vs. OBB overlap test in XZ plane (used to ensure placed walls/furniture
 * do not embed or trap the player).
 */
function circleOverlapsObbXZ(px, pz, radius, obb) {
  const cosR = Math.cos(obb.rotY);
  const sinR = Math.sin(obb.rotY);
  const rx = px - obb.cx;
  const rz = pz - obb.cz;
  const lx = rx * cosR - rz * sinR;
  const lz = rx * sinR + rz * cosR;

  const closestX = THREE.MathUtils.clamp(lx, -obb.halfW, obb.halfW);
  const closestZ = THREE.MathUtils.clamp(lz, -obb.halfD, obb.halfD);
  const dlx = lx - closestX;
  const dlz = lz - closestZ;
  return dlx * dlx + dlz * dlz < radius * radius;
}

/**
 * Handles interactive ghost preview placement for both adding new modular entities
 * and moving existing entities (preserving parent-child hierarchy).
 */
export class PlacementController {
  constructor(scene, camera, entityManager) {
    this.scene = scene;
    this.camera = camera;
    this.entityManager = entityManager;

    this.raycaster = new THREE.Raycaster();
    this.centerNDC = new THREE.Vector2(0, 0);

    this.active = false;
    this.mode = 'add';
    this.entity = null;
    this.spec = null;
    this.rotationY = 0;
    this.valid = false;
    this.invalidReason = '';
    this.targetParentId = null;
    this.targetLocalPos = new THREE.Vector3();
    this.targetLocalRotY = 0;

    this._ghostTintValid = null;
    this._origParentId = null;
    this._origLocalPos = new THREE.Vector3();
    this._origLocalRotY = 0;
    this._tempNormal = new THREE.Vector3();
    this._tempWorldPos = new THREE.Vector3();
    this._tempOtherPos = new THREE.Vector3();
    this._tempColPos = new THREE.Vector3();
  }

  startAdd(type) {
    const spec = ENTITY_TYPES[type];
    if (!spec) return false;

    if (this.active) this.cancel();

    const entity = this.entityManager.createEntityInstance({
      type,
      parentId: null,
      position: [0, 0, 0],
      rotationY: 0,
      props: {},
    });
    this.scene.add(entity.group);
    entity.setGhostMode(true, false);

    this.active = true;
    this.mode = 'add';
    this.entity = entity;
    this.spec = spec;
    this.rotationY = 0;
    this.valid = false;
    this.invalidReason = 'Arahkan ke permukaan datar';
    this._ghostTintValid = false;
    return true;
  }

  startMove(entity) {
    if (!entity) return false;
    const spec = ENTITY_TYPES[entity.type];
    if (!spec) return false;

    if (this.active) this.cancel();

    this._origParentId = entity.parentId;
    this._origLocalPos.copy(entity.group.position);
    this._origLocalRotY = entity.group.rotation.y;

    this.entityManager.removeSubtreeColliders(entity.id);
    this.scene.attach(entity.group);
    this.rotationY = entity.group.rotation.y;
    entity.setGhostMode(true, false);

    this.active = true;
    this.mode = 'move';
    this.entity = entity;
    this.spec = spec;
    this.valid = false;
    this.invalidReason = 'Arahkan ke permukaan datar';
    this._ghostTintValid = false;
    return true;
  }

  rotateStep(dir = 1, shiftHeld = false) {
    if (!this.active || !this.spec) return;
    const stepDeg = shiftHeld ? this.spec.altRotSnapDeg : this.spec.defaultRotSnapDeg;
    this.rotationY += dir * THREE.MathUtils.degToRad(stepDeg);
  }

  _setValidity(nextValid, reason = '') {
    this.valid = nextValid;
    this.invalidReason = nextValid ? '' : reason;
    if (this._ghostTintValid !== nextValid && this.entity) {
      this._ghostTintValid = nextValid;
      this.entity.setGhostMode(true, nextValid);
    }
  }

  _getFootprintDims(type, footprint, otherType) {
    // Allow patio_pool pergola to tuck right up against house_modern's 10x9 wall shell
    if (type === 'house_modern' && otherType === 'patio_pool') {
      return { w: 10.0, d: 9.0 };
    }
    return { w: footprint.w, d: footprint.d };
  }

  _checkFootprintOverlap(worldPoint, targetParentId) {
    const excludedIds = new Set();
    if (this.mode === 'move' && this.entity) {
      excludedIds.add(this.entity.id);
      for (const d of this.entityManager.getDescendants(this.entity.id)) {
        excludedIds.add(d.id);
      }
    }

    // Never count the target parent or its ancestors as blocking collisions
    let ancId = targetParentId;
    while (ancId) {
      excludedIds.add(ancId);
      ancId = this.entityManager.getEntity(ancId)?.parentId || null;
    }

    const myMinY = worldPoint.y;
    const myMaxY = worldPoint.y + (this.spec.footprint?.h || 1);
    const margin = 0.08;

    for (const other of this.entityManager.getAllEntities()) {
      if (excludedIds.has(other.id) || other._isGhost) continue;
      if (!other.group || !other.footprint) continue;

      other.group.getWorldPosition(this._tempOtherPos);
      const otherMinY = this._tempOtherPos.y;
      const otherMaxY = otherMinY + other.footprint.h;

      // Skip if vertically separated (e.g. desk vs. laptop on top, or different floor elevations)
      if (myMaxY <= otherMinY + 0.05 || myMinY >= otherMaxY - 0.05) continue;

      const myDims = this._getFootprintDims(this.spec.type, this.spec.footprint, other.type);
      const otherDims = this._getFootprintDims(other.type, other.footprint, this.spec.type);

      const obbA = {
        cx: worldPoint.x,
        cz: worldPoint.z,
        halfW: Math.max(0.05, myDims.w / 2 - margin),
        halfD: Math.max(0.05, myDims.d / 2 - margin),
        rotY: this.rotationY,
      };
      const obbB = {
        cx: this._tempOtherPos.x,
        cz: this._tempOtherPos.z,
        halfW: Math.max(0.05, otherDims.w / 2 - margin),
        halfD: Math.max(0.05, otherDims.d / 2 - margin),
        rotY: other.getWorldRotationY(),
      };

      if (obbsOverlapXZ(obbA, obbB)) {
        return true;
      }
    }
    return false;
  }

  _checkPlayerClearance() {
    if (!this.entity || !this.entity._localColliders?.length) return true;

    const playerBottomY = this.camera.position.y - 1.66;
    const playerTopY = playerBottomY + 1.7;
    const playerRadius = 0.34;

    for (const c of this.entity._localColliders) {
      if (!c.blocksPlayer || !c.enabled) continue;
      this._tempColPos.copy(c.localPos);
      this.entity.group.localToWorld(this._tempColPos);

      const minY = this._tempColPos.y - c.h / 2;
      const maxY = this._tempColPos.y + c.h / 2;
      if (playerTopY <= minY + 0.05 || playerBottomY >= maxY - 0.05) continue;

      const obb = {
        cx: this._tempColPos.x,
        cz: this._tempColPos.z,
        halfW: c.w / 2,
        halfD: c.d / 2,
        rotY: this.rotationY,
      };
      if (circleOverlapsObbXZ(this.camera.position.x, this.camera.position.z, playerRadius, obb)) {
        return false;
      }
    }
    return true;
  }

  /**
   * Updates ghost placement raycast. Pass `ndc` (e.g. `mouseNDC`) when pointer is unlocked,
   * or omit/`null` to aim from the center crosshair `(0, 0)` while pointer-locked.
   */
  update(ndc = null) {
    if (!this.active || !this.entity || !this.spec) return;

    this.raycaster.setFromCamera(ndc || this.centerNDC, this.camera);
    const maxDist = this.spec.category === 'building' ? 42 : 12;
    const excludeId = this.mode === 'move' ? this.entity.id : null;

    const surfaces = this.entityManager.getPlaceableSurfaces({
      excludeEntityId: excludeId,
      includeGround: true,
    });

    // Prevent placing objects behind solid walls
    const occluders = this.entityManager.getOccluderMeshes({
      excludeEntityId: excludeId,
      includeTransparent: this.spec.category !== 'building',
    });
    let maxUnoccludedDist = maxDist;
    if (occluders.length > 0) {
      const occHits = this.raycaster.intersectObjects(occluders, false);
      for (const oh of occHits) {
        if (oh.distance >= 0.2 && oh.distance < maxUnoccludedDist) {
          maxUnoccludedDist = oh.distance;
          break;
        }
      }
    }

    const hits = this.raycaster.intersectObjects(surfaces, false);
    let bestHit = null;
    for (const h of hits) {
      if (h.distance < 0.6 || h.distance > maxUnoccludedDist + 0.05) continue;
      if (!h.face) continue;
      this._tempNormal.copy(h.face.normal).transformDirection(h.object.matrixWorld);
      if (this._tempNormal.y > 0.85) {
        bestHit = h;
        break;
      }
    }

    if (bestHit) {
      const surfaceKind = bestHit.object.userData.surfaceKind || 'ground';
      const ownerId = bestHit.object.userData.surfaceOwnerId || null;

      this.entity.group.position.copy(bestHit.point);
      this.entity.group.rotation.y = this.rotationY;
      this.entity.group.updateMatrixWorld(true);

      const parentAllowed = this.spec.validParents.includes(surfaceKind);
      const halfSpan = Math.max(this.spec.footprint?.w || 1, this.spec.footprint?.d || 1) / 2;
      const bound = WORLD_CONFIG.worldBound - Math.max(1.5, halfSpan);
      const inBounds =
        Math.abs(bestHit.point.x) <= bound && Math.abs(bestHit.point.z) <= bound;

      let nextValid = true;
      let reason = '';

      if (!parentAllowed) {
        nextValid = false;
        reason =
          this.spec.category === 'building'
            ? 'Bangunan hanya bisa ditaruh di tanah/plot luar'
            : 'Permukaan tidak cocok untuk objek ini';
      } else if (!inBounds) {
        nextValid = false;
        reason = 'Di luar batas area map';
      } else if (!this._checkPlayerClearance()) {
        nextValid = false;
        reason = 'Terlalu dekat dengan posisi Anda';
      } else if (this._checkFootprintOverlap(bestHit.point, ownerId)) {
        nextValid = false;
        reason = 'Bertabrakan dengan objek lain';
      }

      this._setValidity(nextValid, reason);

      this.targetParentId = ownerId;
      const parentEnt = ownerId ? this.entityManager.getEntity(ownerId) : null;
      if (parentEnt) {
        parentEnt.group.updateMatrixWorld(true);
        this.targetLocalPos.copy(bestHit.point);
        parentEnt.group.worldToLocal(this.targetLocalPos);
        const pRot = parentEnt.getWorldRotationY();
        this.targetLocalRotY = this.rotationY - pRot;
      } else {
        this.targetLocalPos.copy(bestHit.point);
        this.targetLocalRotY = this.rotationY;
      }
    } else {
      const forward = new THREE.Vector3();
      this.camera.getWorldDirection(forward);
      forward.y = 0;
      if (forward.lengthSq() < 0.001) forward.set(0, 0, -1);
      forward.normalize();

      const dist = this.spec.category === 'building' ? 14 : 3.2;
      this._tempWorldPos.copy(this.camera.position).addScaledVector(forward, dist);
      this._tempWorldPos.y = Math.max(0, this._tempWorldPos.y - 1.4);

      this.entity.group.position.copy(this._tempWorldPos);
      this.entity.group.rotation.y = this.rotationY;
      this._setValidity(false, 'Arahkan ke permukaan datar yang terjangkau');
    }
  }

  confirm() {
    if (!this.active || !this.entity || !this.valid) return null;

    const ent = this.entity;
    const mode = this.mode;
    ent.setGhostMode(false);

    if (mode === 'add') {
      this.entityManager.addEntity(ent, { syncColliders: false });
    }
    this.entityManager.reparentAndPlace(
      ent,
      this.targetParentId,
      this.targetLocalPos,
      this.targetLocalRotY
    );

    this.active = false;
    this.entity = null;
    this.spec = null;
    this.valid = false;
    this.invalidReason = '';
    this._ghostTintValid = null;
    return { entity: ent, mode };
  }

  cancel() {
    if (!this.active || !this.entity) return null;

    const ent = this.entity;
    if (this.mode === 'add') {
      ent.dispose();
    } else {
      ent.setGhostMode(false);
      this.entityManager.reparentAndPlace(
        ent,
        this._origParentId,
        this._origLocalPos,
        this._origLocalRotY
      );
    }

    this.active = false;
    this.entity = null;
    this.spec = null;
    this.valid = false;
    this.invalidReason = '';
    this._ghostTintValid = null;
    return ent;
  }

  /**
   * Aborts active placement without attempting to reparent (used when the entity
   * being moved is remotely deleted or replaced by a server snapshot).
   */
  forceAbort() {
    if (!this.active) return;
    if (this.mode === 'add' && this.entity) {
      this.entity.dispose();
    } else if (this.entity && !this.entity._disposed) {
      this.entity.setGhostMode(false);
    }
    this.active = false;
    this.entity = null;
    this.spec = null;
    this.valid = false;
    this.invalidReason = '';
    this._ghostTintValid = null;
  }
}
