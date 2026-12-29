import { makeFakeRequestCounter } from "./fake-request-counter";
import { describeRequestCounter } from "./request-counter.shared-suite";

const MORE_KEYS_THAN_ANY_LIMIT_ONCE_REMEMBERED = 100_001;

describeRequestCounter("in-memory fake", async () => ({
  counter: makeFakeRequestCounter(),
  otherKeys: MORE_KEYS_THAN_ANY_LIMIT_ONCE_REMEMBERED,
}));
