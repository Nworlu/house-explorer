import { Environment, Lightformer } from "@react-three/drei";

/**
 * Shared lighting rig for every canvas in the app, so the studio previews and the
 * public explorer render the same way.
 *
 * The environment is built from Lightformers rather than an HDR preset: drei's
 * presets fetch a remote file, which cost us the WebGL context on cold load. These
 * are generated in-scene, so materials still get real specular response and
 * reflections with no network request.
 */
export function SceneLighting() {
  return (
    <>
      {/* Ambient stays low — the environment does the filling, so surfaces keep their shading. */}
      <ambientLight intensity={0.26} />

      {/* Key. The frustum is sized to the building; the default is far too small and clips shadows. */}
      <directionalLight
        castShadow
        position={[9, 15, 10]}
        intensity={2.1}
        shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.0004}
        shadow-normalBias={0.02}
        shadow-camera-near={1}
        shadow-camera-far={52}
        shadow-camera-left={-18}
        shadow-camera-right={18}
        shadow-camera-top={18}
        shadow-camera-bottom={-18}
      />
      {/* Cool fill from the opposite side keeps shadowed walls from going flat black. */}
      <directionalLight position={[-10, 7, -8]} intensity={0.55} color="#c2d2df" />
      {/* Warm rim separates the roofline from the background. */}
      <directionalLight position={[0, 6, -13]} intensity={0.4} color="#ffd9b3" />

      <Environment resolution={256}>
        <Lightformer form="rect" intensity={2.4} position={[0, 7, 9]} scale={[14, 7, 1]} color="#fff4e6" />
        <Lightformer form="rect" intensity={1.2} position={[-9, 5, 0]} rotation-y={Math.PI / 2} scale={[11, 6, 1]} color="#dde8f1" />
        <Lightformer form="rect" intensity={1.2} position={[9, 5, 0]} rotation-y={-Math.PI / 2} scale={[11, 6, 1]} color="#dde8f1" />
        <Lightformer form="ring" intensity={0.9} position={[0, 12, 0]} rotation-x={Math.PI / 2} scale={14} color="#ffffff" />
      </Environment>
    </>
  );
}
