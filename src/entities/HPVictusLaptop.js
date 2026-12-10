/* AIGEN - saya ingin membuat sebuah aplikasi dari 3d threejs dengan open world seperti dibawah ini. apakah anda bisa buatkan plannya dulu buat kita plan sebelum implementasi codenya?

Ide = Open World + rubik
Deskripsi:
Ceritanya dalam suatu ruangan yang ada mejanya, trus ada rubik yang bisa dipegang, dimainin, diletakkan, dilempar. Environment bisa diinteraksi seperti sakelar lampu, laptop untuk time, pintu bisa dibuka, Bisa keluar dari ruangan dan ada mapnya kecil untuk diexplore.

Konsep
Konsep Utama
Open World (mini) → https://sketchfab.com/3d-models/2025-09-29modernmodularpoolhousetypenewvi-6f9e6a6cd95a4186a382a22d65a5fe0b

Dalam ruangannya ada:
Meja, diatasnya ada rubik & laptop HP Victus untuk menampilkan stopwatch
Rubik dapat diinteraksi, bisa diputar, diambil, diletakkan, dilempar
Sofa (bisa didudukin)
Lampu ceiling & saklar lampunya (bisa interaksi)
Pintu untuk keluar rumah
Di luar rumah ada model kota statis
Stack
HTML & JS
Graphics Library: [THREE.js](http://three.js)
Models
SketchLab 3D model (meja, laptop, rubik 3x3)
https://cstimer.net/ (Opsional)
Jadi kita berada di suatu ruangan, ada meja dan diatasnya ada sebuah rubik, ketika kita klik rubik, nanti kita bisa memainkan sepuasnya dan tidak ada pop up atau warning atau apapun itu, karena ini simulator jadi gak perlu kompleks.
Optional: Kalau mau ada laptop buat sebagai timernya seperti web cstimer dan ketika rubik dimainkan, akan ada timernya.

untuk model hp victus gamingnya sudah saya masukkan di folder yaa. */
import * as THREE from 'three';
import laptopFbxUrl from '../../hp-victus-gaming-laptop/source/Laptops.fbx?url';
import diffUrl from '../../hp-victus-gaming-laptop/textures/texture_diff.png?url';
import metalUrl from '../../hp-victus-gaming-laptop/textures/texture_metal.png?url';
import normalUrl from '../../hp-victus-gaming-laptop/textures/texture_normal.png?url';
import occlusionUrl from '../../hp-victus-gaming-laptop/textures/texture_occlusion.png?url';
import roughUrl from '../../hp-victus-gaming-laptop/textures/texture_rough.png?url';

/**
 * Loads the user's HP Victus Gaming Laptop FBX model with all 5 PBR textures,
 * places it on the desk, and renders a live csTimer-style stopwatch onto a
 * CanvasTexture screen mounted on the laptop display.
 */
export class HPVictusLaptop {
  constructor(scene, assetLoader, position, rotationY = -0.25) {
    this.scene = scene;
    this.assetLoader = assetLoader;
    this.group = new THREE.Group();
    this.group.position.copy(position);
    this.group.rotation.y = rotationY;

    this.interactables = [];

    // csTimer state
    this.state = 'IDLE'; // IDLE | READY | RUNNING | SOLVED
    this.elapsedMs = 0;
    this.scrambleText = "R U R' U' F2 D L' B2 U2 R'";
    this.history = []; // last 5 solve times in seconds
    this.lastRenderTime = 0;

    // Offscreen 2D canvas for csTimer UI
    this.screenCanvas = document.createElement('canvas');
    this.screenCanvas.width = 640;
    this.screenCanvas.height = 400;
    this.screenCtx = this.screenCanvas.getContext('2d');
    this.screenTexture = new THREE.CanvasTexture(this.screenCanvas);
    this.screenTexture.colorSpace = THREE.SRGBColorSpace;

    this.screenMesh = null;
    this.scene.add(this.group);

    this._redrawScreen();
    this._loadModel();
  }

