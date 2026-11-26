import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import {
  markReadingBlocks,
  findAnchorBlock,
  restorePosition,
} from '../apps/desktop/renderer/src/reading-position';

test('block IDs survive inserted paragraphs; ambiguous changed text is not guessed', () => {
  const dom = new JSDOM('<main><p>这是需要恢复阅读位置的一段正文。</p><p>另一段</p></main>');
  const root = dom.window.document.querySelector('main')!;
  markReadingBlocks(root);
  const block = root.firstElementChild as HTMLElement;
  const anchor = {
    blockId: block.dataset.readBlock!,
    textOffset: 2,
    offset: 6,
    quote: block.textContent!,
  };
  root.insertAdjacentHTML('afterbegin', '<p>来源新插入的段落</p>');
  markReadingBlocks(root);
  assert.equal(findAnchorBlock(root, anchor), block);
  block.textContent = '正文被完全替换，不应该跳到另一个段落';
  markReadingBlocks(root);
  assert.equal(findAnchorBlock(root, anchor), null);
  dom.window.close();
});

test('restoration compensates block movement instead of using document percentage', () => {
  const dom = new JSDOM('<main><div data-read-block="b-image" data-image-id="image"></div></main>');
  const root = dom.window.document.querySelector('main')!;
  const block = root.firstElementChild as HTMLElement;
  root.scrollTop = 200;
  root.getBoundingClientRect = () => ({ top: 100 }) as DOMRect;
  block.getBoundingClientRect = () => ({ top: 500 }) as DOMRect;
  assert.equal(
    restorePosition(root, { blockId: 'b-image', textOffset: 0, offset: 7, quote: '' }),
    true,
  );
  assert.equal(root.scrollTop, 591);
  assert.equal(
    restorePosition(root, { blockId: 'missing', textOffset: 0, offset: 0, quote: '' }),
    false,
  );
  dom.window.close();
});
