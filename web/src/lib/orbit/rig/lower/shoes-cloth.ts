import { CREAM, PI, dark, group, oval, pale, patch, tint } from '../kit';
import { strand, type Section } from '../shapes';
import { RUBBER, fine } from './constants';
import { arcBand, backTab, frontZ, laces, shell, sole, type ShoeInput } from './shoe-parts';

/** The shapes of the cloth shoes: the upper's width and where its sole ends. */
interface ClothShape {
  rx: number;
  bottom: number;
}

function clothSections({ rx, bottom }: ClothShape): Section[] {
  return [
    [bottom - 0.001, rx * 0.96, 0.238, 0.071],
    [-0.095, rx, 0.231, 0.067],
    [-0.061, rx * 0.98, 0.219, 0.056],
    [-0.022, rx * 0.92, 0.183, 0.035],
    [0.012, rx * 0.83, 0.15, 0.012],
    [0.058, rx * 0.75, 0.128, -0.01],
  ];
}

function highTop({ ankle, side: s, color: col }: ShoeInput, rows: Section[]): void {
  oval(ankle, CREAM, [0, -0.076, 0.207], [0.147, 0.047, 0.104], [0.075, 0, 0]);
  arcBand(ankle, rows, [-1.24, 1.24], [-0.103, -0.096], dark(col, 0.4));
  arcBand(ankle, rows, [-PI, PI], [0.145, 0.161], pale(col, 0.25));
  laces(ankle, rows, [-0.038, 0.142], 5, 0.07, CREAM, { eyelets: true });
  const p = group(ankle, s * 0.139, 0.077, -0.04);
  p.rotation.y = (s * PI) / 2;
  oval(p, CREAM, [0, 0, 0], [0.048, 0.049, 0.008], null, 'soft', true);
  patch(p, dark(col, 0.23), [0, 0, 0.009], [0.031, 0.031, 0.005], 0.004, [0, 0, PI * 0.25]);
  backTab(ankle, 0.172, -0.145, pale(col, 0.22));
}

function skateShoe({ ankle, side: s, color: col }: ShoeInput, rows: Section[]): void {
  // The contrasting upper panels use the actual shoe surface.
  for (let row = 0; row < 2; row++) {
    for (let k = 0; k < 5; k++) {
      if ((row + k) % 2) continue;
      const a = s > 0 ? 0.69 + k * 0.24 : -1.89 + k * 0.24;
      arcBand(ankle, rows, [a, a + 0.24], [-0.09 + row * 0.041, -0.049 + row * 0.041], CREAM);
    }
  }
  arcBand(ankle, rows, [-1.12, 1.12], [-0.11, -0.1], dark(col, 0.26));
  laces(ankle, rows, [-0.052, 0.05], 3, 0.083, CREAM, { flat: true });
  const tongue = group(ankle, 0, 0.061, 0.115);
  patch(tongue, dark(col, 0.27), [0, 0, 0], [0.118, 0.055, 0.012], 0.011, [-0.31, 0, 0]);
  patch(tongue, pale(col, 0.35), [0, 0.008, 0.01], [0.065, 0.011, 0.004], 0.003, [-0.31, 0, 0]);
  backTab(ankle, 0.087, -0.144, dark(col, 0.2));
}

/** The clip on the side of the runners, with the shine of its stripe. */
function runnerClip({ ankle, side: s, color: col, accent }: ShoeInput): void {
  const clip = group(ankle, s * 0.157, -0.047, -0.006);
  clip.rotation.y = s * 1.32;
  strand(
    clip,
    [
      [-s * 0.109, -0.036, 0.001],
      [-s * 0.048, -0.008, 0.009],
      [s * 0.008, 0.016, 0.012],
      [s * 0.086, 0.004, 0],
    ],
    [0.007, 0.025, 0.018, 0.003],
    [0.003, 0.007, 0.007, 0.002],
    pale(col, 0.61),
    { steps: 12, sides: 7 },
  );
  strand(
    clip,
    [
      [-s * 0.073, -0.041, 0.006],
      [-s * 0.016, -0.019, 0.012],
      [s * 0.041, -0.007, 0.011],
    ],
    [0.004, 0.011, 0.002],
    [0.002, 0.004, 0.002],
    tint(col, accent, 0.55),
    fine,
  );
}

function runners(input: ShoeInput, rows: Section[]): void {
  const { ankle, color: col } = input;
  arcBand(ankle, rows, [-1.2, 1.2], [-0.108, -0.088], pale(col, 0.29));
  arcBand(ankle, rows, [PI - 0.76, PI + 0.76], [-0.075, 0.026], dark(col, 0.36));
  runnerClip(input);
  laces(ankle, rows, [-0.039, 0.054], 4, 0.061, CREAM);
  for (const x of [-0.047, 0, 0.047]) {
    const y = -0.061;
    oval(
      ankle,
      dark(col, 0.25),
      [x, y, frontZ(rows, x, y, 0.006)],
      [0.006, 0.006, 0.003],
      null,
      'soft',
      true,
    );
  }
  backTab(ankle, 0.076, -0.13, pale(col, 0.51));
}

/** High-tops, skate shoes and retro runners: laced cloth shoes on a rubber sole. */
export function clothShoe(input: ShoeInput, id: string): void {
  const { ankle, color: col } = input;
  const tall = id === 'hightops',
    chunky = id === 'skate',
    rx = chunky ? 0.184 : tall ? 0.172 : 0.175;
  const bottom = tall ? -0.128 : chunky ? -0.122 : -0.125;
  sole(ankle, {
    rx,
    rz: 0.245,
    cz: 0.071,
    top: bottom,
    color: id === 'runners' ? '#e8e3d7' : RUBBER,
    edge: chunky ? '#947a61' : dark(col, 0.52),
  });
  const rows = clothSections({ rx, bottom });
  if (tall)
    rows.push(
      [0.136, 0.136, 0.13, -0.013],
      [0.166, 0.143, 0.136, -0.012],
      [0.173, 0.122, 0.113, -0.012],
    );
  else if (chunky) rows.push([0.084, 0.139, 0.136, -0.012], [0.091, 0.116, 0.109, -0.014]);
  else rows.push([0.071, 0.121, 0.115, -0.012], [0.079, 0.108, 0.103, -0.012]);
  shell(ankle, rows, col);
  if (tall) highTop(input, rows);
  else if (chunky) skateShoe(input, rows);
  else runners(input, rows);
}
