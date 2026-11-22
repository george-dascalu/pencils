// Owner request F0.23-60: open a card, document or board in a window of its own from the desktop app.
import test from 'node:test';
import assert from 'node:assert/strict';
import { canOpenWindows, itemWindow, itemWindowURL } from '../public/item-window.js';

const base = { origin: 'http://192.168.1.20:3000', pathname: '/' };

test('each item has an address that opens the app on it alone', () => {
  assert.equal(itemWindowURL('document', 'p-1', 'd-1', base), 'http://192.168.1.20:3000/?window=document#project/p-1/documents/d-1');
  assert.equal(itemWindowURL('board', 'p-1', 'b-1', base), 'http://192.168.1.20:3000/?window=board#project/p-1/board/b-1');
  // A card has no page of its own: the window opens Overview, which every project keeps, with the card over it.
  assert.equal(itemWindowURL('card', 'p-1', 't-1', base), 'http://192.168.1.20:3000/?window=card&card=t-1#project/p-1/overview');
});

test('a window knows which item it holds from its address, and ignores anything else', () => {
  assert.deepEqual(itemWindow('?window=card&card=t-1'), { kind: 'card', card: 't-1' });
  assert.deepEqual(itemWindow('?window=document'), { kind: 'document', card: null });
  assert.deepEqual(itemWindow('?window=board&card=t-1'), { kind: 'board', card: null });
  for (const search of ['', '?window=settings', '?window=card', '?card=t-1']) assert.equal(itemWindow(search), null, search);
});

test('only a desktop app that opens item windows offers them', () => {
  assert.equal(canOpenWindows('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Pencils/0.23.60 Chrome/140.0.0.0 Electron/45.4.1 Safari/537.36 PencilsItemWindows/1'), true);
  // An older desktop build would load the address in its workspace.
  assert.equal(canOpenWindows('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Pencils/0.23.47 Chrome/140.0.0.0 Electron/45.4.1 Safari/537.36'), false);
  assert.equal(canOpenWindows('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36'), false);
});
