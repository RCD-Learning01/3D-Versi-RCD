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
 * Minimal, non-intrusive HUD overlay (crosshair, contextual prompt, mode badge, controls legend).
 * Never displays modal popups or blocking warnings.
 */
export class HudOverlay {
  constructor() {
    this.crosshairEl = document.getElementById('crosshair');
    this.promptEl = document.getElementById('prompt');
    this.modeTextEl = document.getElementById('mode-text');
    this.controlsBarEl = document.getElementById('controls-bar');
    this._lastControlsKey = '';
  }

  setPrompt(text, active = false) {
    if (text) {
      this.promptEl.textContent = text;
      this.promptEl.classList.remove('hidden');
    } else {
      this.promptEl.classList.add('hidden');
    }

    if (active) {
      this.crosshairEl.classList.add('active');
    } else {
      this.crosshairEl.classList.remove('active');
    }
  }

  setCrosshairVisible(visible) {
    if (visible) {
      this.crosshairEl.classList.remove('hidden');
    } else {
      this.crosshairEl.classList.add('hidden');
    }
  }

  setModeBadge(text) {
    this.modeTextEl.textContent = text;
  }

  setControls(items) {
    const key = items.map(([k, v, active]) => `${k}:${v}:${active ? 1 : 0}`).join('|');
    if (key === this._lastControlsKey) return;
    this._lastControlsKey = key;

    this.controlsBarEl.innerHTML = items
      .map(([k, v, active]) => `<span${active ? ' class="active"' : ''}><b>${k}</b> ${v}</span>`)
      .join('');
  }
}
