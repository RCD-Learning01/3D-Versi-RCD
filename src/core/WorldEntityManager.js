import * as THREE from 'three';
import { ModularHouse } from '../entities/ModularHouse.js';
import { PatioPoolEntity } from '../entities/PatioPoolEntity.js';
import { DeskEntity } from '../entities/DeskEntity.js';
import { ChairEntity } from '../entities/ChairEntity.js';
import { SofaEntity } from '../entities/SofaEntity.js';
import { HPVictusLaptop } from '../entities/HPVictusLaptop.js';
import { DesktopPCSet } from '../entities/DesktopPCSet.js';
import { HondaCivicEntity } from '../entities/HondaCivicEntity.js';
import { createDefaultWorldState } from '../world/WorldConfig.js';

const STORAGE_KEY = 'open-world-rubik-sandbox-v1';

/**
 * Central registry for all modular entities in the scene.
 * Manages parent-child Three.js scene graph hierarchy, recursive collider sync,
 * topological snapshot loading, cascade removal, and offline JSON persistence.
 */
export class WorldEntityManager {
  constructor(scene, physics, assetLoader, outdoor) {
    this.scene = scene;
    this.physics = physics;
    this.assetLoader = assetLoader;
    this.outdoor = outdoor;

    this.entities = new Map();
    this._idCounter = 1;
    this._pendingDelete = null;
  }

  generateId(type) {
    const prefix = type.split('_')[0];
    let id = `${prefix}-${String(this._idCounter++).padStart(2, '0')}`;
    while (this.entities.has(id)) {
      id = `${prefix}-${String(this._idCounter++).padStart(2, '0')}`;
    }
    return id;
  }

  createEntityInstance(data) {
    const fullData = {
      ...data,
      id: data.id || this.generateId(data.type),
    };

    switch (fullData.type) {
      case 'house_modern':
        return new ModularHouse(fullData, this.physics);
      case 'patio_pool':
        return new PatioPoolEntity(fullData, this.physics);
      case 'desk_modern':
        return new DeskEntity(fullData, this.physics);
      case 'chair_office':
        return new ChairEntity(fullData, this.physics);
      case 'sofa_modern':
        return new SofaEntity(fullData, this.physics);
      case 'laptop_victus':
        return new HPVictusLaptop(fullData, this.physics, this.assetLoader);
      case 'desktop_pc':
        return new DesktopPCSet(fullData, this.physics);
      case 'car_honda_civic':
        return new HondaCivicEntity(fullData, this.physics, this.assetLoader);
      default:
        throw new Error(`Tipe entity tidak dikenal: ${fullData.type}`);
    }
  }

  addEntity(data, { syncColliders = true } = {}) {
    const entity = data.group ? data : this.createEntityInstance(data);
    this.entities.set(entity.id, entity);

    const parent = entity.parentId ? this.entities.get(entity.parentId) : null;
    if (parent) {
      parent.group.add(entity.group);
    } else {
      entity.parentId = null;
      this.scene.add(entity.group);
    }

    if (syncColliders) {
      this.syncSubtreeColliders(entity.id);
    }
    return entity;
  }

  getEntity(id) {
    return this.entities.get(id) || null;
  }

  getAllEntities() {
    return Array.from(this.entities.values());
  }

  getHouses() {
    return this.getAllEntities().filter((e) => e.type === 'house_modern');
  }

  getWorkstations() {
    return this.getAllEntities().filter(
      (e) => e.type === 'laptop_victus' || e.type === 'desktop_pc'
    );
  }

  getPrimaryTimerDevice() {
    const ws = this.getWorkstations();
    return ws.find((w) => w.type === 'laptop_victus') || ws[0] || null;
  }

  getChildren(parentId) {
    return this.getAllEntities().filter((e) => e.parentId === parentId);
  }

  getDescendants(rootId) {
    const result = [];
    const stack = [...this.getChildren(rootId)];
    while (stack.length > 0) {
      const curr = stack.pop();
      result.push(curr);
      stack.push(...this.getChildren(curr.id));
    }
    return result;
  }

  reparentAndPlace(entity, newParentId, localPos, localRotY) {
    entity.parentId = newParentId || null;
    const parent = newParentId ? this.entities.get(newParentId) : null;
    if (parent) {
      parent.group.add(entity.group);
    } else {
      entity.parentId = null;
      this.scene.add(entity.group);
    }
    entity.group.position.copy(localPos);
    entity.group.rotation.y = localRotY;
    this.syncSubtreeColliders(entity.id);
  }

