import '@testing-library/jest-dom/vitest';
import { configure, cleanup } from '@testing-library/react';
import { afterEach, vi } from 'vitest';

configure({ asyncUtilTimeout: 3000 });

if (typeof HTMLMediaElement !== 'undefined') {
  const mediaProto = HTMLMediaElement.prototype;
  mediaProto.play = vi.fn(() => Promise.resolve());
  mediaProto.pause = vi.fn();
  mediaProto.load = vi.fn();
}

if (typeof Element !== 'undefined' && !Element.prototype.scrollIntoView) {
  Element.prototype.scrollIntoView = vi.fn();
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
