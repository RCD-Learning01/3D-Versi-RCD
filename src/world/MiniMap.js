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
/**
 * 2D Mini-Map overlay rendered on #minimap-canvas showing the house,
 * patio pool, static city buildings, roads, Rubik's cube location, and player heading.
 */
export class MiniMap {
  constructor(buildingsMeta) {
    this.canvas = document.getElementById('minimap-canvas');
    this.ctx = this.canvas.getContext('2d');
    this.buildingsMeta = buildingsMeta || [];
    this.worldExtent = 42; // maps [-42, 42] to [0, 160]
  }

  _toMap(wx, wz) {
    const size = this.canvas.width;
    const nx = (wx + this.worldExtent) / (this.worldExtent * 2);
    const nz = (wz + this.worldExtent) / (this.worldExtent * 2);
    return [nx * size, nz * size];
  }

  _scale(val) {
    return (val / (this.worldExtent * 2)) * this.canvas.width;
  }

  update(playerPos, playerYaw, rubikPos, doorOpen) {
    const ctx = this.ctx;
    const size = this.canvas.width;

    // Background grass
    ctx.fillStyle = '#1e3a2f';
    ctx.fillRect(0, 0, size, size);

    // Roads
    ctx.fillStyle = '#334155';
    const roads = [
      { x: 0, z: 15, w: 60, d: 6 },
      { x: 0, z: -23, w: 60, d: 6 },
      { x: -21, z: -4, w: 6, d: 44 },
      { x: 21, z: -4, w: 6, d: 44 },
    ];
    for (const r of roads) {
      const [rx, rz] = this._toMap(r.x - r.w / 2, r.z - r.d / 2);
      ctx.fillRect(rx, rz, this._scale(r.w), this._scale(r.d));
    }

    // Static buildings
    ctx.fillStyle = '#64748b';
    for (const b of this.buildingsMeta) {
      const [bx, bz] = this._toMap(b.x - b.w / 2, b.z - b.d / 2);
      ctx.fillRect(bx, bz, this._scale(b.w), this._scale(b.d));
    }

    // Pool
    ctx.fillStyle = '#0ea5e9';
    const [px, pz] = this._toMap(1.9, 5.4);
    ctx.fillRect(px, pz, this._scale(4.2), this._scale(4.8));

    // House footprint
    ctx.fillStyle = '#e2e8f0';
    const [hx, hz] = this._toMap(-5.0, -4.5);
    ctx.fillRect(hx, hz, this._scale(10.0), this._scale(9.0));
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(hx, hz, this._scale(10.0), this._scale(9.0));

    // Desk & Sofa inside house
    ctx.fillStyle = '#a16207';
    const [dx, dz] = this._toMap(-1.2, -2.75);
    ctx.fillRect(dx, dz, this._scale(2.4), this._scale(1.1));

    ctx.fillStyle = '#475569';
    const [sx, sz] = this._toMap(-3.8, -0.8);
    ctx.fillRect(sx, sz, this._scale(1.0), this._scale(2.2));

    // Door indicator
    ctx.fillStyle = doorOpen ? '#22c55e' : '#ef4444';
    const [drx, drz] = this._toMap(-0.8, 4.4);
    ctx.fillRect(drx, drz, this._scale(1.6), 2.5);

    // Rubik's cube marker
    if (rubikPos) {
      const [cx, cz] = this._toMap(rubikPos.x, rubikPos.z);
      ctx.fillStyle = '#f59e0b';
      ctx.beginPath();
      ctx.arc(cx, cz, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Player arrow
    const [plx, plz] = this._toMap(playerPos.x, playerPos.z);
    ctx.save();
    ctx.translate(plx, plz);
    // In Three.js yaw=0 looks toward -Z (up on map -> -Y on canvas)
    ctx.rotate(-playerYaw);
    ctx.fillStyle = '#38bdf8';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(0, -6);
    ctx.lineTo(4.5, 4.5);
    ctx.lineTo(0, 2);
    ctx.lineTo(-4.5, 4.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
}
