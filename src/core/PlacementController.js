import * as THREE from 'three';
import { ENTITY_TYPES, WORLD_CONFIG } from '../world/WorldConfig.js';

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
    this.targetParentId = null;
    this.targetLocalPos = new THREE.Vector3();
    this.targetLocalRotY = 0;

    this._origParentId = null;
    this._origLocalPos = new THREE.Vector3();
    this._origLocalRotY = 0;
    this._tempNormal = new THREE.Vector3();
    this._tempWorldPos = new THREE.Vector3();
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
    entity.setGhostMode(true, true);

    this.active = true;
    this.mode = 'add';
    this.entity = entity;
    this.spec = spec;
    this.rotationY = 0;
    this.valid = false;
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
    entity.setGhostMode(true, true);

    this.active = true;
    this.mode = 'move';
    this.entity = entity;
    this.spec = spec;
    this.valid = false;
    return true;
  }

  rotateStep(dir = 1, shiftHeld = false) {
    if (!this.active || !this.spec) return;
    const stepDeg = shiftHeld ? this.spec.altRotSnapDeg : this.spec.defaultRotSnapDeg;
    this.rotationY += dir * THREE.MathUtils.degToRad(stepDeg);
  }

  update() {
    if (!this.active || !this.entity || !this.spec) return;

    this.raycaster.setFromCamera(this.centerNDC, this.camera);
    const maxDist = this.spec.category === 'building' ? 42 : 12;
    const surfaces = this.entityManager.getPlaceableSurfaces({
      excludeEntityId: this.mode === 'move' ? this.entity.id : null,
      includeGround: true,
    });

    const hits = this.raycaster.intersectObjects(surfaces, false);
    let bestHit = null;
    for (const h of hits) {
      if (h.distance < 0.8 || h.distance > maxDist) continue;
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
      const bound = WORLD_CONFIG.worldBound - 1.5;
      const inBounds =
        Math.abs(bestHit.point.x) <= bound && Math.abs(bestHit.point.z) <= bound;

      let clearOfPlayer = true;
      if (this.spec.category === 'building') {
        const dx = this.camera.position.x - bestHit.point.x;
        const dz = this.camera.position.z - bestHit.point.z;
        clearOfPlayer = Math.hypot(dx, dz) > 0.2;
      }

      const nextValid = parentAllowed && inBounds && clearOfPlayer;
      if (nextValid !== this.valid) {
        this.valid = nextValid;
        this.entity.setGhostMode(true, this.valid);
      }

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
      if (this.valid) {
        this.valid = false;
        this.entity.setGhostMode(true, false);
      }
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
    return ent;
  }
}
