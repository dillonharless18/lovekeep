import { recorderHoldsSomething, type RecorderStage } from "./stages";

let holds = false;
let starts = 0;

export const recorderNow = {
  holdsSomething: () => holds,
  startsSoFar: () => starts,
  countStart: () => {
    starts += 1;
  },
  shows: (stage: RecorderStage) => {
    holds = recorderHoldsSomething(stage);
  },
  screenLeft: () => {
    holds = false;
  },
};
