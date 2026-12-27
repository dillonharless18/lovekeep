let timesGivenUp = 0;

export const recordingsGivenUp = {
  times: () => timesGivenUp,
  byEndingTheSession: () => {
    timesGivenUp += 1;
  },
};