  syncSubtreeColliders(rootId) {
    const root = this.entities.get(rootId);
    if (!root) return;
    root.syncColliders();
    for (const child of this.getDescendants(rootId)) {
      child.syncColliders();
    }
  }

  removeSubtreeColliders(rootId) {
    const root = this.entities.get(rootId);
    if (!root) return;
    root.removeColliders();
    for (const child of this.getDescendants(rootId)) {
      child.removeColliders();
    }
  }

  requestRemoveEntity(id, { force = false } = {}) {
    const entity = this.entities.get(id);
    if (!entity) return { status: 'missing', childCount: 0, removedIds: [] };

    const descendants = this.getDescendants(id);
    const now = performance.now();

    if (descendants.length > 0 && !force) {
      const pending = this._pendingDelete;
      if (!pending || pending.id !== id || now > pending.expiresAt) {
        this._pendingDelete = { id, expiresAt: now + 3500 };
        return { status: 'confirm', childCount: descendants.length, removedIds: [] };
      }
    }

    this._pendingDelete = null;
    const removedIds = [id, ...descendants.map((d) => d.id)];

    for (let i = descendants.length - 1; i >= 0; i--) {
      const d = descendants[i];
      d.dispose();
      this.entities.delete(d.id);
    }
    entity.dispose();
    this.entities.delete(id);

    this.physics.wakeDynamicBodies();
    return { status: 'deleted', childCount: descendants.length, removedIds };
  }

  clearPendingDelete() {
    this._pendingDelete = null;
  }

  /**
   * Reconciles an authoritative `entity:added` event from the server.
   */
  applyRemoteEntityAdded(entityData, clientTempId = null) {
    if (!entityData?.id) return null;
    if (clientTempId && clientTempId !== entityData.id && this.entities.has(clientTempId)) {
      const existing = this.entities.get(clientTempId);
      this.entities.delete(clientTempId);
      existing.id = entityData.id;
      existing.group.name = `entity:${entityData.id}`;
      existing.group.userData.entityId = entityData.id;
      existing.group.traverse((child) => {
        if (child.userData && child.userData.entityId === clientTempId) {
          child.userData.entityId = entityData.id;
        }
        if (child.userData && child.userData.surfaceOwnerId === clientTempId) {
          child.userData.surfaceOwnerId = entityData.id;
        }
      });
      for (const c of existing._localColliders || []) {
        if (c.handle) {
          c.handle.ownerId = entityData.id;
          if (c.handle.colliderRecord) {
            c.handle.colliderRecord.ownerId = entityData.id;
          }
        }
      }
      for (const ent of this.entities.values()) {
        if (ent.parentId === clientTempId) {
          ent.parentId = entityData.id;
        }
      }
      this.entities.set(entityData.id, existing);
      return existing;
    }
    if (this.entities.has(entityData.id)) {
      return this.entities.get(entityData.id);
    }
    return this.addEntity(entityData, { syncColliders: true });
  }

  /**
   * Reconciles an authoritative `entity:updated` event (move/rotate/reparent).
   */
  applyRemoteEntityUpdated(entityData) {
    if (!entityData?.id) return null;
    const ent = this.entities.get(entityData.id);
    if (!ent) {
      return this.addEntity(entityData, { syncColliders: true });
    }
    const pos = new THREE.Vector3().fromArray(entityData.position || [0, 0, 0]);
    const rotY = Number(entityData.rotationY) || 0;
    this.reparentAndPlace(ent, entityData.parentId || null, pos, rotY);
    if (entityData.props) {
      this.applyRemoteProps(ent.id, entityData.props);
    }
    return ent;
  }

  /**
   * Reconciles an authoritative `entity:propsUpdated` event (lamp, door, VNC config, label).
   */
  applyRemoteProps(id, props) {
    const ent = this.entities.get(id);
    if (!ent || !props) return null;

    if (ent.applyRemoteProps) {
      ent.applyRemoteProps(props);
    } else if (ent.type === 'laptop_victus' || ent.type === 'desktop_pc') {
      if (props.label !== undefined) ent.setLabel(props.label);
      if (props.vnc) ent.setVncConfig(props.vnc);
      if (props.mode && props.mode !== ent.props.mode) ent.setMode(props.mode);
    } else {
      ent.props = { ...ent.props, ...props };
    }
    return ent;
  }

