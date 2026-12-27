import { calibrateLaunch, type LaunchRequest } from './launch';

self.onmessage = ({ data }: MessageEvent<LaunchRequest>) => {
  self.postMessage(calibrateLaunch(data));
};
