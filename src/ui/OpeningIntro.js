/* AIGEN - tambahkan anime js kalau mau buat opening gamenya */
/* OTHER - https://animejs.com/documentation/ */
import { animate, createTimeline, stagger } from 'animejs';

/**
 * Animated opening title overlay powered by anime.js.
 * Plays on launch and transitions smoothly into first-person exploration.
 */
export class OpeningIntro {
  constructor(onEnterGame) {
    this.overlay = document.getElementById('opening-overlay');
    this.startBtn = document.getElementById('opening-start-btn');
    this.onEnterGame = onEnterGame;
    this.isActive = Boolean(this.overlay);
    this._closing = false;

    if (!this.overlay) return;

    this._playEntrance();

    this.startBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.dismiss();
    });

    this._onKeyDown = (e) => {
      if (!this.isActive) return;
      if (e.code === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        this.dismiss();
      }
    };
    window.addEventListener('keydown', this._onKeyDown);
  }

  _playEntrance() {
    const tl = createTimeline({
      defaults: { ease: 'outExpo' },
    });

    tl.add('.opening-cube', {
      scale: [0, 1],
      rotate: [-90, 0],
      opacity: [0, 1],
      delay: stagger(70),
      duration: 650,
    })
      .add(
        '.opening-title',
        {
          translateY: [28, 0],
          opacity: [0, 1],
          duration: 700,
        },
        '-=350'
      )
      .add(
        '.opening-subtitle',
        {
          translateY: [18, 0],
          opacity: [0, 1],
          duration: 600,
        },
        '-=450'
      )
      .add(
        '.opening-chip',
        {
          translateY: [14, 0],
          opacity: [0, 1],
          delay: stagger(80),
          duration: 500,
        },
        '-=400'
      )
      .add(
        '.opening-btn',
        {
          scale: [0.9, 1],
          opacity: [0, 1],
          duration: 550,
        },
        '-=300'
      );
  }

  dismiss() {
    if (!this.isActive || this._closing) return;
    this._closing = true;
    window.removeEventListener('keydown', this._onKeyDown);

    animate('.opening-card', {
      scale: [1, 0.94],
      translateY: [0, -18],
      opacity: [1, 0],
      duration: 380,
      ease: 'inQuad',
    });

    animate(this.overlay, {
      opacity: [1, 0],
      duration: 450,
      ease: 'outQuad',
      onComplete: () => {
        this.isActive = false;
        this.overlay.classList.add('hidden');
        if (this.onEnterGame) this.onEnterGame();
      },
    });
  }
}
