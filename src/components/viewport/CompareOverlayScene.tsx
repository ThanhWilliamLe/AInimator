// src/components/viewport/CompareOverlayScene.tsx
//
// Semi-transparent overlay of an AnimatedScene for compare overlay mode.
// Renders the same bone hierarchy but with transparent materials (opacity 0.4).

import { useRef, useEffect, useMemo } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import type { Skeleton } from "@/types/skeleton";
import type { AnimationClip } from "@/types/animation";
import { useAnimationStore } from "@/stores/animation-store";
import { buildThreeClip } from "@/lib/engine/keyframe-builder";
import { buildBoneObjects } from "./AnimatedScene";
import { disposeSceneGraph } from "./BoneGeometry";

interface CompareOverlaySceneProps {
  skeleton: Skeleton;
  clip: AnimationClip | null;
}

/**
 * Walk the scene graph and make all mesh materials semi-transparent.
 */
function makeTransparent(obj: THREE.Object3D, opacity: number) {
  if (obj instanceof THREE.Mesh && obj.material instanceof THREE.Material) {
    obj.material = obj.material.clone();
    obj.material.transparent = true;
    obj.material.opacity = opacity;
    obj.material.depthWrite = false;
  }
  for (const child of obj.children) {
    makeTransparent(child, opacity);
  }
}

export function CompareOverlayScene({ skeleton, clip }: CompareOverlaySceneProps) {
  const groupRef = useRef<THREE.Group>(null);
  const mixerRef = useRef<THREE.AnimationMixer | null>(null);
  const actionRef = useRef<THREE.AnimationAction | null>(null);

  const playing = useAnimationStore((s) => s.playing);
  const speed = useAnimationStore((s) => s.speed);
  const loop = useAnimationStore((s) => s.loop);
  const fps = useAnimationStore((s) => s.fps);
  const currentFrame = useAnimationStore((s) => s.currentFrame);

  const { root } = useMemo(() => buildBoneObjects(skeleton, true), [skeleton]);

  // Make all materials semi-transparent
  useEffect(() => {
    makeTransparent(root, 0.4);
  }, [root]);

  useEffect(() => {
    if (!groupRef.current) return;

    while (groupRef.current.children.length > 0) {
      groupRef.current.remove(groupRef.current.children[0]);
    }
    groupRef.current.add(root);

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

  useEffect(() => {
    if (!actionRef.current) return;
    if (playing) {
      actionRef.current.paused = false;
      actionRef.current.play();
    } else {
      actionRef.current.paused = true;
    }
  }, [playing, clip]);

  useEffect(() => {
    if (actionRef.current) {
      actionRef.current.setEffectiveTimeScale(speed);
    }
  }, [speed]);

  useFrame((_, delta) => {
    if (!mixerRef.current) return;

    if (playing) {
      mixerRef.current.update(delta);
    } else if (actionRef.current && clip) {
      const targetTime = currentFrame / fps;
      actionRef.current.time = targetTime;
      mixerRef.current.setTime(targetTime);
    }
  });

  return <group ref={groupRef} />;
}
