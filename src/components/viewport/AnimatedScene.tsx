// src/components/viewport/AnimatedScene.tsx
//
// Animated bone visualization using Three.js AnimationMixer.
// Builds a scene of Object3D nodes matching the skeleton hierarchy,
// applies the active clip via AnimationMixer, and drives playback
// from the AnimationStore.

import { useRef, useEffect, useMemo } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import type { Skeleton } from "@/types/skeleton";
import type { AnimationClip } from "@/types/animation";
import { useAnimationStore } from "@/stores/animation-store";
import { buildThreeClip } from "@/lib/engine/keyframe-builder";
import {
  getDepthColor,
  getDesaturatedDepthColor,
  getJointRadius,
  getOctahedralBoneGeometry,
  disposeSceneGraph,
} from "./BoneGeometry";

interface AnimatedSceneProps {
  skeleton: Skeleton;
  clip: AnimationClip | null;
}

/**
 * Compute hierarchy depth for each bone path.
 */
function computeDepthMap(skeleton: Skeleton): Map<string, number> {
  const depthMap = new Map<string, number>();
  const parentPathMap = new Map<string, string>();
  for (const bone of skeleton.bones) {
    if (bone.parent) {
      const parentPath = bone.path.substring(0, bone.path.lastIndexOf("/"));
      parentPathMap.set(bone.path, parentPath);
    }
  }
  for (const bone of skeleton.bones) {
    if (!bone.parent) {
      depthMap.set(bone.path, 0);
    } else {
      const parentPath = parentPathMap.get(bone.path);
      const parentDepth = parentPath ? (depthMap.get(parentPath) ?? 0) : 0;
      depthMap.set(bone.path, parentDepth + 1);
    }
  }
  return depthMap;
}

/**
 * Build a hierarchy of Object3D nodes from the skeleton definition.
 * Each node is named after the bone (last segment of path) so that
 * Three.js AnimationMixer can resolve track targets by name.
 *
 * Joint spheres and octahedral bone meshes are attached as children of each
 * bone Object3D so they inherit AnimationMixer transforms automatically.
 */
export function buildBoneObjects(skeleton: Skeleton, compare = false): {
  root: THREE.Group;
  boneMap: Map<string, THREE.Object3D>;
} {
  const root = new THREE.Group();
  root.name = "skeleton-root";

  const boneMap = new Map<string, THREE.Object3D>();
  const depthMap = computeDepthMap(skeleton);

  // Map bone path -> parent path for hierarchy construction.
  // A root bone (no parent) has no "/" in its path, so lastIndexOf returns -1
  // and substring(0,-1) yields "" which won't match any boneMap entry -- the
  // bone correctly falls through to root.add(obj).
  const parentPathMap = new Map<string, string>();
  for (const bone of skeleton.bones) {
    if (bone.parent) {
      const parentPath = bone.path.substring(0, bone.path.lastIndexOf("/"));
      parentPathMap.set(bone.path, parentPath);
    }
  }

  for (const bone of skeleton.bones) {
    const obj = new THREE.Object3D();
    obj.name = bone.name;
    obj.position.set(...(bone.restPosition as [number, number, number]));

    const depth = depthMap.get(bone.path) ?? 0;

    // Attach joint sphere as child so it moves with the bone
    const jointRadius = getJointRadius(depth);
    const jointGeometry = new THREE.SphereGeometry(jointRadius, 8, 8);
    const jointColor = new THREE.Color(getDepthColor(depth, compare));
    const jointMaterial = new THREE.MeshStandardMaterial({ color: jointColor });
    const jointMesh = new THREE.Mesh(jointGeometry, jointMaterial);
    jointMesh.name = `${bone.name}-joint`;
    obj.add(jointMesh);

    // Attach octahedral bone mesh connecting back to parent
    if (bone.parent) {
      const pos = new THREE.Vector3(...(bone.restPosition as [number, number, number]));
      const len = pos.length();
      if (len > 0.001) {
        const boneGeometry = getOctahedralBoneGeometry(len);
        const boneColor = getDesaturatedDepthColor(depth, compare);
        const boneMaterial = new THREE.MeshStandardMaterial({ color: boneColor });
        const boneMesh = new THREE.Mesh(boneGeometry, boneMaterial);
        boneMesh.name = `${bone.name}-bone`;
        // Position at local origin (child bone position), geometry extends toward parent
        // Align so that geometry's -Y axis points from bone toward parent (negate of rest position)
        const dir = pos.clone().negate().normalize();
        const quat = new THREE.Quaternion();
        quat.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir);
        boneMesh.quaternion.copy(quat);
        obj.add(boneMesh);
      }
    }

    boneMap.set(bone.path, obj);

    if (bone.parent) {
      const parentPath = parentPathMap.get(bone.path);
      const parentObj = parentPath ? boneMap.get(parentPath) : undefined;
      if (parentObj) {
        parentObj.add(obj);
      } else {
        root.add(obj);
      }
    } else {
      root.add(obj);
    }
  }

  return { root, boneMap };
}

