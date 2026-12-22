import * as THREE from 'three';
import { BaseEntity } from './BaseEntity.js';
import { ENTITY_TYPES } from '../world/WorldConfig.js';
import { AssetLoader } from '../core/AssetLoader.js';

let _sharedWoodTex = null;
function getWoodTexture() {
  if (_sharedWoodTex) return _sharedWoodTex;
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#9c734b';
  ctx.fillRect(0, 0, 512, 512);

  const plankH = 64;
  for (let row = 0; row < 8; row++) {
    const y = row * plankH;
    const toneShift = ((row * 17) % 24) - 12;
    ctx.fillStyle = `rgb(${152 + toneShift}, ${110 + toneShift}, ${72 + toneShift})`;
    ctx.fillRect(0, y, 512, plankH - 2);

    ctx.strokeStyle = 'rgba(60, 38, 18, 0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, y + plankH - 1);
    ctx.lineTo(512, y + plankH - 1);
    ctx.stroke();

    const seamX = ((row * 197) % 380) + 60;
    ctx.beginPath();
    ctx.moveTo(seamX, y);
    ctx.lineTo(seamX, y + plankH);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 4);
  _sharedWoodTex = AssetLoader.markShared(tex);
  return _sharedWoodTex;
}

/**
 * Spawnable modern modular house shell with independent hinged door,
 * wall light switch, emissive bulb, and `house_floor` placeable surface.
 * Interior real illumination is supplied by the global `InteriorLightPool`.
 */
export class ModularHouse extends BaseEntity {
  constructor(data, physics) {
    const spec = ENTITY_TYPES.house_modern;
    super(
      {
        id: data.id,
        type: 'house_modern',
        category: spec.category,
        parentId: null,
        props: {
          lampOn: data.props?.lampOn ?? true,
          doorOpen: data.props?.doorOpen ?? false,
          label: data.props?.label ?? 'Modular House',
        },
        footprint: spec.footprint,
      },
      physics
    );

    this.doorAngle = this.props.doorOpen ? -Math.PI * 0.54 : 0;
    this.targetDoorAngle = this.doorAngle;

    this.lampBulbMat = null;
    this.switchLever = null;
    this.switchLedMat = null;
    this.doorPivot = null;
    this.doorColliderSpec = null;

    this._buildRoomShell();
    this._buildCeilingFixtureAndSwitch();
    this._buildHingedDoor();
    this._buildDecor();

    this.group.position.fromArray(data.position || [0, 0, 0]);
    this.group.rotation.y = data.rotationY || 0;
    this._applyLampVisual();
  }

  _addWallBox(x, y, z, w, h, d, mat, castShadow = true) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    mesh.userData.isOccluder = true;
    this.group.add(mesh);

