import './polyfills/xrRigidTransform.ts';
import * as xb from 'xrblocks';
import {DartGameScene} from './game/DartGameScene.ts';

document.addEventListener('DOMContentLoaded', () => {
  const options = new xb.Options();
  options.setAppTitle('AR Dartboard');
  options.setAppDescription(
    'Select any wall or table to place your dartboard, dial in angle and power, and aim for the bullseye.'
  );
  options.enableDepth();
  options.enableReticles();
  options.reticles.projectOnDepthMesh = true;
  options.enableHands();
  options.hands.visualization = true;

  xb.add(new DartGameScene());
  void xb.init(options);
});
