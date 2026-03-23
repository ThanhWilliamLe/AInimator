import { Grid } from "@react-three/drei";

export function SceneHelpers() {
  return (
    <>
      <Grid
        args={[10, 10]}
        cellSize={0.5}
        cellColor="#333"
        sectionSize={2}
        sectionColor="#555"
        fadeDistance={20}
        infiniteGrid
      />
      <axesHelper args={[1]} />
      <ambientLight intensity={0.5} />
      <directionalLight position={[5, 5, 5]} intensity={0.8} />
    </>
  );
}
