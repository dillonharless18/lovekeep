import { describeAudioRecorder } from "./audio-recorder.shared-suite";
import { makeFakeAudioRecorder } from "./fake-audio-recorder";

describeAudioRecorder("in-memory fake", async () => {
  const recorder = makeFakeAudioRecorder();
  return {
    recorder,
    recordingsOnDevice: recorder.recordingsOnDevice,
    nextRecordingHolds: recorder.nextRecordingHolds,
    meterAt: recorder.meterAt,
  };
});
