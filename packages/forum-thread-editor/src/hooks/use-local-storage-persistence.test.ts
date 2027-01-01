import type { EffectCallback } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { useEditorStore } from "@/store";
import { useLocalStoragePersistence } from "./use-local-storage-persistence";

let cleanup: ReturnType<EffectCallback>;

// Run the mount effect and its cleanup without a DOM renderer.
vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  useEffect: (effect: EffectCallback) => {
    cleanup = effect();
  },
}));

function unmount() {
  cleanup?.();
  cleanup = undefined;
  useEditorStore.setState(useEditorStore.getInitialState(), true);
}

afterEach(() => {
  unmount();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("restores the last keystroke after debouncing rapid project title edits", () => {
  vi.useFakeTimers();
  const storage = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
  });

  useLocalStoragePersistence();
  const { setProjectTitle } = useEditorStore.getState();
  setProjectTitle("Ridge");
  vi.advanceTimersByTime(100);
  setProjectTitle("Ridges");
  vi.advanceTimersByTime(199);
  expect.soft(storage.size).toBe(0);
  vi.advanceTimersByTime(1);

  unmount();
  useLocalStoragePersistence();
  expect(useEditorStore.getState().hydrated).toBe(true);
  expect(useEditorStore.getState().project.projectTitle).toBe("Ridges");
});
