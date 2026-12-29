import { makeFakeRequestCounter } from "./fake-request-counter";
import { describeRequestCounter } from "./request-counter.shared-suite";

describeRequestCounter("in-memory fake", async () => {
  const counter = makeFakeRequestCounter();
  return {
    counter,
    countOnceForOthers: async (others, now, windowMs) => {
      for (let other = 0; other < others; other++) await counter.count({ key: `other-${other}`, windowMs, now });
    },
  };
});