  /**
   * Reconciles an authoritative `entity:removed` cascade event.
   */
  applyRemoteRemoved(ids = []) {
    const removed = [];
    // Dispose children before parents
    for (let i = ids.length - 1; i >= 0; i--) {
      const id = ids[i];
      const ent = this.entities.get(id);
      if (ent) {
        ent.dispose();
        this.entities.delete(id);
        removed.push(id);
      }
    }
    if (removed.length > 0) {
      this.physics.wakeDynamicBodies();
    }
    return removed;
  }

  getInteractables() {
    const list = [];
    for (const ent of this.entities.values()) {
      for (const m of ent.interactables) list.push(m);
    }
    return list;
  }

  /**
   * Returns all visible meshes belonging to modular entities so Move (`F`) and
   * Delete (`Del`) can target any entity (including Desks, Patio Pools, and House walls).
   */
  getSelectableMeshes({ excludeEntityId = null } = {}) {
    const excludedIds = new Set();
    if (excludeEntityId) {
      excludedIds.add(excludeEntityId);
      for (const d of this.getDescendants(excludeEntityId)) {
        excludedIds.add(d.id);
      }
    }

    const list = [];
    for (const ent of this.entities.values()) {
      if (excludedIds.has(ent.id) || ent._isGhost) continue;
      ent.group.traverse((child) => {
        if (child.isMesh) {
          if (!child.userData.entityId) {
            child.userData.entityId = ent.id;
          }
          list.push(child);
        }
      });
    }
    return list;
  }

  /**
   * Returns non-surface obstacle meshes (e.g. house walls) used to prevent
   * placing objects through solid walls.
   */
  getOccluderMeshes({ excludeEntityId = null, includeTransparent = true } = {}) {
    const excludedIds = new Set();
    if (excludeEntityId) {
      excludedIds.add(excludeEntityId);
      for (const d of this.getDescendants(excludeEntityId)) {
        excludedIds.add(d.id);
      }
    }

    const surfaceSet = new Set();
    for (const ent of this.entities.values()) {
      for (const s of ent.placeableSurfaces) surfaceSet.add(s);
    }

    const list = [];
    for (const ent of this.entities.values()) {
      if (excludedIds.has(ent.id) || ent._isGhost) continue;
      if (ent.type !== 'house_modern') continue;
      ent.group.traverse((child) => {
        if (!child.isMesh || !child.userData?.isOccluder || surfaceSet.has(child)) return;
        if (!includeTransparent && child.material?.transparent) return;
        list.push(child);
      });
    }
    return list;
  }

  getPlaceableSurfaces({ excludeEntityId = null, includeGround = true } = {}) {
    const excludedIds = new Set();
    if (excludeEntityId) {
      excludedIds.add(excludeEntityId);
      for (const d of this.getDescendants(excludeEntityId)) {
        excludedIds.add(d.id);
      }
    }

    const surfaces = [];
    if (includeGround && this.outdoor?.placeableSurfaces) {
      surfaces.push(...this.outdoor.placeableSurfaces);
    }
    for (const ent of this.entities.values()) {
      if (excludedIds.has(ent.id)) continue;
      if (ent.placeableSurfaces.length > 0) {
        surfaces.push(...ent.placeableSurfaces);
      }
    }
    return surfaces;
  }

  getRaycastMeshesForRubikPlacement() {
    const meshes = [];
    if (this.outdoor?.placeableSurfaces) {
      meshes.push(...this.outdoor.placeableSurfaces);
    }
    for (const ent of this.entities.values()) {
      meshes.push(...ent.placeableSurfaces);
    }
    return meshes;
  }

  clearAll() {
    for (const ent of this.entities.values()) {
      ent.dispose();
    }
    this.entities.clear();
    this._pendingDelete = null;
  }

