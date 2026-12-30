import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, vi } from 'vitest';

if (typeof HTMLMediaElement !== 'undefined') {
  const mediaProto = HTMLMediaElement.prototype;
  mediaProto.play = vi.fn(() => Promise.resolve());
  mediaProto.pause = vi.fn();
  mediaProto.load = vi.fn();
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