  async _loadModel() {
    try {
      const [diffTex, metalTex, normalTex, aoTex, roughTex] = await Promise.all([
        this.assetLoader.loadTexture(diffUrl, true),
        this.assetLoader.loadTexture(metalUrl, false),
        this.assetLoader.loadTexture(normalUrl, false),
        this.assetLoader.loadTexture(occlusionUrl, false),
        this.assetLoader.loadTexture(roughUrl, false),
      ]);

      // Redirect FBX internal texture references to our local imported texture URLs
      const urlModifier = (url) => {
        const lower = url.toLowerCase();
        if (lower.includes('diff')) return diffUrl;
        if (lower.includes('metal')) return metalUrl;
        if (lower.includes('normal')) return normalUrl;
        if (lower.includes('occlusion') || lower.includes('ao')) return occlusionUrl;
        if (lower.includes('rough')) return roughUrl;
        return url;
      };

      const fbx = await this.assetLoader.loadFBX(laptopFbxUrl, urlModifier);

      const pbrMat = new THREE.MeshStandardMaterial({
        map: diffTex,
        metalnessMap: metalTex,
        normalMap: normalTex,
        aoMap: aoTex,
        aoMapIntensity: 0.7,
        roughnessMap: roughTex,
        roughness: 0.85,
        metalness: 0.8,
      });

      fbx.traverse((child) => {
        if (child.isMesh) {
          child.castShadow = true;
          child.receiveShadow = true;
          // Ensure uv1 exists for aoMap in Three.js
          if (child.geometry && child.geometry.attributes.uv && !child.geometry.attributes.uv1) {
            child.geometry.setAttribute('uv1', child.geometry.attributes.uv);
          }
          child.material = pbrMat;
          child.userData = { interactType: 'laptop' };
          this.interactables.push(child);
        }
      });

      // Normalize FBX scale to ~0.38m width (16-inch laptop) and place bottom flush at local y=0
      const rawBox = new THREE.Box3().setFromObject(fbx);
      const rawSize = new THREE.Vector3();
      rawBox.getSize(rawSize);
      const maxDim = Math.max(rawSize.x, rawSize.y, rawSize.z, 0.001);
      const scale = 0.38 / maxDim;
      fbx.scale.setScalar(scale);

      fbx.updateMatrixWorld(true);
      const scaledBox = new THREE.Box3().setFromObject(fbx);
      const center = new THREE.Vector3();
      scaledBox.getCenter(center);

      fbx.position.x -= center.x;
      fbx.position.z -= center.z;
      fbx.position.y -= scaledBox.min.y;

      this.group.add(fbx);

      // Mount csTimer display aligned to the measured lid geometry of Laptops.fbx
      this._attachScreenPlane(scale, center);
    } catch (err) {
      console.warn('Gagal memuat Laptops.fbx, menggunakan fallback mesh:', err);
      this._buildFallbackLaptop();
    }
  }

  _attachScreenPlane(scale, scaledCenter) {
    // Measured raw lid geometry: hinge at y=2.8, z=-10.99; top at y=24.5, z=-16.79
    const screenW = 31.4 * scale;
    const screenH = 18.6 * scale;
    const screenGeo = new THREE.PlaneGeometry(screenW, screenH);
    const screenMat = new THREE.MeshBasicMaterial({
      map: this.screenTexture,
    });
    this.screenMesh = new THREE.Mesh(screenGeo, screenMat);

    const rawMidY = 14.15 * scale;
    const rawMidZ = -13.7 * scale - scaledCenter.z + 0.65 * scale;
    this.screenMesh.position.set(0, rawMidY, rawMidZ);
    this.screenMesh.rotation.x = -Math.atan2(5.8, 21.7);
    this.screenMesh.userData = { interactType: 'laptop' };
    this.group.add(this.screenMesh);
    this.interactables.push(this.screenMesh);
  }

