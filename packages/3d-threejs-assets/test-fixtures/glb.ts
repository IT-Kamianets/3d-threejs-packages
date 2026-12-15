// Tiny glTF files built in code, so the specs need no network, no WebGL and no binary fixtures.

export interface GltfOptions {
  /** How many one-triangle meshes (nodes) the scene has. Default 1. */
  meshes?: number;
  /** How many materials the file defines (mesh n uses material n % count). Default 1. */
  materials?: number;
  /** Use an external buffer at this uri instead of an embedded one (the file is then not self-contained). */
  externalBuffer?: string;
}

const positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);

function document(options: GltfOptions, bufferUri?: string): Record<string, unknown> {
  const meshes = options.meshes ?? 1;
  const materials = options.materials ?? 1;
  return {
    asset: { version: "2.0" },
    scene: 0,
    scenes: [{ nodes: Array.from({ length: meshes }, (_, index) => index) }],
    nodes: Array.from({ length: meshes }, (_, index) => ({ mesh: index, name: `part${index}` })),
    meshes: Array.from({ length: meshes }, (_, index) => ({
      primitives: [{ attributes: { POSITION: 0 }, material: index % materials }],
    })),
    materials: Array.from({ length: materials }, (_, index) => ({
      name: `own${index}`,
      pbrMetallicRoughness: { baseColorFactor: [1, 0, 0, 1] },
    })),
    accessors: [
      {
        bufferView: 0,
        componentType: 5126,
        count: 3,
        type: "VEC3",
        min: [0, 0, 0],
        max: [1, 1, 0],
      },
    ],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: positions.byteLength }],
    buffers: [bufferUri ? { uri: bufferUri, byteLength: positions.byteLength } : { byteLength: positions.byteLength }],
  };
}

/** A binary GLB with one triangle per mesh. */
export function makeGlb(options: GltfOptions = {}): ArrayBuffer {
  const json = new TextEncoder().encode(JSON.stringify(document(options)));
  const jsonLength = Math.ceil(json.length / 4) * 4;
  const binLength = Math.ceil(positions.byteLength / 4) * 4;
  const total = 12 + 8 + jsonLength + 8 + binLength;
  const buffer = new ArrayBuffer(total);
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  view.setUint32(0, 0x46546c67, true); // glTF
  view.setUint32(4, 2, true);
  view.setUint32(8, total, true);
  view.setUint32(12, jsonLength, true);
  view.setUint32(16, 0x4e4f534a, true); // JSON
  bytes.fill(0x20, 20, 20 + jsonLength);
  bytes.set(json, 20);
  const binStart = 20 + jsonLength;
  view.setUint32(binStart, binLength, true);
  view.setUint32(binStart + 4, 0x004e4942, true); // BIN
  bytes.set(new Uint8Array(positions.buffer), binStart + 8);
  return buffer;
}

/** A text glTF with the buffer embedded as a data URI, or pointing at `externalBuffer`. */
export function makeGltfText(options: GltfOptions = {}): string {
  let uri = options.externalBuffer;
  if (uri === undefined) {
    uri = `data:application/octet-stream;base64,${Buffer.from(positions.buffer).toString("base64")}`;
  }
  return JSON.stringify(document(options, uri));
}
