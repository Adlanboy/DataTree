import { fn } from "jest-mock";

const originals = new Map();
export const vi = {
  fn,
  stubGlobal(key, value) {
    if (!originals.has(key))
      originals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, {
      configurable: true,
      writable: true,
      value,
    });
  },
  unstubAllGlobals() {
    for (const [key, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
    originals.clear();
  },
};
