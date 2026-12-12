import { BufferGeometry, Float32BufferAttribute, type Object3D } from 'three';
import { TAU, dark, mesh, oval, type Paint } from '../kit';
import { strand } from '../shapes';
import { polygon, starPoints } from './decal';

const chocolate = '#543a2b';
const liner = '#322b38';
const pupil = '#21212b';
const ivory = '#fff2db';

/** The outline and the iris of one eye shape. */
interface EyeShape {
  width: number;
  height: number;
  irisX: number;
  irisY: number;
  pupilX: number;
  pupilY: number;
  taper: number;
  tilt: number;
  /** How much taller the upper half of the eye is. */
  top?: number;
  x?: number;
  y?: number;
}

const roundEye: EyeShape = {
  width: 0.111,
  height: 0.109,
  irisX: 0.076,
  irisY: 0.083,
  pupilX: 0.046,
  pupilY: 0.057,
  taper: 0,
  tilt: 0,
};

const eyeShapes: Readonly<Record<string, EyeShape>> = {
  round: roundEye,
  almond: {
    width: 0.131,
    height: 0.075,
    irisX: 0.067,
    irisY: 0.059,
    pupilX: 0.039,
    pupilY: 0.043,
    taper: 0.46,
    tilt: 0.13,
  },
  sleepy: {
    width: 0.121,
    height: 0.071,
    irisX: 0.059,
    irisY: 0.04,
    pupilX: 0.039,
    pupilY: 0.032,
    taper: 0.12,
    tilt: 0.035,
    top: 0.45,
    y: -0.015,
  },
  wide: {
    width: 0.142,
    height: 0.091,
    irisX: 0.068,
    irisY: 0.072,
    pupilX: 0.04,
    pupilY: 0.05,
    taper: 0.06,
    tilt: -0.025,
    x: -0.006,
  },
  winged: {
    width: 0.12,
    height: 0.081,
    irisX: 0.064,
    irisY: 0.061,
    pupilX: 0.038,
    pupilY: 0.044,
    taper: 0.43,
    tilt: 0.22,
  },
  doe: {
    width: 0.109,
    height: 0.125,
    irisX: 0.077,
    irisY: 0.096,
    pupilX: 0.046,
    pupilY: 0.065,
    taper: 0.07,
    tilt: -0.065,
  },
  cat: {
    width: 0.137,
    height: 0.076,
    irisX: 0.077,
    irisY: 0.06,
    pupilX: 0.018,
    pupilY: 0.053,
    taper: 0.5,
    tilt: 0.23,
  },
  star: {
    width: 0.111,
    height: 0.113,
    irisX: 0.081,
    irisY: 0.089,
    pupilX: 0.045,
    pupilY: 0.059,
    taper: 0.04,
    tilt: 0,
  },
};

/** Where and how large a lens is: its outline, how high it sits and how far it bulges. */
interface LensSize {
  width: number;
  height: number;
  base: number;
  depth: number;
}

