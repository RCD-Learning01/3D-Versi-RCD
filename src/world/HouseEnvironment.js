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

function createWoodTexture() {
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
  return tex;
}

/**
 * Builds the modern modular interior room:
 * floor, walls with large glass windows, desk, sittable sofa,
 * ceiling lamp + wall switch, and hinged exit door.
 */
export class HouseEnvironment {
  constructor(scene, physics) {
    this.scene = scene;
    this.physics = physics;
    this.group = new THREE.Group();

    this.interactables = [];

    // State
    this.lampOn = true;
    this.doorOpen = false;
    this.doorAngle = 0;
    this.targetDoorAngle = 0;

    // References
    this.ceilingPointLight = null;
    this.ceilingSpotLight = null;
    this.lampBulbMat = null;
    this.switchLever = null;
    this.doorPivot = null;
    this.doorCollider = null;

    // Desk & Sofa metadata
    this.deskTopY = 0.78;
    this.sofaSeatPos = new THREE.Vector3(-3.05, 1.15, 0.3);
    this.sofaStandPos = new THREE.Vector3(-2.0, 0, 0.3);
    this.sofaLookTarget = new THREE.Vector3(0.1, 1.05, -2.1);

    this._buildRoomShell();
    this._buildCeilingLampAndSwitch();
    this._buildHingedDoor();
    this._buildDesk();
    this._buildSofa();
    this._buildRoomDecor();

    this.scene.add(this.group);
  }

  _addWallBox(x, y, z, w, h, d, mat, castShadow = true) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    this.group.add(mesh);

