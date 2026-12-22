/**
 * Thin top configuration bar displayed during `PC_FOCUS`.
 * Lets the player switch between `csTimer` and `VNC` modes, pick a preset target
 * or enter custom allowlisted host:port + session-only password, connect/disconnect,
 * scramble/reset csTimer, or move/remove the workstation.
 */
export class VncConfigBar {
  constructor(callbacks) {
    this.el = document.getElementById('vnc-config-bar');
    this.callbacks = callbacks || {};

    this.entity = null;
    this.presets = [];
    this.isOpen = false;

    this._bindElements();
    this._fetchPresets();
  }

  _bindElements() {
    if (!this.el) return;

    this.modeCsBtn = document.getElementById('vnc-mode-cstimer');
    this.modeVncBtn = document.getElementById('vnc-mode-vnc');
    this.labelInput = document.getElementById('vnc-label-input');
    this.csActionsEl = document.getElementById('vnc-cstimer-actions');
    this.vncFieldsEl = document.getElementById('vnc-fields');

    this.presetSelect = document.getElementById('vnc-preset-select');
    this.hostInput = document.getElementById('vnc-host-input');
    this.portInput = document.getElementById('vnc-port-input');
    this.passInput = document.getElementById('vnc-pass-input');
    this.connectBtn = document.getElementById('vnc-connect-btn');
    this.statusBadge = document.getElementById('vnc-status-badge');
    this.lockBadge = document.getElementById('vnc-lock-badge');

    this.scrambleBtn = document.getElementById('vnc-scramble-btn');
    this.resetBtn = document.getElementById('vnc-reset-btn');
    this.moveBtn = document.getElementById('vnc-move-btn');
    this.removeBtn = document.getElementById('vnc-remove-btn');
    this.exitBtn = document.getElementById('vnc-exit-btn');

    this.modeCsBtn?.addEventListener('click', () => this._switchMode('cstimer'));
    this.modeVncBtn?.addEventListener('click', () => this._switchMode('vnc'));

    this.labelInput?.addEventListener('change', () => {
      if (!this.entity) return;
      this.entity.setLabel(this.labelInput.value);
      this.callbacks.onConfigChanged?.(this.entity);
    });

    this.presetSelect?.addEventListener('change', () => {
      if (!this.entity) return;
      const targetId = this.presetSelect.value || null;
      this.entity.setVncConfig({ targetId });
      this._syncCustomInputState();
      this.callbacks.onConfigChanged?.(this.entity);
    });

    const syncHostPort = () => {
      if (!this.entity) return;
      const host = this.hostInput.value.trim() || '127.0.0.1';
      const port = Number(this.portInput.value) || 5900;
      this.entity.setVncConfig({ targetId: null, host, port });
      if (this.presetSelect) this.presetSelect.value = '';
      this._syncCustomInputState();
      this.callbacks.onConfigChanged?.(this.entity);
    };

    this.hostInput?.addEventListener('change', syncHostPort);
    this.portInput?.addEventListener('change', syncHostPort);

    this.connectBtn?.addEventListener('click', () => {
      if (!this.entity) return;
      const status = this.callbacks.getStatus?.(this.entity.id) || 'disconnected';
      if (status === 'connected' || status === 'connecting') {
        this.callbacks.onDisconnect?.(this.entity);
      } else {
        const targetId = this.presetSelect?.value || null;
        const host = this.hostInput?.value.trim() || '127.0.0.1';
        const port = Number(this.portInput?.value) || 5900;
        const password = this.passInput?.value || '';
        this.entity.setVncConfig({ targetId, host, port });
        this.callbacks.onConnect?.(this.entity, password);
      }
    });

    this.scrambleBtn?.addEventListener('click', () => this.callbacks.onScramble?.());
    this.resetBtn?.addEventListener('click', () => this.callbacks.onResetRubik?.());
    this.moveBtn?.addEventListener('click', () => this.callbacks.onMove?.(this.entity));
    this.removeBtn?.addEventListener('click', () => this.callbacks.onRemove?.(this.entity));
    this.exitBtn?.addEventListener('click', () => this.callbacks.onExit?.());
  }

