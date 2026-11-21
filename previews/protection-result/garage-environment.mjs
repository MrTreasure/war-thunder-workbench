import * as THREE from "three";
import { createGarageLoader, verifyGarageTextures } from "./garage.mjs";

const horizon = 0xa5bcc9;

export async function decodeGarageEnvironment(files) {
  const bytes = files["environment.glb"];
  if (!bytes) throw Error("车库远景资源不完整");
  const loaded = await createGarageLoader().parseAsync(bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
    ? bytes.buffer : bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), "");
  await verifyGarageTextures(loaded);
  loaded.scene.traverse(mesh => {
    if (!mesh.isMesh) return;
    // Far trees remain instanced. Cutouts use mipmaps without blending and do
    // not participate in the vehicle's shadow pass.
    if (mesh.material.alphaTest) mesh.material.alphaToCoverage = true;
    if (mesh.name === "original-terrain") mesh.receiveShadow = true;
  });
  return loaded.scene;
}

export function attachGarageEnvironment(garage, landscape, clouds) {
  // The props and terrain use the same absolute glTF coordinates as the
  // native near crop. The floor alignment is defined only by that near crop.
  const near = garage.children[0];
  const aligned = new THREE.Group();
  aligned.position.copy(near.position);
  aligned.add(landscape);
  garage.add(aligned);
  const sky = new THREE.Mesh(new THREE.SphereGeometry(370, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, toneMapped: false,
    uniforms: {
      horizon: { value: new THREE.Color(horizon) },
      highSky: { value: new THREE.Color(0x538db9) },
      cloudWhite: { value: new THREE.Color(0xf3f2ed) },
      clouds: { value: clouds ? 1 : 0 },
    },
    vertexShader: `varying vec3 skyDirection;
      void main() {
        skyDirection = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `varying vec3 skyDirection;
      uniform vec3 horizon, highSky, cloudWhite;
      uniform int clouds;
      float pointAt(vec2 p) {
        return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715))));
      }
      float noiseAt(vec2 p) {
        vec2 i = floor(p), a = fract(p);
        a = a * a * (3. - 2. * a);
        return mix(mix(pointAt(i), pointAt(i + vec2(1., 0.)), a.x),
                   mix(pointAt(i + vec2(0., 1.)), pointAt(i + vec2(1.)), a.x), a.y);
      }
      void main() {
        vec3 dir = normalize(skyDirection);
        float h = max(dir.y, 0.);
        vec3 colour = mix(horizon, highSky, smoothstep(0., .58, h));
        if (clouds == 1 && h > .025) {
          vec2 plane = dir.xz * vec2(2.1, 3.0) / (h + .18) + vec2(10.99, 3.27);
          float detail = .56 * noiseAt(plane) + .27 * noiseAt(plane * 2.13) + .13 * noiseAt(plane * 4.51);
          float cover = smoothstep(.49, .73, detail) * smoothstep(.025, .24, h);
          colour = mix(colour, cloudWhite, cover * .73);
        }
        gl_FragColor = vec4(colour, 1.);
        #include <colorspace_fragment>
      }`,
  }));
  sky.name = "garage-clear-sky";
  // Render after the opaque scenery, so occluded sky fragments fail the depth test.
  sky.renderOrder = 1000;
  garage.add(sky);
  const scenery = landscape.getObjectByName("original-distant-scenery");
  landscape.traverse(mesh => {
    if (mesh.material?.map) mesh.material.map.anisotropy = clouds ? 4 : 1;
  });
  return {
    background: new THREE.Color(horizon),
    fog: new THREE.Fog(horizon, 76, 290),
    setReduced(reduced) {
      near.visible = !reduced;
      if (scenery) scenery.visible = !reduced;
    },
  };
}
