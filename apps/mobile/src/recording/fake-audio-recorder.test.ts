import { describeAudioRecorder } from "./audio-recorder.shared-suite";
import { makeFakeRecordersOnOnePhone } from "./fake-audio-recorder";

describeAudioRecorder("in-memory fake", async () => {
  const { older, newer } = makeFakeRecordersOnOnePhone();
  return { ...older, recorder: older, otherRecorder: newer };
});
