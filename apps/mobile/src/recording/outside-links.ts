import { recorderNow } from "./recorder-now";

export const outsideLinks = {
  areFollowed: () => !recorderNow.holdsSomething(),
};
