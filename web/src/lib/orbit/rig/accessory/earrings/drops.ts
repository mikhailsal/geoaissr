import { Shape, type Object3D } from 'three';
import { TAU, oval, pale, type Paint } from '../../kit';
import { cord, profile } from '../../shapes';
import { GOLD, placed } from '../helpers';
import { plate, starPoints, type Point2 } from '../plates';

function crescentPoints(): Point2[] {
  const shape = new Shape();
  shape.moveTo(0.053, 0.091);
  shape.bezierCurveTo(-0.069, 0.121, -0.126, -0.017, -0.065, -0.077);
  shape.bezierCurveTo(-0.031, -0.113, 0.044, -0.109, 0.089, -0.056);
  shape.bezierCurveTo(0.018, -0.093, -0.047, -0.032, -0.039, 0.035);
  shape.bezierCurveTo(-0.033, 0.067, 0.002, 0.095, 0.053, 0.091);
  return shape.getPoints(9).map((p): Point2 => [p.x, p.y]);
}

function starDrop(drop: Object3D, c: Paint): void {
  plate(drop, starPoints(0.089, 0.47), 0.02, c, { bevel: 0.005, surface: 'metal' });
  plate(placed(drop, 0, 0, 0.017), starPoints(0.039, 0.45), 0.005, pale(c, 0.44), {
    bevel: 0.001,
    surface: 'metal',
  });
}

function pearlDrop(drop: Object3D, c: Paint): void {
  profile(
    drop,
    [
      [-0.11, 0.003, 0.003],
      [-0.098, 0.037, 0.03],
      [-0.074, 0.055, 0.049],
      [-0.027, 0.057, 0.051],
      [0.025, 0.04, 0.033],
      [0.069, 0.017, 0.016],
      [0.078, 0.006, 0.006],
    ],
    c,
    { segments: 21, surface: 'gloss' },
  );
  oval(drop, GOLD, [0, 0.066, 0], [0.023, 0.023, 0.018], null, 'metal', true);
}

function boltDrop(drop: Object3D, c: Paint): void {
  plate(
    drop,
    [
      [-0.014, 0.088],
      [0.056, 0.085],
      [0.017, 0.018],
      [0.062, 0.018],
      [-0.053, -0.128],
      [-0.019, -0.028],
      [-0.066, -0.025],
    ],
    0.026,
    c,
    { bevel: 0.006, surface: 'metal' },
  );
}

function tasselDrop(drop: Object3D, c: Paint, cap: Paint): void {
  oval(drop, cap, [0, 0.06, 0], [0.037, 0.041, 0.029], null, 'metal', true);
  for (let k = 0; k < 7; k++) {
    const a = (TAU * k) / 7;
    cord(
      drop,
      [
        [0.018 * Math.sin(a), 0.041, 0.015 * Math.cos(a)],
        [0.03 * Math.sin(a), -0.017, 0.023 * Math.cos(a)],
        [0.042 * Math.sin(a), -0.102 - 0.02 * Math.cos(a * 2), 0.029 * Math.cos(a)],
      ],
      [0.01, 0.014, 0.006],
      k % 3 === 0 ? pale(c, 0.2) : c,
      { steps: 6, sides: 5 },
    );
  }
}

function crescentDrop(drop: Object3D, c: Paint, side: number): void {
  const moon = plate(drop, crescentPoints(), 0.024, c, { bevel: 0.0035, surface: 'metal' });
  moon.rotation.z = -side * 0.17;
}

/** The hanging part of a drop earring; `cap` is the colour of its fittings. */
export function dropOf(drop: Object3D, id: string, c: Paint, side: number, cap: Paint): void {
  switch (id) {
    case 'star-drops':
      starDrop(drop, c);
      break;
    case 'pearl-drops':
      pearlDrop(drop, c);
      break;
    case 'bolts':
      boltDrop(drop, c);
      break;
    case 'tassels':
      tasselDrop(drop, c, cap);
      break;
    case 'crescents':
      crescentDrop(drop, c, side);
      break;
  }
}
