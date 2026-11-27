import "./environment.js";
import { afterEach, after } from "node:test";
import { cleanup } from "@testing-library/react";
import { vi } from "./mocks.js";

afterEach(() => {
  cleanup();
  localStorage.clear();
  window.history.replaceState(null, "", "/");
  vi.unstubAllGlobals();
});
after(() => window.close());
