import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import {
  clearReplayPreviewCache,
  inspectReplayPreviewCache,
  loadReplayPreviewPacket,
  saveReplayPreviewPacket,
} from '../../src/replay-preview-cache.mjs';

test('only verified content is read from the replay cache and clearing stays isolated', async (context) => {
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const folderFiles = new Map([['unrelated.txt', new File(['untouched'], 'unrelated.txt')]]);
  const handleFor = (name) => ({
    kind: 'file', name,
    getFile: async () => folderFiles.get(name),
    createWritable: async () => {
      let contents;
      return { write: async (value) => { contents = value; }, close: async () => {
        folderFiles.set(name, new File([contents], name));
      }};
    },
  });
  const missing = () => new DOMException('missing', 'NotFoundError');
  let created = false;
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { storage: {
    getDirectory: async () => ({ getDirectoryHandle: async (name, { create }) => {
      assert.equal(name, 'wt-replay-preview-v1');
      if (!created && !create) throw missing();
      created = true;
      return {
        values: async function* () { for (const file of folderFiles.keys()) yield handleFor(file); },
        getFileHandle: async (file, options) => {
          if (!options?.create && !folderFiles.has(file)) throw missing();
          return handleFor(file);
        },
        removeEntry: async (file) => { folderFiles.delete(file); },
      };
    }}),
  }}});
  const origin = 'https://render.example.test';
  Object.defineProperty(globalThis, 'location', { configurable: true, value: { origin } });
  context.after(() => {
    Object.defineProperty(globalThis, 'navigator', originalNavigator);
    Reflect.deleteProperty(globalThis, 'location');
  });
  const packet = 'YWJj';
  const digest = createHash('sha256').update(packet).digest('hex');
  const name = `replay-packet.${digest.slice(0, 16)}.txt`;
  const url = new URL(`/assets/${name}`, origin);
  const fetchMock = context.mock.method(globalThis, 'fetch', async () => new Response(packet));
  assert.deepEqual(await inspectReplayPreviewCache(), { count: 0, bytes: 0 });
  assert.equal(await loadReplayPreviewPacket(url, packet.length, digest), packet);
  await saveReplayPreviewPacket(digest, packet);
  assert.deepEqual(await inspectReplayPreviewCache(), { count: 1, bytes: packet.length });
  assert.equal(await loadReplayPreviewPacket(url, packet.length, digest), packet);
  assert.equal(fetchMock.mock.callCount(), 1);
  folderFiles.set(name, new File(['zzzz'], name));
  assert.equal(await loadReplayPreviewPacket(url, packet.length, digest), packet);
  assert.equal(fetchMock.mock.callCount(), 2);
  await assert.rejects(loadReplayPreviewPacket(new URL(url.pathname, 'https://other.example.test'), packet.length, digest));
  await clearReplayPreviewCache();
  assert.deepEqual(await inspectReplayPreviewCache(), { count: 0, bytes: 0 });
  assert.equal(await folderFiles.get('unrelated.txt').text(), 'untouched');
});
