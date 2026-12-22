import * as THREE from 'three';

const _tmpQuat = new THREE.Quaternion();
const _tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const _tmpWorldPos = new THREE.Vector3();

/**
 * Abstract base class for all modular world entities.
 */
export class BaseEntity {
  constructor({ id, type, category, parentId = null, props = {}, footprint = { w: 1, h: 1, d: 1 } }, physics) {
    this.id = id;
    this.type = type;
    this.category = category;
    this.parentId = parentId;
    this.props = { ...props };
    this.footprint = { ...footprint };
    this.physics = physics;

    this.group = new THREE.Group();
    this.group.name = `entity:${id}`;
    this.group.userData = { entityId: id, entityType: type };

    this.interactables = [];
    this.placeableSurfaces = [];
    this._localColliders = [];
    this._isGhost = false;
    this._ghostValid = true;
    this._ghostMaterial = null;
    this._savedMaterials = null;
    this._disposed = false;
  }

  registerInteractable(mesh, interactType, extra = {}) {
    mesh.userData = {
      ...mesh.userData,
      entityId: this.id,
      entityType: this.type,
      interactType,
      ...extra,
    };
    this.interactables.push(mesh);
    return mesh;
  }

  registerPlaceableSurface(mesh, surfaceKind) {
    mesh.userData = {
      ...mesh.userData,
      surfaceKind,
      surfaceOwnerId: this.id,
      entityId: this.id,
    };
    this.placeableSurfaces.push(mesh);
    return mesh;
  }

  defineLocalCollider({ x, y, z, w, h, d, blocksPlayer = true, tag = 'entity', enabled = true }) {
    const spec = {
      localPos: new THREE.Vector3(x, y, z),
      w,
      h,
      d,
      blocksPlayer,
      tag,
      enabled,
      handle: null,
    };
    this._localColliders.push(spec);
    return spec;
  }

  getWorldRotationY() {
    this.group.updateMatrixWorld(true);
    this.group.getWorldQuaternion(_tmpQuat);
    _tmpEuler.setFromQuaternion(_tmpQuat, 'YXZ');
    return _tmpEuler.y;
  }

  syncColliders() {
    if (!this.physics || this._isGhost) return;
    this.group.updateMatrixWorld(true);
    const worldRotY = this.getWorldRotationY();

    for (const c of this._localColliders) {
      _tmpWorldPos.copy(c.localPos);
      this.group.localToWorld(_tmpWorldPos);

      if (!c.handle) {
        c.handle = this.physics.addStaticBox({
          x: _tmpWorldPos.x,
          y: _tmpWorldPos.y,
          z: _tmpWorldPos.z,
          width: c.w,
          height: c.h,
          depth: c.d,
          rotationY: worldRotY,
          blocksPlayer: c.blocksPlayer,
          tag: c.tag,
          ownerId: this.id,
        });
        if (!c.enabled) {
          this.physics.updateStaticBox(c.handle, { enabled: false, collisionResponse: false });
        }
      } else {
        this.physics.updateStaticBox(c.handle, {
          x: _tmpWorldPos.x,
          y: _tmpWorldPos.y,
          z: _tmpWorldPos.z,
          rotationY: worldRotY,
          height: c.h,
          enabled: c.enabled,
          collisionResponse: c.enabled,
        });
      }
    }
  }

  removeColliders() {
    if (!this.physics) return;
    for (const c of this._localColliders) {
      if (c.handle) {
        this.physics.removeStaticBox(c.handle);
        c.handle = null;
      }
    }
  }

  setGhostMode(active, valid = true) {
    if (active) {
      if (!this._savedMaterials) {
        this._savedMaterials = new Map();
      }
      this._isGhost = true;
      this._ghostValid = Boolean(valid);
      this.removeColliders();

      const tint = valid ? 0x22c55e : 0xef4444;
      if (!this._ghostMaterial) {
        this._ghostMaterial = new THREE.MeshStandardMaterial({
          color: tint,
          emissive: tint,
          emissiveIntensity: 0.35,
          transparent: true,
          opacity: 0.42,
          depthWrite: false,
        });
        this._ghostMaterial.userData = { ghostTemp: true };
      } else {
        this._ghostMaterial.color.setHex(tint);
        this._ghostMaterial.emissive.setHex(tint);
      }

      this.group.traverse((child) => {
        if (child.isMesh) {
          if (!this._savedMaterials.has(child) && !child.material?.userData?.ghostTemp) {
            this._savedMaterials.set(child, child.material);
          }
          child.material = this._ghostMaterial;
        }
      });
    } else if (this._isGhost) {
      this._isGhost = false;
      if (this._savedMaterials) {
        for (const [mesh, mat] of this._savedMaterials.entries()) {
          mesh.material = mat;
        }
        this._savedMaterials = null;
      }
      if (this._ghostMaterial) {
        this._ghostMaterial.dispose();
        this._ghostMaterial = null;
      }
      this.syncColliders();
    }
  }

  getPrompt(_interactType) {
    return '';
  }

  update(_dt, _elapsedTime) {}

  serialize() {
    return {
      id: this.id,
      type: this.type,
      parentId: this.parentId,
      position: [
        Number(this.group.position.x.toFixed(3)),
        Number(this.group.position.y.toFixed(3)),
        Number(this.group.position.z.toFixed(3)),
      ],
      rotationY: Number(this.group.rotation.y.toFixed(4)),
      props: JSON.parse(JSON.stringify(this.props)),
    };
  }

  dispose() {
    this._disposed = true;
    this.removeColliders();

    if (this._savedMaterials) {
      for (const [mesh, mat] of this._savedMaterials.entries()) {
        mesh.material = mat;
      }
      this._savedMaterials = null;
    }
    if (this._ghostMaterial) {
      this._ghostMaterial.dispose();
      this._ghostMaterial = null;
    }

    this.group.traverse((child) => {
      if (child.isMesh) {
        if (child.geometry && !child.geometry.userData?.sharedAsset) {
          child.geometry.dispose();
        }
        const mats = Array.isArray(child.material) ? child.material : [child.material];
        for (const m of mats) {
          if (m && !m.userData?.sharedAsset) {
            m.dispose();
          }
        }
      }
    });
    if (this.group.parent) {
      this.group.parent.remove(this.group);
    }
  }
}