    this.defineLocalCollider({ x, y, z, w, h, d, blocksPlayer: true, tag: 'wall' });
    return mesh;
  }

  _addGlassPane(x, y, z, w, h, d) {
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0xdbeafe,
      roughness: 0.08,
      metalness: 0.18,
      transparent: true,
      opacity: 0.32,
      envMapIntensity: 1.4,
      depthWrite: false,
    });
    const glass = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), glassMat);
    glass.position.set(x, y, z);
    glass.userData.isOccluder = true;
    this.group.add(glass);

    this.defineLocalCollider({
      x,
      y,
      z,
      w,
      h,
      d: Math.max(d, 0.16),
      blocksPlayer: true,
      tag: 'window-glass',
    });
  }

  _buildRoomShell() {
    const woodTex = getWoodTexture();
    const floorMat = new THREE.MeshStandardMaterial({
      map: woodTex,
      roughness: 0.65,
      metalness: 0.05,
    });
    const wallMat = new THREE.MeshStandardMaterial({
      color: 0xf1f5f9,
      roughness: 0.85,
    });
    const accentWallMat = new THREE.MeshStandardMaterial({
      color: 0xdbe0e8,
      roughness: 0.85,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.5,
      metalness: 0.2,
    });

    const floor = new THREE.Mesh(new THREE.BoxGeometry(10.0, 0.06, 9.0), floorMat);
    floor.position.set(0, -0.015, 0);
    floor.receiveShadow = true;
    this.group.add(floor);
    this.registerPlaceableSurface(floor, 'house_floor');

    const ceiling = new THREE.Mesh(new THREE.BoxGeometry(11.4, 0.24, 10.4), wallMat);
    ceiling.position.set(0, 3.72, 0);
    ceiling.castShadow = true;
    ceiling.receiveShadow = true;
    ceiling.userData.isOccluder = true;
    this.group.add(ceiling);

    const roofTrim = new THREE.Mesh(new THREE.BoxGeometry(11.55, 0.12, 10.55), trimMat);
    roofTrim.position.set(0, 3.86, 0);
    this.group.add(roofTrim);

    // Back wall (z = -4.5)
    this._addWallBox(-3.6, 1.8, -4.5, 2.8, 3.6, 0.2, accentWallMat);
    this._addWallBox(3.6, 1.8, -4.5, 2.8, 3.6, 0.2, accentWallMat);
    this._addWallBox(0, 0.45, -4.5, 4.4, 0.9, 0.2, accentWallMat);
    this._addWallBox(0, 3.15, -4.5, 4.4, 0.9, 0.2, accentWallMat);
    this._addGlassPane(0, 1.8, -4.5, 4.4, 1.8, 0.06);

    // Left wall (x = -5.0)
    this._addWallBox(-5.0, 1.8, -2.85, 0.2, 3.6, 3.3, wallMat);
    this._addWallBox(-5.0, 1.8, 2.85, 0.2, 3.6, 3.3, wallMat);
    this._addWallBox(-5.0, 0.5, 0, 0.2, 1.0, 2.4, wallMat);
    this._addWallBox(-5.0, 3.2, 0, 0.2, 0.8, 2.4, wallMat);
    this._addGlassPane(-5.0, 1.9, 0, 0.06, 1.8, 2.4);

    // Right wall (x = 5.0)
    this._addWallBox(5.0, 1.8, 0, 0.2, 3.6, 9.0, wallMat);

    // Front wall (z = 4.5) with doorway x in [-0.8, 0.8]
    this._addWallBox(0, 3.0, 4.5, 1.6, 1.2, 0.2, wallMat);
    this._addWallBox(-1.15, 1.8, 4.5, 0.7, 3.6, 0.2, wallMat);
    this._addWallBox(1.15, 1.8, 4.5, 0.7, 3.6, 0.2, wallMat);
    this._addWallBox(-4.4, 1.8, 4.5, 1.2, 3.6, 0.2, wallMat);
    this._addWallBox(4.4, 1.8, 4.5, 1.2, 3.6, 0.2, wallMat);

    this._addWallBox(-2.65, 0.2, 4.5, 2.3, 0.4, 0.2, wallMat);
    this._addWallBox(-2.65, 3.25, 4.5, 2.3, 0.7, 0.2, wallMat);
    this._addGlassPane(-2.65, 1.65, 4.5, 2.3, 2.5, 0.06);

    this._addWallBox(2.65, 0.2, 4.5, 2.3, 0.4, 0.2, wallMat);
    this._addWallBox(2.65, 3.25, 4.5, 2.3, 0.7, 0.2, wallMat);
    this._addGlassPane(2.65, 1.65, 4.5, 2.3, 2.5, 0.06);

    const frameL = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.42, 0.24), trimMat);
    frameL.position.set(-0.82, 1.21, 4.5);
    this.group.add(frameL);
    const frameR = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.42, 0.24), trimMat);
    frameR.position.set(0.82, 1.21, 4.5);
    this.group.add(frameR);
    const frameTop = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.08, 0.24), trimMat);
    frameTop.position.set(0, 2.42, 4.5);
    this.group.add(frameTop);
  }

  _buildCeilingFixtureAndSwitch() {
    const fixtureMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.4,
      metalness: 0.5,
    });
    this.lampBulbMat = new THREE.MeshStandardMaterial({
      color: 0xfffbeb,
      emissive: 0xffe4b5,
      emissiveIntensity: 1.2,
      roughness: 0.25,
    });

    const mount = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.08, 16), fixtureMat);
    mount.position.set(0, 3.56, 0);
    this.group.add(mount);

    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.35, 8), fixtureMat);
    rod.position.set(0, 3.36, 0);
    this.group.add(rod);

    const shadeMat = fixtureMat.clone();
    shadeMat.side = THREE.DoubleSide;
    const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.42, 0.22, 20, 1, true), shadeMat);
    shade.position.set(0, 3.12, 0);
    this.group.add(shade);

    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.11, 14, 14), this.lampBulbMat);
    bulb.position.set(0, 3.08, 0);
    this.group.add(bulb);

    const switchGroup = new THREE.Group();
    switchGroup.position.set(1.18, 1.32, 4.38);

    const plate = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 0.22, 0.03),
      new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.4 })
    );
    this.registerInteractable(plate, 'lightSwitch');
    switchGroup.add(plate);

    this.switchLever = new THREE.Mesh(
      new THREE.BoxGeometry(0.05, 0.08, 0.04),
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.3 })
    );
    this.switchLever.position.set(0, 0, -0.02);
    this.registerInteractable(this.switchLever, 'lightSwitch');
    switchGroup.add(this.switchLever);

    this.switchLedMat = new THREE.MeshStandardMaterial({
      color: 0x22c55e,
      emissive: 0x22c55e,
      emissiveIntensity: 1.5,
    });
    const led = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.012, 0.01), this.switchLedMat);
    led.position.set(0, 0.075, -0.018);
    switchGroup.add(led);

    this.group.add(switchGroup);
  }

  _buildHingedDoor() {
    this.doorPivot = new THREE.Group();
    this.doorPivot.position.set(-0.78, 0, 4.5);

    const doorMat = new THREE.MeshStandardMaterial({
      color: 0x6d4c3d,
      roughness: 0.65,
    });
    const handleMat = new THREE.MeshStandardMaterial({
      color: 0xd4d4d8,
      metalness: 0.85,
      roughness: 0.25,
    });

    const leaf = new THREE.Mesh(new THREE.BoxGeometry(1.56, 2.38, 0.07), doorMat);
    leaf.position.set(0.78, 1.19, 0);
    leaf.castShadow = true;
    leaf.receiveShadow = true;
    this.registerInteractable(leaf, 'door');
    this.doorPivot.add(leaf);

    const doorGlass = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 1.65, 0.08),
      new THREE.MeshStandardMaterial({
        color: 0xdbeafe,
        roughness: 0.1,
        metalness: 0.15,
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
      })
    );
    doorGlass.position.set(1.12, 1.25, 0);
    this.registerInteractable(doorGlass, 'door');
    this.doorPivot.add(doorGlass);

    const handleIn = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.035, 0.14), handleMat);
    handleIn.position.set(1.38, 1.05, -0.05);
    this.registerInteractable(handleIn, 'door');
    this.doorPivot.add(handleIn);

    const handleOut = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.035, 0.14), handleMat);
    handleOut.position.set(1.38, 1.05, 0.05);
    this.registerInteractable(handleOut, 'door');
    this.doorPivot.add(handleOut);

    this.group.add(this.doorPivot);

    this.doorColliderSpec = this.defineLocalCollider({
      x: 0,
      y: 1.2,
      z: 4.5,
      w: 1.6,
      h: 2.4,
      d: 0.18,
      blocksPlayer: true,
      tag: 'door',
      enabled: !this.props.doorOpen,
    });
  }

  _buildDecor() {
    const rug = new THREE.Mesh(
      new THREE.BoxGeometry(3.4, 0.015, 2.6),
      new THREE.MeshStandardMaterial({ color: 0xd6d3d1, roughness: 0.95 })
    );
    rug.position.set(-0.6, 0.02, 0.3);
    rug.receiveShadow = true;
    this.group.add(rug);
    this.registerPlaceableSurface(rug, 'house_floor');

    const shelf = new THREE.Mesh(
      new THREE.BoxGeometry(0.55, 1.85, 1.6),
      new THREE.MeshStandardMaterial({ color: 0x5c3d28, roughness: 0.65 })
    );
    shelf.position.set(4.55, 0.925, -1.2);
    shelf.castShadow = true;
    shelf.receiveShadow = true;
    this.group.add(shelf);
    this.defineLocalCollider({
      x: 4.55,
      y: 0.925,
      z: -1.2,
      w: 0.6,
      h: 1.85,
      d: 1.65,
      blocksPlayer: true,
      tag: 'bookshelf',
    });

    const pot = new THREE.Mesh(
      new THREE.CylinderGeometry(0.22, 0.16, 0.38, 10),
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.6 })
    );
    pot.position.set(4.3, 0.19, 3.4);
    pot.castShadow = true;
    this.group.add(pot);

    const plant = new THREE.Mesh(
      new THREE.DodecahedronGeometry(0.36, 0),
      new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.85 })
    );
    plant.position.set(4.3, 0.65, 3.4);
    plant.castShadow = true;
    this.group.add(plant);
  }

  _applyLampVisual() {
    const on = Boolean(this.props.lampOn);
    if (this.lampBulbMat) {
      this.lampBulbMat.emissiveIntensity = on ? 1.2 : 0.04;
    }
    if (this.switchLever) {
      this.switchLever.rotation.x = on ? -0.25 : 0.25;
    }
    if (this.switchLedMat) {
      this.switchLedMat.color.setHex(on ? 0x22c55e : 0xef4444);
      this.switchLedMat.emissive.setHex(on ? 0x22c55e : 0xef4444);
    }
  }

  getLightAnchorWorldPos(outVec) {
    outVec.set(0, 2.98, 0);
    return this.group.localToWorld(outVec);
  }

  toggleLamp() {
    this.props.lampOn = !this.props.lampOn;
    this._applyLampVisual();
    return this.props.lampOn;
  }

  toggleDoor() {
    this.props.doorOpen = !this.props.doorOpen;
    this.targetDoorAngle = this.props.doorOpen ? -Math.PI * 0.54 : 0;
    if (this.doorColliderSpec) {
      this.doorColliderSpec.enabled = !this.props.doorOpen;
    }
    this.syncColliders();
    return this.props.doorOpen;
  }

  applyRemoteProps(props = {}) {
    if (typeof props.lampOn === 'boolean' && props.lampOn !== this.props.lampOn) {
      this.props.lampOn = props.lampOn;
      this._applyLampVisual();
    }
    if (typeof props.doorOpen === 'boolean' && props.doorOpen !== this.props.doorOpen) {
      this.props.doorOpen = props.doorOpen;
      this.targetDoorAngle = this.props.doorOpen ? -Math.PI * 0.54 : 0;
      if (this.doorColliderSpec) {
        this.doorColliderSpec.enabled = !this.props.doorOpen;
      }
      this.syncColliders();
    }
    if (typeof props.label === 'string') {
      this.props.label = props.label;
    }
  }

  getPrompt(interactType) {
    if (interactType === 'door') {
      return this.props.doorOpen
        ? '[E] / Klik: Tutup Pintu • [F] Pindah Rumah'
        : '[E] / Klik: Buka Pintu • [F] Pindah Rumah';
    }
    if (interactType === 'lightSwitch') {
      return this.props.lampOn
        ? '[E] / Klik: Matikan Lampu'
        : '[E] / Klik: Nyalakan Lampu';
    }
    return '';
  }

  update(dt) {
    this.doorAngle = THREE.MathUtils.lerp(
      this.doorAngle,
      this.targetDoorAngle,
      Math.min(1, dt * 8)
    );
    if (this.doorPivot) {
      this.doorPivot.rotation.y = this.doorAngle;
    }
  }
}
