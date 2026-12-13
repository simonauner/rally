import * as THREE from 'three/webgpu';
import { cameraProjectionMatrix, color, float, modelViewMatrix, normalLocal, normalize, positionLocal, vec4 } from 'three/tsl';

/**
 * three's toon outline: every toon mesh drawn again from behind, grown by a share of the screen. three projects that
 * hull with projection × model-view in one matrix, and on a stage the points are kilometres from the origin, so its
 * depth and w round apart: 100 m off the error outgrows a thin box (a window frame, a lit pane, a door), whose back
 * then covers it and blinks as the camera moves. This hull goes through view space first, as the mesh itself does.
 */
class ViewSpaceOutlinePass extends THREE.ToonOutlinePassNode {
  _createMaterial() {
    const material = new THREE.NodeMaterial();
    material.name = 'Toon_Outline';
    material.side = THREE.BackSide;
    const project = (p: THREE.Node<'vec3'>) => cameraProjectionMatrix.mul(modelViewMatrix.mul(vec4(p, 1)));
    const pos = project(positionLocal);
    // A back face's normal points away from the viewer, so pos minus the point 1 m against it points outwards.
    const norm = normalize(pos.sub(project(positionLocal.sub(normalLocal))));
    material.vertexNode = pos.add(norm.mul(this.thicknessNode as THREE.Node<'float'>).mul(pos.w));
    material.colorNode = vec4(this.colorNode as THREE.Node<'color'>, this.alphaNode as THREE.Node<'float'>);
    return material;
  }
}

/**
 * Dark outlines around everything with a toon material, 0.003 of the screen wide. The colour is given here, as the
 * pass builds its material at once and never reads a colourNode set later.
 */
export const toonOutlines = (scene: THREE.Scene, camera: THREE.Camera, outline: THREE.Node<'color'> = color(0, 0, 0)) =>
  new ViewSpaceOutlinePass(scene, camera, outline, float(0.003), float(1));