export function AnimatedScene({ skeleton, clip }: AnimatedSceneProps) {
  const groupRef = useRef<THREE.Group>(null);
  const mixerRef = useRef<THREE.AnimationMixer | null>(null);
  const actionRef = useRef<THREE.AnimationAction | null>(null);

  const playing = useAnimationStore((s) => s.playing);
  const speed = useAnimationStore((s) => s.speed);
  const loop = useAnimationStore((s) => s.loop);
  const fps = useAnimationStore((s) => s.fps);
  const setFrame = useAnimationStore((s) => s.setFrame);

  // Build the bone hierarchy once when skeleton changes
  const { root } = useMemo(() => buildBoneObjects(skeleton), [skeleton]);

  // Set up the mixer and apply clip
  useEffect(() => {
    if (!groupRef.current) return;

    // Clear previous children
    while (groupRef.current.children.length > 0) {
      groupRef.current.remove(groupRef.current.children[0]);
    }
    groupRef.current.add(root);

    // Create mixer
    const mixer = new THREE.AnimationMixer(root);
    mixerRef.current = mixer;

    if (clip) {
      const threeClip = buildThreeClip(clip);
      const action = mixer.clipAction(threeClip);
      action.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
      action.clampWhenFinished = !loop;
      actionRef.current = action;
    }

    return () => {
      mixer.stopAllAction();
      disposeSceneGraph(root);
      mixerRef.current = null;
      actionRef.current = null;
    };
  }, [root, clip, loop]);

  // Play/pause control
  useEffect(() => {
    if (!actionRef.current) return;
    if (playing) {
      actionRef.current.paused = false;
      actionRef.current.play();
    } else {
      actionRef.current.paused = true;
    }
  }, [playing, clip]);

  // Speed control
  useEffect(() => {
    if (actionRef.current) {
      actionRef.current.setEffectiveTimeScale(speed);
    }
  }, [speed]);

  // Read the current frame from the store so scrubbing while paused updates the mixer
  const currentFrame = useAnimationStore((s) => s.currentFrame);

  // Animation loop -- update mixer and sync frame counter
  // Note: speed is applied via action.setEffectiveTimeScale, so we pass raw delta
  useFrame((_, delta) => {
    if (!mixerRef.current) return;

    if (playing) {
      mixerRef.current.update(delta);

      // Sync frame counter (guard to avoid 60Hz unnecessary store writes)
      if (actionRef.current && clip) {
        const currentTime = actionRef.current.time;
        const frame = Math.round(currentTime * fps);
        if (frame !== useAnimationStore.getState().currentFrame) {
          setFrame(frame);
        }
      }
    } else if (actionRef.current && clip) {
      // When paused, seek the mixer to the scrubbed frame position
      const targetTime = currentFrame / fps;
      actionRef.current.time = targetTime;
      mixerRef.current.setTime(targetTime);
    }
  });

  return (
    <group ref={groupRef}>
      {/* Bone meshes are children of the Object3D hierarchy added via groupRef,
          so they animate automatically with the AnimationMixer */}
    </group>
  );
}