  loadSnapshot(snapshot, rubik = null) {
    this.clearAll();
    const list = Array.isArray(snapshot?.entities) ? snapshot.entities : [];

    const byId = new Map(list.map((e) => [e.id, e]));
    const depthCache = new Map();
    const getDepth = (item, seen = new Set()) => {
      if (depthCache.has(item.id)) return depthCache.get(item.id);
      if (!item.parentId || !byId.has(item.parentId) || seen.has(item.id)) {
        depthCache.set(item.id, 0);
        return 0;
      }
      seen.add(item.id);
      const d = 1 + getDepth(byId.get(item.parentId), seen);
      depthCache.set(item.id, d);
      return d;
    };

    const sorted = [...list].sort((a, b) => getDepth(a) - getDepth(b));
    for (const data of sorted) {
      this.addEntity(data, { syncColliders: false });
    }
    for (const ent of this.entities.values()) {
      if (!ent.parentId) {
        this.syncSubtreeColliders(ent.id);
      }
    }

    if (rubik && snapshot?.rubik?.position) {
      const p = new THREE.Vector3().fromArray(snapshot.rubik.position);
      rubik.placeAt(p, new THREE.Vector3(0, 1, 0));
      if (Array.isArray(snapshot.rubik.quaternion) && snapshot.rubik.quaternion.length === 4) {
        rubik.body.quaternion.set(
          snapshot.rubik.quaternion[0],
          snapshot.rubik.quaternion[1],
          snapshot.rubik.quaternion[2],
          snapshot.rubik.quaternion[3]
        );
        /* AI FIX - When player A is currently holding a rubik
        When another player (take player B) is snatching the rubik
        The snatching player will be unable to move and the rubik's behavior is weird
        Ensure smoothness between individuals rubik wielding alterization

        PS: Allow snatching with clean ownership transfer - Player B smoothly takes the Rubik from Player A, Player A cleanly drops back to Explore mode with a toast notification, and race conditions are prevented via server epoch + state invariants. */
        rubik.root.quaternion.set(
          snapshot.rubik.quaternion[0],
          snapshot.rubik.quaternion[1],
          snapshot.rubik.quaternion[2],
          snapshot.rubik.quaternion[3]
        );
        rubik.applyRemotePose(
          [rubik.root.position.x, rubik.root.position.y, rubik.root.position.z],
          snapshot.rubik.quaternion
        );
      }
    }

    this.physics.wakeDynamicBodies();
  }

  serializeSnapshot(rubik = null) {
    const snap = {
      schemaVersion: 1,
      worldName: 'Main Sandbox',
      updatedAt: new Date().toISOString(),
      entities: this.getAllEntities().map((e) => e.serialize()),
    };
    if (rubik) {
      snap.rubik = {
        position: [
          Number(rubik.root.position.x.toFixed(3)),
          Number(rubik.root.position.y.toFixed(3)),
          Number(rubik.root.position.z.toFixed(3)),
        ],
        quaternion: [
          Number(rubik.root.quaternion.x.toFixed(4)),
          Number(rubik.root.quaternion.y.toFixed(4)),
          Number(rubik.root.quaternion.z.toFixed(4)),
          Number(rubik.root.quaternion.w.toFixed(4)),
        ],
      };
    }
    return snap;
  }

  saveToLocalStorage(rubik = null) {
    try {
      const data = this.serializeSnapshot(rubik);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
      return true;
    } catch (err) {
      console.warn('Gagal menyimpan world ke localStorage:', err);
      return false;
    }
  }

  loadFromLocalStorageOrDefault(rubik = null) {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.entities) && parsed.entities.length > 0) {
          this.loadSnapshot(parsed, rubik);
          return 'localStorage';
        }
      }
    } catch (err) {
      console.warn('Data localStorage tidak valid, memakai default world:', err);
    }
    this.loadSnapshot(createDefaultWorldState(), rubik);
    return 'default';
  }

  resetToDefault(rubik = null) {
    localStorage.removeItem(STORAGE_KEY);
    this.loadSnapshot(createDefaultWorldState(), rubik);
  }

  exportJSON(rubik = null) {
    const data = JSON.stringify(this.serializeSnapshot(rubik), null, 2);
    const blob = new Blob([data], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `world-sandbox-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  importJSONFile(file, rubik = null) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(String(reader.result));
          if (!parsed || !Array.isArray(parsed.entities)) {
            throw new Error('Format JSON world tidak valid');
          }
          this.loadSnapshot(parsed, rubik);
          this.saveToLocalStorage(rubik);
          resolve(parsed);
        } catch (err) {
          reject(err);
        }
      };
      reader.onerror = () => reject(reader.error);
      reader.readAsText(file);
    });
  }

  update(dt, elapsedTime) {
    for (const ent of this.entities.values()) {
      ent.update(dt, elapsedTime);
    }
  }
}
