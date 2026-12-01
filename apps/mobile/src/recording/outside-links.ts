import { followsOutsideLinks, type RecorderStage } from "./stages";

let followed = true;

export const outsideLinks = {
  areFollowed: () => followed,
  followDuring: (stage: RecorderStage) => {
    followed = followsOutsideLinks(stage);
  },
  followAgain: () => {
    followed = true;
  },
};
