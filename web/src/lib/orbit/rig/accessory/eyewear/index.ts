import type { Object3D } from 'three';
import type { Paint } from '../../kit';
import { traditionalGlasses } from './glasses';
import { monocle, onePatch, workshopGoggles, wrapGlasses } from './specials';

export function drawEyewear(head: Object3D, id: string, color: Paint): void {
  switch (id) {
    case 'wrap-visor':
      wrapGlasses(head, color);
      break;
    case 'eye-patch':
      onePatch(head, color);
      break;
    case 'monocle':
      monocle(head, color);
      break;
    case 'goggles':
      workshopGoggles(head, color);
      break;
    case 'round':
    case 'square':
    case 'cat-eye':
    case 'aviators':
    case 'star-glasses':
    case 'heart-glasses':
    case 'cinema':
      traditionalGlasses(head, id, color);
      break;
  }
}
