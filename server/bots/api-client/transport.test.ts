import { expect, test } from 'bun:test';
import { createRoomTools } from '../../rooms/runtime-tools.ts';
import { launchSchema } from './transport.ts';

const apiUrl = launchSchema.shape.apiUrl;
const origin = 'http://127.0.0.1:3000';
const id = '12345678-abcd-4abc-8123-0123456789ab';
const room = createRoomTools(id, 3000).api.baseUrl;

test('launch accepts the room tool endpoint and standalone loopback endpoints', () => {
  for (const url of [room, origin, `${origin}/`, 'http://127.0.0.1:1', 'http://127.0.0.1:65535']) {
    expect(apiUrl.parse(url)).toBe(url);
  }
});

test('launch rejects noncanonical origins and invalid ports', () => {
  for (const url of [
    'https://127.0.0.1:3000',
    'http://localhost:3000',
    'http://127.1:3000',
    'http://127.0.0.2:3000',
    'http://user@127.0.0.1:3000',
    `${origin}@example.invalid/api/rooms/${id}`,
    'http://127.0.0.1',
    'http://127.0.0.1:0',
    'http://127.0.0.1:03000',
    'http://127.0.0.1:65536',
  ]) {
    expect(apiUrl.safeParse(url).success).toBe(false);
  }
});

test('launch accepts only the exact raw room path with a lowercase UUIDv4', () => {
  for (const url of [
    `${origin}/api/rooms/`,
    `${origin}/api/rooms/not-a-room`,
    room.replace('rooms', 'ROOMS'),
    room.replace(id, id.toUpperCase()),
    room.replace('-4abc-', '-1abc-'),
    room.replace('-8123-', '-0123-'),
    `${room}/`,
    `${room}/tool/look`,
    `${room}?`,
    `${room}#fragment`,
    `${origin}/api/rooms%2F${id}`,
    `${room}%5Ctool`,
    `${origin}/api/rooms/../rooms/${id}`,
    `${origin}/api/rooms/%2e/${id}`,
    `${origin}/api/rooms\\${id}`,
  ]) {
    expect(apiUrl.safeParse(url).success).toBe(false);
  }
});
