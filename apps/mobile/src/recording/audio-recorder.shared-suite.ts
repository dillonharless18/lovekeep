import type { AudioRecorder } from "./ports";

export type AudioRecorderSubject = {
  readonly recorder: AudioRecorder;
  readonly recordingsOnDevice: () => readonly string[];
  readonly nextRecordingHolds: (sizeBytes: number) => void;
  readonly meterAt: (decibels: number) => void;
};

export const describeAudioRecorder = (name: string, makeSubject: () => Promise<AudioRecorderSubject>) => {
  describe(`AudioRecorder: ${name}`, () => {
    const recorded = async (subject: AudioRecorderSubject) => {
      await subject.recorder.start();
      const stopped = await subject.recorder.stop();
      if (!stopped.ok) throw new Error(stopped.error);
      return stopped.value;
    };

    it("hands back the file it recorded, with its size, kept on the phone", async () => {
      const subject = await makeSubject();
      subject.nextRecordingHolds(48_000);

      const recording = await recorded(subject);

      expect(recording.sizeBytes).toBe(48_000);
      expect(subject.recordingsOnDevice()).toEqual([recording.uri]);
    });

    it("reports the level it meters only while recording", async () => {
      const subject = await makeSubject();
      subject.meterAt(-24);

      expect(subject.recorder.decibels()).toBeUndefined();
      await subject.recorder.start();
      expect(subject.recorder.decibels()).toBe(-24);
      await subject.recorder.stop();
      expect(subject.recorder.decibels()).toBeUndefined();
    });

    it("can't stop a recording it never started", async () => {
      const subject = await makeSubject();

      expect(await subject.recorder.stop()).toEqual({ ok: false, error: "unavailable" });
    });

    it("removes a discarded recording, and is quiet about one already gone", async () => {
      const subject = await makeSubject();
      const recording = await recorded(subject);

      await subject.recorder.discard(recording);
      await subject.recorder.discard(recording);

      expect(subject.recordingsOnDevice()).toEqual([]);
    });

    it("clears every recording left on the phone", async () => {
      const subject = await makeSubject();
      await recorded(subject);
      await recorded(subject);

      await subject.recorder.clearLeftovers();
      await subject.recorder.clearLeftovers();

      expect(subject.recordingsOnDevice()).toEqual([]);
    });
  });
};
