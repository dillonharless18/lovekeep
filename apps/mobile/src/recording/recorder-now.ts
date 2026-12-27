import { recorderHoldsSomething, type RecorderStage } from "./stages";

let holds = false;
let starts = 0;

export const recorderNow = {
  holdsSomething: () => holds,
  startsBegun: () => starts,
  startBegins: () => {
    starts += 1;
  },
  shows: (stage: RecorderStage) => {
    holds = recorderHoldsSomething(stage);
  },
  hasGone: () => {
    holds = false;
  },
};
