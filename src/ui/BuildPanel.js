import { ENTITY_TYPES } from '../world/WorldConfig.js';

const TABS = [
  { id: 'building', label: 'Bangunan' },
  { id: 'furniture', label: 'Furnitur' },
  { id: 'workstation', label: 'PC & Laptop' },
  { id: 'vehicle', label: 'Kendaraan' },
  { id: 'world', label: 'World Save' },
];

/**
 * Compact tabbed Build Sandbox panel toggled with `B`.
 */
export class BuildPanel {
  constructor(callbacks) {
    this.el = document.getElementById('build-panel');
    this.tabsEl = document.getElementById('build-tabs');
    this.bodyEl = document.getElementById('build-body');
    this.closeBtn = document.getElementById('build-close-btn');
    this.callbacks = callbacks || {};

    this.isOpen = false;
    this.activeTab = 'building';

    if (this.closeBtn) {
      this.closeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.close();
      });
    }
    this._renderTabs();
    this._renderBody();
  }

  open() {
    if (!this.el) return;
    this.isOpen = true;
    this.el.classList.remove('hidden');
    this._renderBody();
    this.callbacks.onVisibilityChange?.(true);
  }

  close() {
    if (!this.el) return;
    this.isOpen = false;
    this.el.classList.add('hidden');
    this.callbacks.onVisibilityChange?.(false);
  }

  toggle() {
    if (this.isOpen) this.close();
    else this.open();
  }

  _renderTabs() {
    if (!this.tabsEl) return;
    this.tabsEl.innerHTML = '';
    for (const t of TABS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `build-tab ${t.id === this.activeTab ? 'active' : ''}`;
      btn.textContent = t.label;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.activeTab = t.id;
        this._renderTabs();
        this._renderBody();
      });
      this.tabsEl.appendChild(btn);
    }
  }

  _renderBody() {
    if (!this.bodyEl) return;
    this.bodyEl.innerHTML = '';

    if (this.activeTab === 'world') {
      const actions = [
        { label: 'Save ke LocalStorage', desc: 'Simpan state world saat ini di browser', fn: () => this.callbacks.onSave?.() },
        { label: 'Export JSON', desc: 'Unduh file snapshot world.json', fn: () => this.callbacks.onExport?.() },
        { label: 'Import JSON', desc: 'Muat snapshot world dari file .json', fn: () => this._triggerImport() },
        { label: 'Reset World Default', desc: 'Kembalikan rumah, meja, PC & patio awal', danger: true, fn: () => this.callbacks.onResetWorld?.() },
      ];
      for (const act of actions) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `build-item ${act.danger ? 'danger' : ''}`;
        btn.innerHTML = `<strong>${act.label}</strong><span>${act.desc}</span>`;
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          act.fn();
        });
        this.bodyEl.appendChild(btn);
      }
      return;
    }

    const items = Object.values(ENTITY_TYPES).filter((it) => it.category === this.activeTab);
    for (const spec of items) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'build-item';
      btn.innerHTML = `<strong>+ ${spec.label}</strong><span>${spec.summary}</span>`;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.close();
        this.callbacks.onSelectType?.(spec.type);
      });
      this.bodyEl.appendChild(btn);
    }
  }

  _triggerImport() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      if (file) this.callbacks.onImport?.(file);
    });
    input.click();
  }
}