  _buildFallbackLaptop() {
    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.4,
      metalness: 0.7,
    });
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.02, 0.26), bodyMat);
    base.position.set(0, 0.01, 0);
    base.castShadow = true;
    base.userData = { interactType: 'laptop' };
    this.group.add(base);

    const lidPivot = new THREE.Group();
    lidPivot.position.set(0, 0.02, -0.125);
    lidPivot.rotation.x = -0.22;

    const lid = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.24, 0.012), bodyMat);
    lid.position.set(0, 0.12, 0);
    lid.castShadow = true;
    lid.userData = { interactType: 'laptop' };
    lidPivot.add(lid);

    this.screenMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(0.35, 0.21),
      new THREE.MeshBasicMaterial({ map: this.screenTexture })
    );
    this.screenMesh.position.set(0, 0.12, 0.007);
    this.screenMesh.userData = { interactType: 'laptop' };
    lidPivot.add(this.screenMesh);

    this.group.add(lidPivot);
    this.interactables.push(base, lid, this.screenMesh);
  }

  setScramble(scrambleStr) {
    this.scrambleText = scrambleStr;
    this.state = 'READY';
    this.elapsedMs = 0;
    this._redrawScreen();
  }

  startTimer() {
    if (this.state === 'RUNNING') return;
    this.elapsedMs = 0;
    this.state = 'RUNNING';
    this._redrawScreen();
  }

  stopTimer(solved = true) {
    if (this.state !== 'RUNNING') return;
    this.state = solved ? 'SOLVED' : 'IDLE';
    if (solved && this.elapsedMs > 50) {
      this.history.unshift((this.elapsedMs / 1000).toFixed(2));
      if (this.history.length > 5) this.history.pop();
    }
    this._redrawScreen();
  }

  resetToIdle() {
    this.state = 'IDLE';
    this.elapsedMs = 0;
    this._redrawScreen();
  }

  update(dt) {
    if (this.state === 'RUNNING') {
      this.elapsedMs += dt * 1000;
      const now = performance.now();
      if (now - this.lastRenderTime > 32) {
        this.lastRenderTime = now;
        this._redrawScreen();
      }
    }
  }

  _formatTime(ms) {
    const totalSec = ms / 1000;
    if (totalSec >= 60) {
      const mins = Math.floor(totalSec / 60);
      const secs = (totalSec % 60).toFixed(2).padStart(5, '0');
      return `${mins}:${secs}`;
    }
    return totalSec.toFixed(3);
  }

  _redrawScreen() {
    const ctx = this.screenCtx;
    const w = this.screenCanvas.width;
    const h = this.screenCanvas.height;

    // csTimer dark-blue/slate theme
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, w, h);

    // Top bar (scramble)
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(0, 0, w, 78);

    ctx.fillStyle = '#38bdf8';
    ctx.font = 'bold 16px monospace';
    ctx.textAlign = 'left';
    ctx.fillText('csTimer • HP VICTUS 3x3', 18, 24);

    ctx.fillStyle = '#e2e8f0';
    ctx.font = 'bold 20px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(this.scrambleText, w / 2, 58, w - 32);

    // Status pill
    let statusColor = '#94a3b8';
    let statusLabel = 'FREE PLAY';
    if (this.state === 'READY') {
      statusColor = '#facc15';
      statusLabel = 'READY (PUTAR RUBIK UNTUK MULAI)';
    } else if (this.state === 'RUNNING') {
      statusColor = '#4ade80';
      statusLabel = 'SOLVING...';
    } else if (this.state === 'SOLVED') {
      statusColor = '#38bdf8';
      statusLabel = 'SOLVED!';
    }

    ctx.fillStyle = statusColor;
    ctx.font = 'bold 15px sans-serif';
    ctx.fillText(statusLabel, w / 2, 122);

    // Main stopwatch digits
    ctx.fillStyle =
      this.state === 'RUNNING'
        ? '#4ade80'
        : this.state === 'READY'
        ? '#fde047'
        : '#f8fafc';
    ctx.font = 'bold 94px monospace';
    ctx.fillText(this._formatTime(this.elapsedMs), w / 2, 232);

    // Bottom history panel
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(20, 292, w - 40, 88);

    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 14px monospace';
    ctx.textAlign = 'left';
    ctx.fillText('LAST SOLVES:', 34, 318);

    ctx.fillStyle = '#e2e8f0';
    ctx.font = '18px monospace';
    const histText =
      this.history.length > 0
        ? this.history.map((t, i) => `#${i + 1} ${t}s`).join('   ')
        : 'Tekan [E] di laptop / [X] untuk Scramble baru';
    ctx.fillText(histText, 34, 354, w - 68);

    this.screenTexture.needsUpdate = true;
  }
}
