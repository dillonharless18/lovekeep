import { makeFakeClock } from "../clock/fake-clock";
import { describeAudioStore } from "./audio-store.shared-suite";
import { makeFakeAudioStore } from "./fake-audio-store";

describeAudioStore("in-memory fake", async () => {
  const clock = makeFakeClock(new Date("2026-11-20T17:30:00Z"));
  const store = makeFakeAudioStore(clock);
  return {
    store,
    now: clock.now,
    upload: async (slot, audio) => store.receive(slot, audio),
    download: async (slot) => store.readThrough(slot),
    waitUntil: async (time) => clock.set(time),
  };
});
