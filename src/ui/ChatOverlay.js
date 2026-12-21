/**
 * Non-blocking multiplayer text chat & online status overlay.
 * Press `T` in EXPLORE to focus the input bar, `Enter` to send, `Esc` to close.
 */
export class ChatOverlay {
  constructor(callbacks = {}) {
    this.callbacks = callbacks;

    this.rootEl = document.getElementById('chat-overlay');
    this.statusDotEl = document.getElementById('net-status-dot');
    this.statusTextEl = document.getElementById('net-status-text');
    this.nameInputEl = document.getElementById('net-name-input');
    this.messagesEl = document.getElementById('chat-messages');
    this.formEl = document.getElementById('chat-form');
    this.inputEl = document.getElementById('chat-input');

    this.isOpen = false;
    this._bindEvents();
  }

  _bindEvents() {
    this.formEl?.addEventListener('submit', (e) => {
      e.preventDefault();
      const text = this.inputEl?.value.trim();
      if (text) {
        this.callbacks.onSend?.(text);
        this.inputEl.value = '';
      }
      this.close();
    });

    this.nameInputEl?.addEventListener('change', () => {
      const name = this.nameInputEl.value.trim();
      if (name) this.callbacks.onRename?.(name);
    });

    this.nameInputEl?.addEventListener('keydown', (e) => {
      if (e.code === 'Enter') {
        this.nameInputEl.blur();
      }
    });
  }

  setConnectionState(online, playerCount = 1, myName = null) {
    if (this.statusDotEl) {
      this.statusDotEl.classList.toggle('online', online);
    }
    if (this.statusTextEl) {
      this.statusTextEl.textContent = online
        ? `Online (${playerCount} player)`
        : 'Offline (Local Save)';
    }
    if (myName && this.nameInputEl && document.activeElement !== this.nameInputEl) {
      this.nameInputEl.value = myName;
    }
  }

  open() {
    if (!this.formEl || !this.inputEl) return;
    this.isOpen = true;
    this.rootEl?.classList.add('active');
    this.formEl.classList.remove('hidden');
    this.inputEl.focus();
  }

  close() {
    if (!this.formEl) return;
    this.isOpen = false;
    this.rootEl?.classList.remove('active');
    this.formEl.classList.add('hidden');
    this.inputEl?.blur();
    this.callbacks.onClose?.();
  }

  setHistory(messages = []) {
    if (!this.messagesEl) return;
    this.messagesEl.innerHTML = '';
    for (const msg of messages) {
      this.appendMessage(msg);
    }
  }

  appendSystem(text) {
    if (!this.messagesEl) return;
    const row = document.createElement('div');
    row.className = 'chat-line system';
    row.textContent = text;
    this.messagesEl.appendChild(row);
    this._trimAndScroll();
  }

  appendMessage({ name, color, text }) {
    if (!this.messagesEl) return;
    const row = document.createElement('div');
    row.className = 'chat-line';

    const author = document.createElement('strong');
    author.textContent = `${name}: `;
    author.style.color = color || '#38bdf8';

    const body = document.createElement('span');
    body.textContent = text;

    row.appendChild(author);
    row.appendChild(body);
    this.messagesEl.appendChild(row);
    this._trimAndScroll();
  }

  _trimAndScroll() {
    if (!this.messagesEl) return;
    while (this.messagesEl.children.length > 40) {
      this.messagesEl.removeChild(this.messagesEl.firstChild);
    }
    this.messagesEl.scrollTop = this.messagesEl.scrollHeight;
  }
}
