import * as THREE from 'three';

/**
 * Maintains a fixed pool of PointLights already registered in the scene.
 * Repositioning pooled lights to the nearest lit houses avoids Three.js
 * shader recompilation stalls when players build or delete many houses.
 */
export class InteriorLightPool {
  constructor(scene, poolSize = 3) {
    this.scene = scene;
    this.lights = [];
    this.maxDistance = 28;
    this._updateTimer = 0;
    this._tempPos = new THREE.Vector3();

    for (let i = 0; i < poolSize; i++) {
      const light = new THREE.PointLight(0xffe6bd, 0, 14, 1.6);
      if (i < 2) {
        light.castShadow = true;
        light.shadow.mapSize.set(1024, 1024);
        light.shadow.bias = -0.001;
      }
      light.position.set(0, -100, 0);
      this.scene.add(light);
      this.lights.push(light);
    }
  }

  update(dt, cameraPos, houses) {
    this._updateTimer += dt;
    if (this._updateTimer < 0.1) return;
    this._updateTimer = 0;

    const candidates = [];
    for (const h of houses) {
      if (!h.props?.lampOn || !h.getLightAnchorWorldPos) continue;
      h.getLightAnchorWorldPos(this._tempPos);
      const distSq = cameraPos.distanceToSquared(this._tempPos);
      if (distSq <= this.maxDistance * this.maxDistance) {
        candidates.push({
          pos: this._tempPos.clone(),
          distSq,
        });
      }
    }

    candidates.sort((a, b) => a.distSq - b.distSq);

    for (let i = 0; i < this.lights.length; i++) {
      const light = this.lights[i];
      const cand = candidates[i];
      if (cand) {
        light.position.copy(cand.pos);
        light.intensity = 10.5;
      } else {
        light.intensity = 0;
      }
    }
  }
}
