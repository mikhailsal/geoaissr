import { dark, oval, pale, type Paint } from '../kit';
import { section, stripe, type Garment } from './garment';
import { brass, ivory, navy, silver } from './palette';
import type { Section } from '../shapes';
import { armLine, armShape, sleeveMark } from './sleeve-shells';

/** The cloth shells of a sleeve that reaches the wrist. */
export interface FullArm {
  u: Garment;
  l: Garment;
}
type FullDetail = (arm: FullArm, side: number, color: Paint) => void;
type ShortDetail = (upper: Garment, side: number, color: Paint) => void;

/** Stripes, piping and badges of the sleeves that reach the wrist, by outfit id. */
export const fullSleeveDetails = new Map<string, FullDetail>([
  [
    'varsity',
    ({ u, l }: FullArm, s: number, c: Paint) => {
      stripe(l, -0.317, -0.306, ivory, 0.012);
      stripe(l, -0.289, -0.277, ivory, 0.012);
      stripe(u, -0.224, -0.2, pale(c, 0.16), 0.006);
      stripe(u, -0.18, -0.161, pale(c, 0.16), 0.006);
    },
  ],
  [
    'denim',
    ({ u, l }: FullArm, s: number, c: Paint) => {
      armLine(u, s, [-0.341, -0.193, -0.069, 0.025], pale(c, 0.27), 0.004);
      armLine(l, s, [-0.275, -0.151, -0.012], pale(c, 0.23), 0.004);
      const [, rx] = section(l.rows, -0.291);
      oval(l.root, brass, [s * rx, -0.291, 0.014], [0.007, 0.012, 0.012], null, 'metal', true);
    },
  ],
  [
    'breton',
    ({ u, l }: FullArm, s: number, c: Paint) => {
      for (const y of [-0.311, -0.192, -0.074]) stripe(u, y, y + 0.051, c, 0.005);
      for (const y of [-0.214, -0.096]) stripe(l, y, y + 0.051, c, 0.005);
    },
  ],
  [
    'blazer',
    ({ l }: FullArm, s: number) => {
      for (const y of [-0.3, -0.266, -0.231]) {
        const [, rx] = section(l.rows, y);
        oval(l.root, brass, [s * (rx + 0.005), y, 0.01], [0.006, 0.01, 0.01], null, 'metal', true);
      }
    },
  ],
  [
    'wrap',
    ({ l }: FullArm, s: number, c: Paint) => {
      stripe(l, -0.304, -0.292, ivory, 0.012);
      stripe(l, -0.253, -0.238, pale(c, 0.17), 0.006);
    },
  ],
  [
    'track',
    ({ u, l }: FullArm, s: number) => {
      armLine(u, s, [-0.347, -0.206, -0.07, 0.043], ivory, 0.013);
      armLine(l, s, [-0.251, -0.172, -0.039, 0.025], ivory, 0.013);
    },
  ],
  [
    'knight',
    ({ u, l }: FullArm, s: number, c: Paint) => {
      const metalShape: Section[] = [
        [-0.187, 0.143, 0.142],
        [-0.176, 0.18, 0.182],
        [-0.143, 0.2, 0.198],
        [-0.055, 0.203, 0.197],
        [0.031, 0.177, 0.174],
        [0.101, 0.11, 0.116],
        [0.126, 0.044, 0.05],
        [0.13, 0.008, 0.009],
      ];
      const pauldron = armShape(u.root, metalShape, pale(c, 0.13), 0.87);
      stripe(pauldron, -0.169, -0.146, brass, 0.006);
      const vambrace = armShape(
        l.root,
        [
          [-0.313, 0.12, 0.121],
          [-0.301, 0.129, 0.13],
          [-0.153, 0.147, 0.145],
          [-0.1, 0.143, 0.144],
          [-0.079, 0.113, 0.113],
        ],
        c,
        0.83,
      );
      stripe(vambrace, -0.296, -0.279, pale(c, 0.32), 0.005);
      stripe(vambrace, -0.12, -0.107, brass, 0.006);
      sleeveMark(pauldron, s, brass, 'rank');
    },
  ],
  [
    'spacesuit',
    ({ u, l }: FullArm, s: number) => {
      stripe(u, -0.283, -0.239, '#df9d56', 0.008);
      stripe(l, -0.191, -0.16, '#8997a7', 0.008);
      stripe(l, -0.144, -0.119, '#8997a7', 0.008);
      sleeveMark(u, s, s < 0 ? '#c58364' : '#8aadc2', 'round');
    },
  ],
  [
    'cableknit',
    ({ u, l }: FullArm, s: number, c: Paint) => {
      for (const shell of [u, l])
        armLine(shell, s, [-0.247, -0.166, -0.059, 0.009], pale(c, 0.15), 0.01);
    },
  ],
  [
    'moto',
    ({ u, l }: FullArm, s: number, c: Paint) => {
      for (const y of [-0.202, -0.166, -0.131]) stripe(u, y, y + 0.011, pale(c, 0.1), 0.006);
      armLine(l, s, [-0.297, -0.242, -0.162], silver, 0.005);
    },
  ],
  [
    'slicker',
    ({ u, l }: FullArm, s: number, c: Paint) => {
      stripe(l, -0.239, -0.226, '#e9d9aa', 0.009);
      sleeveMark(u, s, dark(c, 0.26), 'pocket');
    },
  ],
  [
    'folk',
    ({ l }: FullArm) => {
      stripe(l, -0.302, -0.278, '#efb984', 0.012);
      stripe(l, -0.248, -0.23, '#87a798', 0.008);
    },
  ],
  [
    'turtleneck',
    ({ u, l }: FullArm, s: number, c: Paint) => {
      armLine(u, s, [-0.326, -0.187, -0.069, 0.026], pale(c, 0.08), 0.005);
      armLine(l, s, [-0.251, -0.138, -0.026], pale(c, 0.08), 0.005);
    },
  ],
  [
    'blouse',
    ({ u, l }: FullArm, s: number, c: Paint) => {
      armLine(u, s, [-0.287, -0.212, -0.114, -0.039, 0.047], pale(c, 0.13), 0.005);
      stripe(l, -0.307, -0.287, pale(c, 0.28), 0.012);
    },
  ],
  [
    'mage',
    ({ l }: FullArm) => {
      stripe(l, -0.32, -0.301, brass, 0.012);
      stripe(l, -0.252, -0.235, brass, 0.007);
    },
  ],
  [
    'western',
    ({ l }: FullArm, s: number) => {
      stripe(l, -0.304, -0.294, ivory, 0.012);
      const [, rx] = section(l.rows, -0.277);
      oval(
        l.root,
        brass,
        [s * (rx + 0.007), -0.277, 0.011],
        [0.009, 0.015, 0.015],
        null,
        'metal',
        true,
      );
    },
  ],
]);

/** The same for the short and rolled sleeves, which have only an upper shell. */
export const shortSleeveDetails = new Map<string, ShortDetail>([
  [
    'sailor',
    (u: Garment) => {
      stripe(u, -0.193, -0.185, ivory, 0.013);
      stripe(u, -0.153, -0.142, navy, 0.005);
    },
  ],
  [
    'crop',
    (u: Garment, s: number, c: Paint) => {
      stripe(u, -0.153, -0.143, pale(c, 0.12), 0.005);
    },
  ],
  [
    'ranger',
    (u: Garment, s: number, c: Paint) => {
      sleeveMark(u, s, dark(c, 0.15), 'rank');
    },
  ],
  [
    'chef',
    (u: Garment, s: number, c: Paint) => {
      stripe(u, -0.319, -0.31, pale(c, 0.3), 0.012);
    },
  ],
  [
    'bowling',
    (u: Garment, s: number, c: Paint) => {
      stripe(u, -0.194, -0.188, dark(c, 0.36), 0.012);
    },
  ],
]);
