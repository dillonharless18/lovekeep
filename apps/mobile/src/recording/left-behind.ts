import { leftBehindIn, type LeftBehind } from "./stages";
import { makeUnderWay } from "./under-way";
import { uploadUnderWay } from "./upload-under-way";

export const recorderStartUnderWay = makeUnderWay();
export const recorderStopUnderWay = makeUnderWay();

const watchLeftBehind = () => {
  const earlierStarts = recorderStartUnderWay.heldNow();
  const holders = { upload: uploadUnderWay, stop: recorderStopUnderWay, start: earlierStarts } as const;
  const now = () =>
    leftBehindIn({
      uploading: holders.upload.isOne(),
      stopping: holders.stop.isOne(),
      starting: holders.start.isOne(),
    });
  return { now, ended: (leftBehind: LeftBehind) => holders[leftBehind].ended() };
};

export const leftBehindNow = () => watchLeftBehind().now();

export type WaitEnd = "nothing-left" | "released";

export const nothingLeftBehind = async (showWait: (leftBehind: LeftBehind | undefined) => void): Promise<WaitEnd> => {
  const watched = watchLeftBehind();
  for (let leftBehind = watched.now(); leftBehind; leftBehind = watched.now()) {
    showWait(leftBehind);
    if ((await watched.ended(leftBehind)) === "released") return "released";
  }
  showWait(undefined);
  return "nothing-left";
};