  async _fetchPresets() {
    try {
      const res = await fetch('/api/vnc-targets');
      if (!res.ok) return;
      const data = await res.json();
      this.presets = Array.isArray(data?.targets) ? data.targets : [];
      this._renderPresetOptions();
    } catch {
      // Offline mode (no backend running) — custom host:port fields still work
    }
  }

  _renderPresetOptions() {
    if (!this.presetSelect) return;
    const currentVal = this.entity?.props?.vnc?.targetId || '';
    this.presetSelect.innerHTML = '<option value="">Custom Host:Port</option>';
    for (const p of this.presets) {
      const opt = document.createElement('option');
      opt.value = p.id;
      opt.textContent = p.label;
      this.presetSelect.appendChild(opt);
    }
    this.presetSelect.value = currentVal;
  }

  _syncCustomInputState() {
    const usingPreset = Boolean(this.presetSelect?.value);
    if (this.hostInput) this.hostInput.disabled = usingPreset;
    if (this.portInput) this.portInput.disabled = usingPreset;
  }

  _switchMode(mode) {
    if (!this.entity) return;
    this.entity.setMode(mode);
    this._renderState();
    this.callbacks.onModeSwitched?.(this.entity, mode);
    this.callbacks.onConfigChanged?.(this.entity);
  }

  open(entity, savedPassword = '') {
    if (!this.el || !entity) return;
    this.entity = entity;
    this.isOpen = true;
    this.el.classList.remove('hidden');

    if (this.labelInput) this.labelInput.value = entity.props.label || '';
    if (this.hostInput) this.hostInput.value = entity.props.vnc?.host || '127.0.0.1';
    if (this.portInput) this.portInput.value = String(entity.props.vnc?.port || 5900);
    if (this.passInput) this.passInput.value = savedPassword || '';
    this._renderPresetOptions();
    this._renderState();
    if (this.presets.length === 0) {
      this._fetchPresets();
    }
  }

  close() {
    if (!this.el) return;
    this.isOpen = false;
    this.entity = null;
    this.el.classList.add('hidden');
  }

  updateStatus(entityId, status) {
    if (!this.isOpen || !this.entity || this.entity.id !== entityId) return;
    this._applyStatusBadge(status);
  }

  setLockInfo(lockInfo, myPlayerId) {
    if (!this.lockBadge) return;
    if (lockInfo && lockInfo.playerId && lockInfo.playerId !== myPlayerId) {
      this.lockBadge.textContent = `Dikontrol oleh ${lockInfo.playerName}`;
      this.lockBadge.classList.remove('hidden');
    } else {
      this.lockBadge.textContent = '';
      this.lockBadge.classList.add('hidden');
    }
  }

  _applyStatusBadge(status) {
    if (!this.statusBadge || !this.connectBtn) return;
    const labels = {
      connected: ['Connected', '#4ade80', 'Disconnect'],
      connecting: ['Connecting...', '#facc15', 'Cancel'],
      auth_required: ['Password?', '#facc15', 'Connect'],
      auth_failed: ['Auth Failed', '#f87171', 'Retry'],
      error: ['Offline/Blocked', '#f87171', 'Retry'],
      disconnected: ['Disconnected', '#94a3b8', 'Connect'],
    };
    const [text, color, btnLabel] = labels[status] || labels.disconnected;
    this.statusBadge.textContent = text;
    this.statusBadge.style.color = color;
    this.connectBtn.textContent = btnLabel;
  }

  _renderState() {
    if (!this.entity) return;
    const isVnc = this.entity.props.mode === 'vnc';
    this.modeCsBtn?.classList.toggle('active', !isVnc);
    this.modeVncBtn?.classList.toggle('active', isVnc);
    this.csActionsEl?.classList.toggle('hidden', isVnc);
    this.vncFieldsEl?.classList.toggle('hidden', !isVnc);
    this._syncCustomInputState();

    const status = this.callbacks.getStatus?.(this.entity.id) || 'disconnected';
    this._applyStatusBadge(status);
  }
}
