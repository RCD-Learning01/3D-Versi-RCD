import * as THREE from 'three';

function createNameTagSprite(name, accentColor = '#38bdf8') {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
  ctx.beginPath();
  ctx.roundRect(14, 10, 228, 44, 22);
  ctx.fill();

  ctx.strokeStyle = accentColor;
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 24px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(name.slice(0, 18), 128, 33);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(1.05, 0.26, 1);
  return { sprite, tex, mat };
}

/**
 * Stylized 3D remote player avatar with smooth position/yaw interpolation,
 * floating name badge, and an `audioAnchor` group ready for Phase 4 PositionalAudio.
 */
export class RemotePlayer {
  constructor(scene, playerData) {
    this.scene = scene;
    this.id = playerData.id;
    this.name = playerData.name || playerData.id;
    this.color = playerData.color || '#38bdf8';

    this.group = new THREE.Group();
    this.group.name = `remote-player:${this.id}`;

    this.targetPos = new THREE.Vector3().fromArray(playerData.position || [0, 1.66, 0]);
    this.targetYaw = playerData.yaw || 0;
    this.targetPitch = playerData.pitch || 0;
    this.sittingEntityId = playerData.sittingEntityId || null;

    // Position exposed for MiniMap radar dots
    this.position = new THREE.Vector3(this.targetPos.x, 0, this.targetPos.z);
    this.group.position.set(this.targetPos.x, Math.max(0, this.targetPos.y - 1.66), this.targetPos.z);
    this.group.rotation.y = this.targetYaw;

    this.headGroup = new THREE.Group();
    this.audioAnchor = new THREE.Group();
    this.audioAnchor.position.set(0, 1.55, 0);
    this.group.add(this.audioAnchor);

    this.nameTag = null;
    this.speakingRing = null;

    this._buildAvatar();
    this._rebuildNameTag();
    this.scene.add(this.group);
  }

  _buildAvatar() {
    const accent = new THREE.Color(this.color);
    const bodyMat = new THREE.MeshStandardMaterial({
      color: accent,
      roughness: 0.55,
      metalness: 0.15,
    });
    const darkMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.5,
      metalness: 0.3,
    });
    const skinMat = new THREE.MeshStandardMaterial({
      color: 0xf1f5f9,
      roughness: 0.6,
    });

    // Legs / lower base
    const legs = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 0.45, 6, 12), darkMat);
    legs.position.set(0, 0.42, 0);
    legs.castShadow = true;
    this.group.add(legs);

    // Torso
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.48, 8, 14), bodyMat);
    torso.position.set(0, 1.02, 0);
    torso.castShadow = true;
    this.group.add(torso);

    // Head + forward visor (-Z is forward in Three.js camera space)
    this.headGroup.position.set(0, 1.54, 0);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.18, 16, 14), skinMat);
    head.castShadow = true;
    this.headGroup.add(head);

    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.08, 0.08), darkMat);
    visor.position.set(0, 0.02, -0.15);
    this.headGroup.add(visor);
    this.group.add(this.headGroup);

    // Subtle speaking indicator ring (activated in Phase 4)
    const ringGeo = new THREE.RingGeometry(0.28, 0.34, 24);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x4ade80,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0,
    });
    this.speakingRing = new THREE.Mesh(ringGeo, ringMat);
    this.speakingRing.rotation.x = -Math.PI / 2;
    this.speakingRing.position.set(0, 0.04, 0);
    this.group.add(this.speakingRing);
  }

  _rebuildNameTag() {
    if (this.nameTag) {
      this.group.remove(this.nameTag.sprite);
      this.nameTag.tex.dispose();
      this.nameTag.mat.dispose();
    }
    this.nameTag = createNameTagSprite(this.name, this.color);
    this.nameTag.sprite.position.set(0, 1.98, 0);
    this.group.add(this.nameTag.sprite);
  }

  setName(name) {
    if (!name || name === this.name) return;
    this.name = name;
    this._rebuildNameTag();
  }

  setSpeaking(isSpeaking) {
    if (this.speakingRing) {
      this.speakingRing.material.opacity = isSpeaking ? 0.85 : 0;
    }
  }

  applyNetworkState({ position, yaw, pitch, sittingEntityId }) {
    if (Array.isArray(position) && position.length === 3) {
      this.targetPos.set(position[0], position[1], position[2]);
    }
    if (typeof yaw === 'number') this.targetYaw = yaw;
    if (typeof pitch === 'number') this.targetPitch = pitch;
    this.sittingEntityId = sittingEntityId || null;
  }

  update(dt) {
    const t = Math.min(1, dt * 14);
    const targetGroundY = this.sittingEntityId
      ? Math.max(0, this.targetPos.y - 1.15)
      : Math.max(0, this.targetPos.y - 1.66);

    this.group.position.x = THREE.MathUtils.lerp(this.group.position.x, this.targetPos.x, t);
    this.group.position.y = THREE.MathUtils.lerp(this.group.position.y, targetGroundY, t);
    this.group.position.z = THREE.MathUtils.lerp(this.group.position.z, this.targetPos.z, t);

    // Shortest-angle yaw interpolation
    let deltaYaw = this.targetYaw - this.group.rotation.y;
    while (deltaYaw > Math.PI) deltaYaw -= Math.PI * 2;
    while (deltaYaw < -Math.PI) deltaYaw += Math.PI * 2;
    this.group.rotation.y += deltaYaw * t;

    this.headGroup.rotation.x = THREE.MathUtils.lerp(
      this.headGroup.rotation.x,
      THREE.MathUtils.clamp(this.targetPitch, -0.7, 0.7),
      t
    );

    this.position.set(this.group.position.x, this.group.position.y, this.group.position.z);
  }

  dispose() {
    if (this.nameTag) {
      this.nameTag.tex.dispose();
      this.nameTag.mat.dispose();
    }
    this.group.traverse((child) => {
      if (child.isMesh) {
        child.geometry?.dispose();
        child.material?.dispose();
      }
    });
    if (this.group.parent) {
      this.group.parent.remove(this.group);
    }
  }
}
