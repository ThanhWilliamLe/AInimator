import { useMemo, useState, useCallback } from "react";
import * as THREE from "three";
import { Html } from "@react-three/drei";
import type { Skeleton } from "@/types/skeleton";
import { useUIStore } from "@/stores/ui-store";
import {
  getDepthColor,
  getDesaturatedDepthColor,
  getJointRadius,
  getOctahedralBoneGeometry,
} from "./BoneGeometry";

interface BoneRendererProps {
  skeleton: Skeleton;
}

const ACCENT_COLOR = "#3b82f6";
const HOVER_COLOR = "#60a5fa";

function BoneJoint({
  position,
  name,
  path,
  depth,
}: {
  position: THREE.Vector3;
  name: string;
  path: string;
  depth: number;
}) {
  const selectedBonePath = useUIStore((s) => s.selectedBonePath);
  const setSelectedBonePath = useUIStore((s) => s.setSelectedBonePath);
  const [hovered, setHovered] = useState(false);

  const isSelected = selectedBonePath === path;
  const color = isSelected ? ACCENT_COLOR : hovered ? HOVER_COLOR : getDepthColor(depth);

  const handleClick = useCallback(
    (e: THREE.Event) => {
      // Stop propagation so Canvas doesn't deselect
      (e as unknown as { stopPropagation: () => void }).stopPropagation();
      setSelectedBonePath(isSelected ? null : path);
    },
    [path, isSelected, setSelectedBonePath],
  );

  return (
    <mesh
      position={position}
      onClick={handleClick}
      onPointerOver={(e) => {
        (e as unknown as { stopPropagation: () => void }).stopPropagation();
        setHovered(true);
        document.body.style.cursor = "pointer";
      }}
      onPointerOut={() => {
        setHovered(false);
        document.body.style.cursor = "auto";
      }}
    >
      <sphereGeometry args={[getJointRadius(depth), 8, 8]} />
      <meshStandardMaterial color={color} />
      {isSelected && (
        <Html center style={{ pointerEvents: "none", whiteSpace: "nowrap" }}>
          <div
            style={{
              background: "rgba(0,0,0,0.75)",
              color: "#fff",
              fontSize: 10,
              padding: "2px 6px",
              borderRadius: 3,
              transform: "translateY(-18px)",
            }}
          >
            {name}
          </div>
        </Html>
      )}
    </mesh>
  );
}

export function BoneRenderer({ skeleton }: BoneRendererProps) {
  const boneData = useMemo(() => {
    const joints: {
      position: THREE.Vector3;
      name: string;
      path: string;
      depth: number;
    }[] = [];
    const connections: {
      start: THREE.Vector3;
      end: THREE.Vector3;
      depth: number;
    }[] = [];

    // Key by bone.path (unique), not bone.name (can duplicate)
    const positionMap = new Map<string, THREE.Vector3>();
    const depthMap = new Map<string, number>();
    // Map parent name -> parent path for lookup (bones store parent as name string)
    const parentPathMap = new Map<string, string>();
    for (const bone of skeleton.bones) {
      if (bone.parent) {
        // bone.path = "A/B/C", parent path = "A/B"
        const parentPath = bone.path.substring(0, bone.path.lastIndexOf("/"));
        parentPathMap.set(bone.path, parentPath);
      }
    }

    for (const bone of skeleton.bones) {
      const pos = new THREE.Vector3(...bone.restPosition);

      if (bone.parent) {
        const parentPath = parentPathMap.get(bone.path);
        const parentPos = parentPath ? positionMap.get(parentPath) : undefined;
        const parentDepth = parentPath ? (depthMap.get(parentPath) ?? 0) : 0;
        const depth = parentDepth + 1;
        if (parentPos) {
          const worldPos = parentPos.clone().add(pos);
          positionMap.set(bone.path, worldPos);
          depthMap.set(bone.path, depth);
          joints.push({ position: worldPos, name: bone.name, path: bone.path, depth });
          connections.push({ start: parentPos, end: worldPos, depth });
        }
      } else {
        positionMap.set(bone.path, pos);
        depthMap.set(bone.path, 0);
        joints.push({ position: pos, name: bone.name, path: bone.path, depth: 0 });
      }
    }

    return { joints, connections };
  }, [skeleton]);

  return (
    <group>
      {boneData.joints.map(({ position, name, path, depth }) => (
        <BoneJoint key={path} position={position} name={name} path={path} depth={depth} />
      ))}
      {boneData.connections.map((conn, i) => {
        const toParent = conn.start.clone().sub(conn.end);
        const len = toParent.length();
        if (len < 0.001) return null;
        // Create octahedral bone geometry for this bone length
        const geometry = getOctahedralBoneGeometry(len);
        // Position at the end (child) joint, geometry extends toward parent
        // -Y must point child→parent so the base reaches the parent joint
        const quat = new THREE.Quaternion();
        quat.setFromUnitVectors(new THREE.Vector3(0, -1, 0), toParent.clone().normalize());
        const boneColor = getDesaturatedDepthColor(conn.depth);
        return (
          <mesh key={i} position={conn.end} quaternion={quat}>
            <primitive object={geometry} attach="geometry" />
            <meshStandardMaterial color={boneColor} />
          </mesh>
        );
      })}
    </group>
  );
}
