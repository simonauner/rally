import type { Group, InstancedMesh } from 'three/webgpu';

/** ?byggtid only. Count shared buffers once, including attributes shared by all tiles of the ring.
 * Raw geometry and instance bytes exclude materials, textures, scene metadata and storage overhead. */
export class StageProfile {
  readonly parts: Record<string, { ms: number; bytes: number }> = {};
  private buffers = new WeakSet<ArrayBufferLike>();
  private offsets = new WeakMap<Group, number>();
  private since = 0;

  start(group: Group) {
    this.offsets.set(group, group.children.length);
    this.since = performance.now();
  }

  lap(name: string, group: Group) {
    const elapsed = performance.now() - this.since;
    const part = this.parts[name] ??= { ms: 0, bytes: 0 };
    part.ms += elapsed;
    const count = (buffer?: ArrayBufferLike) => {
      if (!buffer || this.buffers.has(buffer)) return;
      this.buffers.add(buffer);
      part.bytes += buffer.byteLength;
    };
    for (const child of group.children.slice(this.offsets.get(group) ?? 0)) {
      child.traverse((object) => {
        const mesh = object as InstancedMesh;
        if (!mesh.isMesh) return;
        for (const attr of Object.values(mesh.geometry.attributes)) count(attr.array.buffer);
        count(mesh.geometry.index?.array.buffer);
        count(mesh.instanceMatrix?.array.buffer);
        count(mesh.instanceColor?.array.buffer);
      });
    }
    this.start(group);
  }
}
