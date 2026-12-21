import * as THREE from 'three';
import { WorkstationBase } from './WorkstationBase.js';
import { ENTITY_TYPES } from '../world/WorldConfig.js';

/**
 * Procedural Desktop PC workstation set: widescreen 16:9 monitor mounted with
 * the live WorkstationBase CanvasTexture, RGB tempered-glass PC tower, keyboard, and mouse.
 */
export class DesktopPCSet extends WorkstationBase {
  constructor(data, physics) {
    const spec = ENTITY_TYPES.desktop_pc;
    super(
      {
        id: data.id,
        type: 'desktop_pc',
        category: spec.category,
        parentId: data.parentId || null,
        props: {
          mode: data.props?.mode ?? 'cstimer',
          label: data.props?.label ?? 'Desktop PC',
          vnc: data.props?.vnc ?? { targetId: null, host: '127.0.0.1', port: 5901, shared: true },
        },
        footprint: spec.footprint,
      },
      physics
    );

    this.rgbRingMat = null;
    this._buildDesktopSet();

    this.group.position.fromArray(data.position || [0, 0, 0]);
    this.group.rotation.y = data.rotationY || 0;
  }

  _buildDesktopSet() {
    const darkMetal = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      roughness: 0.35,
      metalness: 0.72,
    });
    const slatePlastic = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.55,
      metalness: 0.2,
    });
    const glassSideMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      roughness: 0.12,
      metalness: 0.25,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    });
    this.rgbRingMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x38bdf8,
      emissiveIntensity: 1.5,
      roughness: 0.2,
    });

    const addPart = (geo, mat, x, y, z) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.castShadow = true;
      m.receiveShadow = true;
      this.registerInteractable(m, 'workstation');
      this.group.add(m);
      return m;
    };

    // Monitor stand + bezel
    addPart(new THREE.BoxGeometry(0.2, 0.015, 0.16), darkMetal, -0.1, 0.008, -0.12);
    addPart(new THREE.BoxGeometry(0.04, 0.22, 0.04), darkMetal, -0.1, 0.11, -0.15);
    addPart(new THREE.BoxGeometry(0.62, 0.37, 0.025), darkMetal, -0.1, 0.3, -0.12);

    this.screenMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(0.58, 0.33),
      new THREE.MeshBasicMaterial({ map: this.screenTexture })
    );
    this.screenMesh.position.set(-0.1, 0.3, -0.106);
    this.registerInteractable(this.screenMesh, 'workstation');
    this.group.add(this.screenMesh);

    // PC Tower
    addPart(new THREE.BoxGeometry(0.21, 0.44, 0.42), slatePlastic, 0.36, 0.22, -0.05);
    const glass = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.36, 0.34), glassSideMat);
    glass.position.set(0.254, 0.22, -0.05);
    this.group.add(glass);

    const rgbBar = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.34, 0.018), this.rgbRingMat);
    rgbBar.position.set(0.275, 0.22, 0.162);
    this.group.add(rgbBar);
    const fan1 = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.006, 8, 18), this.rgbRingMat);
    fan1.position.set(0.36, 0.15, 0.162);
    this.group.add(fan1);
    const fan2 = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.006, 8, 18), this.rgbRingMat);
    fan2.position.set(0.36, 0.29, 0.162);
    this.group.add(fan2);

    // Keyboard & Mouse
    addPart(new THREE.BoxGeometry(0.4, 0.016, 0.13), slatePlastic, -0.13, 0.008, 0.16);
    addPart(new THREE.BoxGeometry(0.36, 0.008, 0.095), darkMetal, -0.13, 0.018, 0.16);
    addPart(new THREE.BoxGeometry(0.06, 0.025, 0.1), slatePlastic, 0.14, 0.013, 0.16);
  }

  update(dt, elapsedTime) {
    super.update(dt, elapsedTime);
    if (this.rgbRingMat && elapsedTime !== undefined) {
      const hue = (elapsedTime * 0.12) % 1;
      this.rgbRingMat.emissive.setHSL(hue, 0.85, 0.55);
      this.rgbRingMat.color.setHSL(hue, 0.85, 0.6);
    }
  }
}
