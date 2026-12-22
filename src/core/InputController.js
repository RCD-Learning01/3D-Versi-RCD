export const INPUT_MODES = {
  EXPLORE: 'EXPLORE',
  RUBIK_PLAY: 'RUBIK_PLAY',
  PC_FOCUS: 'PC_FOCUS',
  BUILD_PLACE: 'BUILD_PLACE',
  DRIVING: 'DRIVING',
  CHAT: 'CHAT',
};

/**
 * Single centralized input state machine preventing keybind clashes
 * (R/L/F/B/U/D Rubik notation only fires in RUBIK_PLAY, while B/F/R
 * serve Build/Move/Rotate in EXPLORE/BUILD_PLACE).
 */
export class InputController {
  constructor() {
    this.mode = INPUT_MODES.EXPLORE;
    this.keys = new Set();
    this._handlers = {};
  }

  setMode(newMode) {
    if (this.mode === newMode) return;
    this.mode = newMode;
    if (this._handlers.onModeChange) {
      this._handlers.onModeChange(newMode);
    }
  }

  bind(handlers) {
    this._handlers = handlers || {};

    window.addEventListener('keydown', (e) => {
      if (this._handlers.isIntroActive?.()) return;

      const tag = e.target?.tagName;
      const isTyping = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
      if (isTyping && e.code !== 'Escape') return;

      this.keys.add(e.code);

      if (e.code === 'Tab') {
        e.preventDefault();
        if (!e.repeat) this._handlers.onTab?.(this.mode);
        return;
      }

      if (e.repeat) return;

      if (e.code === 'Escape') {
        this._handlers.onEscape?.(this.mode);
        return;
      }

      if (e.code === 'KeyM' && this.mode !== INPUT_MODES.CHAT && this.mode !== INPUT_MODES.PC_FOCUS) {
        this._handlers.onToggleMute?.();
        return;
      }

      if (this.mode === INPUT_MODES.RUBIK_PLAY) {
        const notationMap = {
          KeyR: 'R',
          KeyL: 'L',
          KeyF: 'F',
          KeyB: 'B',
          KeyU: 'U',
          KeyD: 'D',
        };
        if (notationMap[e.code]) {
          this._handlers.onRubikNotation?.(notationMap[e.code] + (e.shiftKey ? "'" : ''));
          return;
        }
        if (e.code === 'KeyX') {
          this._handlers.onScramble?.();
          return;
        }
        if (e.code === 'Backspace' || e.code === 'KeyC') {
          this._handlers.onResetRubik?.();
          return;
        }
        if (e.code === 'KeyE') {
          this._handlers.onInteract?.();
          return;
        }
        if (e.code === 'KeyG' || e.code === 'KeyQ') {
          this._handlers.onThrowRubik?.();
          return;
        }
        return;
      }

      if (this.mode === INPUT_MODES.BUILD_PLACE) {
        if (e.code === 'KeyR') {
          this._handlers.onRotateBuild?.(1, e.shiftKey);
        } else if (e.code === 'KeyQ') {
          this._handlers.onCancelBuild?.();
        } else if (e.code === 'KeyB') {
          this._handlers.onToggleBuildPanel?.();
        }
        return;
      }

      if (this.mode === INPUT_MODES.DRIVING) {
        if (e.code === 'KeyE') {
          this._handlers.onInteract?.();
        } else if (e.code === 'KeyP') {
          this._handlers.onToggleHandbrake?.();
        } else if (e.code === 'KeyN') {
          this._handlers.onToggleFullMap?.();
        }
        return;
      }

      if (this.mode === INPUT_MODES.EXPLORE) {
        switch (e.code) {
          case 'Space':
            this._handlers.onSpace?.();
            break;
          case 'KeyE':
            this._handlers.onInteract?.();
            break;
          case 'KeyG':
          case 'KeyQ':
            this._handlers.onThrowRubik?.();
            break;
          case 'KeyX':
            this._handlers.onScramble?.();
            break;
          case 'Backspace':
          case 'KeyC':
            this._handlers.onResetRubik?.();
            break;
          case 'KeyB':
            this._handlers.onToggleBuildPanel?.();
            break;
          case 'KeyF':
            this._handlers.onMoveHovered?.();
            break;
          case 'Delete':
            this._handlers.onDeleteHovered?.();
            break;
          case 'KeyN':
            this._handlers.onToggleFullMap?.();
            break;
          case 'KeyT':
            this._handlers.onOpenChat?.();
            break;
          default:
            break;
        }
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    window.addEventListener(
      'wheel',
      (e) => {
        if (this.mode === INPUT_MODES.BUILD_PLACE) {
          e.preventDefault();
          const dir = e.deltaY > 0 ? 1 : -1;
          this._handlers.onRotateBuild?.(dir, e.shiftKey);
        } else if (this.mode === INPUT_MODES.DRIVING) {
          e.preventDefault();
          this._handlers.onZoomDriveCamera?.(e.deltaY);
        }
      },
      { passive: false }
    );
  }
}