/** A domed disc of five rings: the eye white or the liner behind it. */
function lens(parent: Object3D, side: number, style: EyeShape, size: LensSize, color: Paint): void {
  const { width, height, base, depth } = size;
  const sides = 32,
    shells = 5;
  const vertices = [0, 0, base + depth],
    indices: number[] = [];
  for (let j = 1; j <= shells; j++) {
    const r = j / shells;
    for (let i = 0; i < sides; i++) {
      const a = (i * TAU) / sides,
        u = Math.cos(a),
        v = Math.sin(a),
        x = r * u * width;
      const upper = v > 0 ? (style.top ?? 1) : 1;
      const y = r * v * height * (1 - style.taper * u * u) * upper + side * x * style.tilt;
      vertices.push(x, y, base + depth * (1 - r * r));
      const here = 1 + (j - 1) * sides + i,
        next = 1 + (j - 1) * sides + ((i + 1) % sides);
      if (j === 1) indices.push(0, here, next);
      else indices.push(here - sides, here, next, next, next - sides, here - sides);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(vertices, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  mesh(parent, geometry, color, 'gloss');
}

/** The eyelash lines of the doe eye. */
function doeLashes(parent: Object3D, side: number, style: EyeShape): void {
  const { width, height, tilt } = style;
  for (const [u, length] of [
    [0.56, 0.025],
    [0.78, 0.031],
    [0.92, 0.028],
  ] as const) {
    const x = width * u,
      y = height * Math.sqrt(1 - u * u) + x * tilt;
    strand(
      parent,
      [
        [side * x, y, 0.025],
        [side * (x + 0.01), y + 0.012, 0.026],
        [side * (x + length), y + length, 0.028],
      ],
      [0.009, 0.006, 0.001],
      [0.003, 0.003, 0.001],
      liner,
      { steps: 7, sides: 5 },
    );
  }
}

function lid(parent: Object3D, side: number, style: EyeShape, id: string): void {
  const { width, height, tilt, taper } = style;
  const points: [number, number, number][] = [];
  for (let i = 0; i <= 8; i++) {
    const u = -0.9 + (1.84 * i) / 8,
      x = width * u;
    const y = height * Math.sqrt(1 - u * u) * (1 - taper * u * u) * (style.top ?? 1) + x * tilt;
    points.push([side * x, y, 0.028]);
  }
  const thick = id === 'winged' ? 0.013 : 0.008;
  strand(
    parent,
    points,
    [0.001, thick * 0.75, thick, thick * 0.8, 0.003],
    [0.001, 0.004, 0.004, 0.003, 0.001],
    liner,
    { steps: 17, sides: 6 },
  );
  if (id === 'winged') {
    const x = width * 0.78;
    polygon(
      parent,
      [
        [side * x, 0.055],
        [side * (width + 0.045), 0.087],
        [side * (width - 0.006), 0.025],
      ],
      () => 0.031,
      liner,
    );
  }
  if (id === 'doe') doeLashes(parent, side, style);
}

function drawClassicEye(eye: Object3D, color: string): void {
  const original = color.toLowerCase() === chocolate;
  oval(eye, '#332b32', [0, 0, 0.004], [0.084, 0.117, 0.041], null, 'gloss');
  oval(
    eye,
    color,
    [0, original ? -0.024 : -0.006, 0.031],
    [original ? 0.059 : 0.073, original ? 0.074 : 0.101, 0.017],
    null,
    'gloss',
    true,
  );
  oval(
    eye,
    '#241f29',
    [0.0005, 0.012, 0.036],
    [original ? 0.062 : 0.043, original ? 0.083 : 0.067, 0.019],
    null,
    'gloss',
  );
  oval(eye, '#fff9e9', [-0.019, 0.052, 0.053], [0.021, 0.026, 0.006], null, 'gloss', true);
  oval(eye, '#d2b7a5', [0.027, -0.041, 0.049], [0.008, 0.008, 0.003], null, 'gloss', true);
}

function drawBeadEye(eye: Object3D, color: string): void {
  oval(eye, dark(color, 0.47), [0, 0, 0.009], [0.057, 0.072, 0.038], null, 'gloss');
  oval(eye, color, [0, -0.007, 0.041], [0.043, 0.047, 0.012], null, 'gloss', true);
  oval(eye, pupil, [0.001, 0.007, 0.049], [0.026, 0.034, 0.008], null, 'gloss', true);
  oval(eye, ivory, [-0.011, 0.024, 0.056], [0.011, 0.014, 0.005], null, 'gloss', true);
}

/** The eyes that have a lens, an iris and a pupil; most of them add a lid. */
function drawLensEye(eye: Object3D, side: number, id: string, color: string): void {
  const style = eyeShapes[id] ?? roundEye;
  const { width, height, irisX, irisY, pupilX, pupilY } = style;
  lens(eye, side, style, { width, height, base: 0.012, depth: 0.025 }, liner);
  lens(
    eye,
    side,
    style,
    { width: width * 0.925, height: height * 0.87, base: 0.018, depth: 0.025 },
    ivory,
  );
  const cx = (style.x ?? 0) * side,
    cy = style.y ?? 0;
  oval(eye, dark(color, 0.34), [cx, cy, 0.04], [irisX, irisY, 0.013], null, 'gloss');
  oval(eye, color, [cx, cy - 0.002, 0.049], [irisX * 0.87, irisY * 0.87, 0.012], null, 'gloss');
  if (id === 'star') {
    polygon(
      eye,
      starPoints(0.057).map(([x, y]): [number, number] => [cx + x, cy + y]),
      () => 0.064,
      pupil,
    );
  } else {
    oval(eye, pupil, [cx, cy + 0.003, 0.056], [pupilX, pupilY, 0.012], null, 'gloss', true);
  }
  const glint = id === 'sleepy' ? 0.01 : 0.015;
  oval(
    eye,
    '#fffaf0',
    [cx - irisX * 0.29, cy + irisY * 0.33, 0.068],
    [glint, glint * 1.15, 0.004],
    null,
    'gloss',
    true,
  );
  oval(
    eye,
    '#dfdacb',
    [cx + irisX * 0.31, cy - irisY * 0.38, 0.063],
    [0.006, 0.006, 0.003],
    null,
    'gloss',
    true,
  );
  if (['almond', 'winged', 'sleepy', 'doe', 'cat'].includes(id)) lid(eye, side, style, id);
}

export function drawEye(eye: Object3D, side: number, id: string, eyeColor = chocolate): void {
  const color = eyeColor === '' ? chocolate : eyeColor;
  if (id === 'classic') drawClassicEye(eye, color);
  else if (id === 'bead') drawBeadEye(eye, color);
  else drawLensEye(eye, side, id, color);
}
