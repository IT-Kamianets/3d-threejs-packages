import { Texture } from "three";
import type { TextureLoaderLike } from "../src/loader.js";
import type { AssetLibraryData } from "../src/types.js";

export type FakeFile = ArrayBuffer | string | { status: number } | Error;

export interface FakeFetch {
  fetch: typeof fetch;
  /** Every URL asked for, in order. */
  calls: string[];
  /** Holds every answer until `open()` is called, to test cancel, timeout and de-duplication. */
  hold(): void;
  open(): void;
}

/** A `fetch` that answers from a map of URL to file. An unknown URL is a 404. It honors `AbortSignal`. */
export function fakeFetch(files: Record<string, FakeFile>): FakeFetch {
  const calls: string[] = [];
  let gate: Promise<void> | undefined;
  let openGate: (() => void) | undefined;
  const fake = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    calls.push(url);
    const signal = init?.signal ?? undefined;
    const aborted = (): Error => new DOMException("The operation was aborted.", "AbortError");
    if (gate) {
      await new Promise<void>((resolve, reject) => {
        signal?.addEventListener("abort", () => reject(aborted()), { once: true });
        void gate?.then(resolve);
      });
    }
    if (signal?.aborted) throw aborted();
    const file = files[url];
    if (file instanceof Error) throw file;
    if (file === undefined) return new Response("not found", { status: 404 });
    if (typeof file === "object" && !(file instanceof ArrayBuffer) && "status" in file) {
      return new Response("error", { status: file.status });
    }
    return new Response(file);
  };
  return {
    fetch: fake as typeof fetch,
    calls,
    hold() {
      gate = new Promise<void>((resolve) => {
        openGate = resolve;
      });
    },
    open() {
      openGate?.();
      gate = undefined;
    },
  };
}

/** A texture loader that answers with an empty `Texture` and records the URLs. Set `fail` to make it fail. */
export function fakeTextureLoader(): TextureLoaderLike & { calls: string[]; fail: boolean; textures: Texture[] } {
  const loader = {
    calls: [] as string[],
    textures: [] as Texture[],
    fail: false,
    load(url: string, onLoad: (texture: Texture) => void, _onProgress?: undefined, onError?: (error: unknown) => void): unknown {
      loader.calls.push(url);
      queueMicrotask(() => {
        if (loader.fail) onError?.(new Error("boom"));
        else {
          const texture = new Texture();
          loader.textures.push(texture);
          onLoad(texture);
        }
      });
      return undefined;
    },
  };
  return loader;
}

/** A small library: a model with two parts and two materials, a texture, a placeholder-only model, a sound. */
export function sampleLibrary(): AssetLibraryData {
  return {
    schemaVersion: "1.0.0",
    libraryId: "sample",
    units: "meters",
    assets: [
      {
        id: "props/crate",
        kind: "model",
        source: { uri: "files/crate.glb", format: "glb" },
        placeholder: { shape: "box", color: { r: 1, g: 0.5, b: 0 } },
        bounds: { min: { x: -0.5, y: 0, z: -0.5 }, max: { x: 0.5, y: 1, z: 0.5 } },
      },
      {
        id: "props/barrel",
        kind: "model",
        placeholder: { shape: "capsule" },
        bounds: { min: { x: -0.35, y: 0, z: -0.35 }, max: { x: 0.35, y: 1.1, z: 0.35 } },
      },
      { id: "textures/wood", kind: "texture", source: { uri: "files/wood.png", format: "png" } },
      {
        id: "materials/wood",
        kind: "material",
        material: { baseColor: { r: 1, g: 1, b: 1 }, baseColorTexture: "textures/wood", roughness: 0.8 },
      },
      { id: "sounds/step", kind: "audio", source: { uri: "files/step.wav", format: "wav" } },
    ],
  };
}