    this.physics.addStaticBox({
      x,
      y,
      z,
      width: w,
      height: h,
      depth: d,
      blocksPlayer: true,
      tag: 'wall',
    });
    return mesh;
  }

  _addGlassPane(x, y, z, w, h, d) {
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0xdbeafe,
      roughness: 0.08,
      metalness: 0.05,
      transmission: 0.68,
      transparent: true,
      opacity: 0.42,
    });
    const glass = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), glassMat);
    glass.position.set(x, y, z);
    this.group.add(glass);

    this.physics.addStaticBox({
      x,
      y,
      z,
      width: w,
      height: h,
      depth: Math.max(d, 0.16),
      blocksPlayer: true,
      tag: 'window-glass',
    });
  }

  _buildRoomShell() {
    const woodTex = createWoodTexture();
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

    // Interior floor (10m x 9m)
    const floor = new THREE.Mesh(new THREE.BoxGeometry(10.0, 0.08, 9.0), floorMat);
    floor.position.set(0, -0.02, 0);
    floor.receiveShadow = true;
    this.group.add(floor);

    // Ceiling + overhanging modern roof slab
    const ceiling = new THREE.Mesh(new THREE.BoxGeometry(11.6, 0.24, 10.6), wallMat);
    ceiling.position.set(0, 3.72, 0);
    ceiling.castShadow = true;
    ceiling.receiveShadow = true;
    this.group.add(ceiling);

    // Roof trim
    const roofTrim = new THREE.Mesh(new THREE.BoxGeometry(11.7, 0.12, 10.7), trimMat);
    roofTrim.position.set(0, 3.86, 0);
    this.group.add(roofTrim);

    // Back wall (z = -4.5) with wide panoramic window behind desk
    this._addWallBox(-3.6, 1.8, -4.5, 2.8, 3.6, 0.2, accentWallMat);
    this._addWallBox(3.6, 1.8, -4.5, 2.8, 3.6, 0.2, accentWallMat);
    this._addWallBox(0, 0.45, -4.5, 4.4, 0.9, 0.2, accentWallMat);
    this._addWallBox(0, 3.15, -4.5, 4.4, 0.9, 0.2, accentWallMat);
    this._addGlassPane(0, 1.8, -4.5, 4.4, 1.8, 0.06);

    // Left wall (x = -5.0) with window near sofa
    this._addWallBox(-5.0, 1.8, -2.85, 0.2, 3.6, 3.3, wallMat);
    this._addWallBox(-5.0, 1.8, 2.85, 0.2, 3.6, 3.3, wallMat);
    this._addWallBox(-5.0, 0.5, 0, 0.2, 1.0, 2.4, wallMat);
    this._addWallBox(-5.0, 3.2, 0, 0.2, 0.8, 2.4, wallMat);
    this._addGlassPane(-5.0, 1.9, 0, 0.06, 1.8, 2.4);

    // Right wall (x = 5.0) solid modern wall
    this._addWallBox(5.0, 1.8, 0, 0.2, 3.6, 9.0, wallMat);

    // Front wall (z = 4.5) with central doorway x in [-0.8, 0.8], y in [0, 2.4]
    // Transom above door
    this._addWallBox(0, 3.0, 4.5, 1.6, 1.2, 0.2, wallMat);
    // Left & Right door jamb pillars
    this._addWallBox(-1.15, 1.8, 4.5, 0.7, 3.6, 0.2, wallMat);
    this._addWallBox(1.15, 1.8, 4.5, 0.7, 3.6, 0.2, wallMat);
    // Outer corners
    this._addWallBox(-4.4, 1.8, 4.5, 1.2, 3.6, 0.2, wallMat);
    this._addWallBox(4.4, 1.8, 4.5, 1.2, 3.6, 0.2, wallMat);
    // Front large glass windows flanking doorway
    this._addWallBox(-2.65, 0.2, 4.5, 2.3, 0.4, 0.2, wallMat);
    this._addWallBox(-2.65, 3.25, 4.5, 2.3, 0.7, 0.2, wallMat);
    this._addGlassPane(-2.65, 1.65, 4.5, 2.3, 2.5, 0.06);

    this._addWallBox(2.65, 0.2, 4.5, 2.3, 0.4, 0.2, wallMat);
    this._addWallBox(2.65, 3.25, 4.5, 2.3, 0.7, 0.2, wallMat);
    this._addGlassPane(2.65, 1.65, 4.5, 2.3, 2.5, 0.06);

    // Door frame trim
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

  _buildCeilingLampAndSwitch() {
    const fixtureMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.4,
      metalness: 0.5,
    });
    /* AIMOD - lampu di dalam ruangan rumah eksposurenya diperbaiki */
    this.lampBulbMat = new THREE.MeshStandardMaterial({
      color: 0xfffbeb,
      emissive: 0xffe4b5,
      emissiveIntensity: 1.15,
      roughness: 0.25,
    });

    const mount = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.08, 20), fixtureMat);
    mount.position.set(0, 3.56, 0);
    this.group.add(mount);

    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.35, 10), fixtureMat);
    rod.position.set(0, 3.36, 0);
    this.group.add(rod);

    const shade = new THREE.Mesh(
      new THREE.CylinderGeometry(0.16, 0.42, 0.22, 24, 1, true),
      fixtureMat
    );
    shade.material.side = THREE.DoubleSide;
    shade.position.set(0, 3.12, 0);
    this.group.add(shade);

    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.11, 16, 16), this.lampBulbMat);
    bulb.position.set(0, 3.08, 0);
    this.group.add(bulb);

    /* AIMOD - lampu di dalam ruangan rumah eksposurenya diperbaiki */
    // Lights
    this.ceilingPointLight = new THREE.PointLight(0xffe6bd, 8.5, 13, 1.7);
    this.ceilingPointLight.position.set(0, 2.98, 0);
    this.ceilingPointLight.castShadow = true;
    this.ceilingPointLight.shadow.mapSize.set(1024, 1024);
    this.ceilingPointLight.shadow.bias = -0.001;
    this.group.add(this.ceilingPointLight);

    this.ceilingSpotLight = new THREE.SpotLight(0xfff0d4, 10.5, 11, Math.PI * 0.34, 0.72, 1.6);
    this.ceilingSpotLight.position.set(0, 3.0, -0.4);
    this.ceilingSpotLight.target.position.set(0, 0.78, -2.1);
    this.group.add(this.ceilingSpotLight);
    this.group.add(this.ceilingSpotLight.target);

    // Wall Light Switch next to door (inside, right side x=1.18, y=1.32, z=4.38)
    const switchGroup = new THREE.Group();
    switchGroup.position.set(1.18, 1.32, 4.38);

    const plateMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.4 });
    const leverMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.3 });

    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.22, 0.03), plateMat);
    plate.userData = { interactType: 'lightSwitch' };
    switchGroup.add(plate);

    this.switchLever = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.08, 0.04), leverMat);
    this.switchLever.position.set(0, 0, -0.02);
    this.switchLever.rotation.x = -0.25;
    this.switchLever.userData = { interactType: 'lightSwitch' };
    switchGroup.add(this.switchLever);

    // Small LED indicator dot on switch
    this.switchLedMat = new THREE.MeshStandardMaterial({
      color: 0x22c55e,
      emissive: 0x22c55e,
      emissiveIntensity: 1.5,
    });
    const led = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.012, 0.01), this.switchLedMat);
    led.position.set(0, 0.075, -0.018);
    switchGroup.add(led);

    this.group.add(switchGroup);
    this.interactables.push(plate, this.switchLever);
  }

  /* AIMOD - lampu di dalam ruangan rumah eksposurenya diperbaiki */
  toggleLamp() {
    this.lampOn = !this.lampOn;
    this.ceilingPointLight.intensity = this.lampOn ? 8.5 : 0;
    this.ceilingSpotLight.intensity = this.lampOn ? 10.5 : 0;
    this.lampBulbMat.emissiveIntensity = this.lampOn ? 1.15 : 0.04;
    this.switchLever.rotation.x = this.lampOn ? -0.25 : 0.25;
    this.switchLedMat.color.setHex(this.lampOn ? 0x22c55e : 0xef4444);
    this.switchLedMat.emissive.setHex(this.lampOn ? 0x22c55e : 0xef4444);
  }

  _buildHingedDoor() {
    // Hinge at (-0.78, 0, 4.5), swings outward (+z)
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
    leaf.userData = { interactType: 'door' };
    this.doorPivot.add(leaf);

    // Glass inset strip on modern door
    const doorGlass = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 1.65, 0.08),
      new THREE.MeshPhysicalMaterial({
        color: 0xdbeafe,
        roughness: 0.1,
        transmission: 0.6,
        transparent: true,
        opacity: 0.5,
      })
    );
    doorGlass.position.set(1.12, 1.25, 0);
    doorGlass.userData = { interactType: 'door' };
    this.doorPivot.add(doorGlass);

    // Handles both sides
    const handleIn = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.035, 0.14), handleMat);
    handleIn.position.set(1.38, 1.05, -0.05);
    handleIn.userData = { interactType: 'door' };
    this.doorPivot.add(handleIn);

    const handleOut = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.035, 0.14), handleMat);
    handleOut.position.set(1.38, 1.05, 0.05);
    handleOut.userData = { interactType: 'door' };
    this.doorPivot.add(handleOut);

    this.group.add(this.doorPivot);
    this.interactables.push(leaf, doorGlass, handleIn, handleOut);

    // Door collider (disabled when open)
    const { body, colliderRecord } = this.physics.addStaticBox({
      x: 0,
      y: 1.2,
      z: 4.5,
      width: 1.6,
      height: 2.4,
      depth: 0.18,
      blocksPlayer: true,
      tag: 'door',
    });
    this.doorCollider = colliderRecord;
    this.doorBody = body;
  }

  toggleDoor() {
    this.doorOpen = !this.doorOpen;
    this.targetDoorAngle = this.doorOpen ? -Math.PI * 0.54 : 0;
    if (this.doorCollider) {
      this.doorCollider.enabled = !this.doorOpen;
    }
    if (this.doorBody) {
      this.doorBody.collisionResponse = !this.doorOpen;
      this.doorBody.position.set(
        this.doorOpen ? -1.4 : 0,
        1.2,
        this.doorOpen ? 5.25 : 4.5
      );
    }
  }

  _buildDesk() {
    // Desk centered at (0, 0, -2.2), top at y = 0.78
    const deskW = 2.4;
    const deskD = 1.1;
    const topThick = 0.06;
    const legH = this.deskTopY - topThick;

    const topMat = new THREE.MeshStandardMaterial({
      color: 0x8b5e3c,
      roughness: 0.55,
      metalness: 0.05,
    });
    const legMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.45,
      metalness: 0.6,
    });

    const top = new THREE.Mesh(new THREE.BoxGeometry(deskW, topThick, deskD), topMat);
    top.position.set(0, this.deskTopY - topThick / 2, -2.2);
    top.castShadow = true;
    top.receiveShadow = true;
    this.group.add(top);

    const legOffsets = [
      [-deskW / 2 + 0.08, -2.2 - deskD / 2 + 0.08],
      [deskW / 2 - 0.08, -2.2 - deskD / 2 + 0.08],
      [-deskW / 2 + 0.08, -2.2 + deskD / 2 - 0.08],
      [deskW / 2 - 0.08, -2.2 + deskD / 2 - 0.08],
    ];
    for (const [lx, lz] of legOffsets) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.07, legH, 0.07), legMat);
      leg.position.set(lx, legH / 2, lz);
      leg.castShadow = true;
      leg.receiveShadow = true;
      this.group.add(leg);
    }

    // Desk mat (mouse/cube pad)
    const matMesh = new THREE.Mesh(
      new THREE.BoxGeometry(1.15, 0.008, 0.55),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.85 })
    );
    matMesh.position.set(-0.3, this.deskTopY + 0.004, -2.08);
    matMesh.receiveShadow = true;
    this.group.add(matMesh);

    // Desk physics collider (solid tabletop & volume)
    this.physics.addStaticBox({
      x: 0,
      y: this.deskTopY / 2,
      z: -2.2,
      width: deskW,
      height: this.deskTopY,
      depth: deskD,
      blocksPlayer: true,
      tag: 'desk',
    });
  }

  _buildSofa() {
    const sofaGroup = new THREE.Group();
    sofaGroup.position.set(-3.3, 0, 0.3);

    const fabricMat = new THREE.MeshStandardMaterial({
      color: 0x475569,
      roughness: 0.9,
    });
    const cushionMat = new THREE.MeshStandardMaterial({
      color: 0x64748b,
      roughness: 0.85,
    });
    const woodLegMat = new THREE.MeshStandardMaterial({
      color: 0x5c3d28,
      roughness: 0.6,
    });

    const addPart = (geo, mat, x, y, z) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.castShadow = true;
      m.receiveShadow = true;
      m.userData = { interactType: 'sofa' };
      sofaGroup.add(m);
      this.interactables.push(m);
      return m;
    };

    // Base & legs
    addPart(new THREE.BoxGeometry(1.05, 0.22, 2.3), fabricMat, 0, 0.22, 0);
    for (const [lx, lz] of [
      [-0.42, -1.02],
      [0.42, -1.02],
      [-0.42, 1.02],
      [0.42, 1.02],
    ]) {
      addPart(new THREE.CylinderGeometry(0.035, 0.025, 0.12, 8), woodLegMat, lx, 0.06, lz);
    }

    // Backrest (on -X side, facing +X into room)
    addPart(new THREE.BoxGeometry(0.24, 0.72, 2.3), fabricMat, -0.4, 0.62, 0);

    // Armrests
    addPart(new THREE.BoxGeometry(1.05, 0.45, 0.22), fabricMat, 0, 0.48, -1.04);
    addPart(new THREE.BoxGeometry(1.05, 0.45, 0.22), fabricMat, 0, 0.48, 1.04);

    // Seat cushions
    addPart(new THREE.BoxGeometry(0.82, 0.14, 0.9), cushionMat, 0.1, 0.39, -0.46);
    addPart(new THREE.BoxGeometry(0.82, 0.14, 0.9), cushionMat, 0.1, 0.39, 0.46);

    // Throw pillow
    const pillow = new THREE.Mesh(
      new THREE.BoxGeometry(0.16, 0.34, 0.38),
      new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.8 })
    );
    pillow.position.set(-0.18, 0.6, -0.68);
    pillow.rotation.z = -0.25;
    pillow.castShadow = true;
    pillow.userData = { interactType: 'sofa' };
    sofaGroup.add(pillow);
    this.interactables.push(pillow);

    this.group.add(sofaGroup);

    this.physics.addStaticBox({
      x: -3.3,
      y: 0.45,
      z: 0.3,
      width: 1.15,
      height: 0.9,
      depth: 2.35,
      blocksPlayer: true,
      tag: 'sofa',
    });
  }

  _buildRoomDecor() {
    // Cozy rug in center of room
    const rug = new THREE.Mesh(
      new THREE.BoxGeometry(3.4, 0.015, 2.6),
      new THREE.MeshStandardMaterial({ color: 0xd6d3d1, roughness: 0.95 })
    );
    rug.position.set(-0.6, 0.025, 0.3);
    rug.receiveShadow = true;
    this.group.add(rug);

    // Bookshelf / cabinet on right wall
    const shelfMat = new THREE.MeshStandardMaterial({ color: 0x5c3d28, roughness: 0.65 });
    const shelf = new THREE.Mesh(new THREE.BoxGeometry(0.55, 1.85, 1.6), shelfMat);
    shelf.position.set(4.55, 0.925, -1.2);
    shelf.castShadow = true;
    shelf.receiveShadow = true;
    this.group.add(shelf);

    this.physics.addStaticBox({
      x: 4.55,
      y: 0.925,
      z: -1.2,
      width: 0.6,
      height: 1.85,
      depth: 1.65,
      blocksPlayer: true,
      tag: 'bookshelf',
    });

    // Potted indoor plant in corner
    const pot = new THREE.Mesh(
      new THREE.CylinderGeometry(0.22, 0.16, 0.38, 12),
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

  /* AIMOD - lalu perbaiki teks buat klik object kan harus pakai keyboard huruf E kecuali mau diubah konsepnya pakai click */
  getPromptForType(type) {
    switch (type) {
      case 'door':
        return this.doorOpen ? '[E] / Klik: Tutup Pintu' : '[E] / Klik: Buka Pintu';
      case 'lightSwitch':
        return this.lampOn ? '[E] / Klik: Matikan Lampu' : '[E] / Klik: Nyalakan Lampu';
      case 'sofa':
        return '[E] / Klik: Duduk di Sofa';
      case 'laptop':
        return '[E] / Klik: Scramble & Reset Timer';
      default:
        return '';
    }
  }

  update(dt) {
    // Smooth hinged door swing
    this.doorAngle = THREE.MathUtils.lerp(
      this.doorAngle,
      this.targetDoorAngle,
      Math.min(1, dt * 8)
    );
    this.doorPivot.rotation.y = this.doorAngle;
  }
}
