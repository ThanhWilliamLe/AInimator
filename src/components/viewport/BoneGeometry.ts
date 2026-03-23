// src/components/viewport/BoneGeometry.ts
//
// Factory functions for octahedral bone geometry and depth-based coloring.
// Octahedral bones are the industry standard display mode used in
// Blender, Maya, and 3ds Max.

import * as THREE from "three";

/**
 * Depth-based color palette for bone hierarchy visualization.
 * Colors progress from blue (root) to violet (deep children).
 */
const DEPTH_COLORS: readonly string[] = [
  "#60a5fa", // depth 0 — blue
  "#818cf8", // depth 1 — indigo
  "#a78bfa", // depth 2 — purple
  "#c084fc", // depth 3+ — violet
];

/**
 * Warm color palette for compare skeleton (orange/amber tones).
 */
const COMPARE_COLORS: readonly string[] = [
  "#fb923c", // depth 0 — orange
  "#f59e0b", // depth 1 — amber
  "#ef4444", // depth 2 — red
  "#e879f9", // depth 3+ — fuchsia
];

/**
 * Return the bone color for a given hierarchy depth.
 * When compare=true, returns warm tones to distinguish from the primary skeleton.
 */
export function getDepthColor(depth: number, compare = false): string {
  const palette = compare ? COMPARE_COLORS : DEPTH_COLORS;
  return palette[Math.min(depth, palette.length - 1)];
}

/**
 * Return a slightly desaturated version of the depth color for bone bodies.
 * Mixes the depth color with gray to reduce saturation.
 */
export function getDesaturatedDepthColor(depth: number, compare = false): THREE.Color {
  const base = new THREE.Color(getDepthColor(depth, compare));
  const gray = new THREE.Color(0.6, 0.6, 0.6);
  return base.clone().lerp(gray, 0.3);
}

/**
 * Compute the joint sphere radius scaled by hierarchy depth.
 * Root joints are larger (0.015), leaf joints are smaller (min 0.005).
 */
export function getJointRadius(depth: number): number {
  return Math.max(0.015 - depth * 0.001, 0.005);
}

/**
 * Create an octahedral bone geometry for a bone of the given length.
 *
 * The octahedron has its base at (0, 0, 0) pointing toward (0, -length, 0)
 * (i.e., from the child bone back toward its parent, matching the existing
 * cylinder convention in AnimatedScene).
 *
 * Shape: 8 triangular faces forming a diamond/octahedron.
 * - Bulge point at 25% of length from the tip (75% from base)
 * - Width at bulge: max(length * 0.1, 0.008)
 * - 4 faces from tip to bulge ring, 4 faces from bulge ring to base
 *
 * The geometry is aligned along the negative Y axis so it can be oriented
 * the same way as the previous cylinder approach (from bone toward parent).
 */
export function createOctahedralBoneGeometry(length: number): THREE.BufferGeometry {
  const halfWidth = Math.max(length * 0.18, 0.012) / 2;
  // Bulge at 25% from tip = 75% down from local origin toward parent
  const bulgeY = -length * 0.75;
  const tipY = 0; // tip at local origin (child position)
  const baseY = -length; // base toward parent

  // 6 vertices: tip, 4 bulge points (square cross-section), base
  const tip: [number, number, number] = [0, tipY, 0];
  const base: [number, number, number] = [0, baseY, 0];
  const b0: [number, number, number] = [halfWidth, bulgeY, 0];
  const b1: [number, number, number] = [0, bulgeY, halfWidth];
  const b2: [number, number, number] = [-halfWidth, bulgeY, 0];
  const b3: [number, number, number] = [0, bulgeY, -halfWidth];

  // 8 triangular faces (CCW winding for front face)
  // Top 4 (tip to bulge ring)
  // Bottom 4 (bulge ring to base)
  const vertices = new Float32Array([
    // Face 0: tip, b0, b1
    ...tip, ...b0, ...b1,
    // Face 1: tip, b1, b2
    ...tip, ...b1, ...b2,
    // Face 2: tip, b2, b3
    ...tip, ...b2, ...b3,
    // Face 3: tip, b3, b0
    ...tip, ...b3, ...b0,
    // Face 4: base, b1, b0
    ...base, ...b1, ...b0,
    // Face 5: base, b2, b1
    ...base, ...b2, ...b1,
    // Face 6: base, b3, b2
    ...base, ...b3, ...b2,
    // Face 7: base, b0, b3
    ...base, ...b0, ...b3,
  ]);

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(vertices, 3));
  geometry.computeVertexNormals();
  return geometry;
}

/**
 * Cache of octahedral bone geometries keyed by quantized length.
 * Lengths are rounded to 3 decimal places so bones of similar length
 * can share geometry instances for better GPU performance.
 */
const geometryCache = new Map<number, THREE.BufferGeometry>();

/**
 * Get a (potentially cached) octahedral bone geometry for the given length.
 * Lengths are quantized to 0.001 for cache sharing.
 */
export function getOctahedralBoneGeometry(length: number): THREE.BufferGeometry {
  const key = Math.round(length * 1000);
  let geom = geometryCache.get(key);
  if (!geom) {
    geom = createOctahedralBoneGeometry(length);
    geometryCache.set(key, geom);
  }
  return geom;
}

/**
 * Check whether a geometry instance is in the shared cache.
 * Used by disposeSceneGraph to avoid disposing shared geometry.
 */
function isGeometryCached(geom: THREE.BufferGeometry): boolean {
  for (const cached of geometryCache.values()) {
    if (cached === geom) return true;
  }
  return false;
}

/**
 * Dispose all cached geometries and clear the cache.
 * Call when the app is shutting down or during a full cleanup.
 */
export function clearGeometryCache(): void {
  for (const geom of geometryCache.values()) {
    geom.dispose();
  }
  geometryCache.clear();
}

/**
 * Walk a Three.js scene graph and dispose GPU resources.
 * Disposes all materials. Disposes geometries only if they are NOT
 * in the shared geometry cache (to avoid invalidating cached entries).
 */
export function disposeSceneGraph(obj: THREE.Object3D): void {
  for (const child of [...obj.children]) {
    disposeSceneGraph(child);
  }
  if (obj instanceof THREE.Mesh) {
    if (obj.geometry && !isGeometryCached(obj.geometry)) {
      obj.geometry.dispose();
    }
    if (Array.isArray(obj.material)) {
      obj.material.forEach((m) => m.dispose());
    } else if (obj.material) {
      obj.material.dispose();
    }
  }
}

/** Number of vertices in the octahedral bone geometry (8 faces * 3 verts). */
export const OCTAHEDRAL_VERTEX_COUNT = 24;
