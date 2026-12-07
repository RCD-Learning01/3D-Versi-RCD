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
    const key = items.map(([k, v]) => `${k}:${v}`).join('|');
    if (key === this._lastControlsKey) return;
    this._lastControlsKey = key;

    this.controlsBarEl.innerHTML = items
      .map(([k, v]) => `<span><b>${k}</b> ${v}</span>`)
      .join('');
  }
}
