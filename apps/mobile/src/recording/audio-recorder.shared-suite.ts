import type { AudioRecorder } from "./ports";

export type AudioRecorderSubject = {
  readonly recorder: AudioRecorder;
  readonly otherRecorder: AudioRecorder;
  readonly recordingsOnDevice: () => readonly string[];
  readonly nextRecordingHolds: (sizeBytes: number) => void;
  readonly meterAt: (decibels: number) => void;
  readonly holdStop: () => () => void;
  readonly systemTakesMicrophone: () => void;
  readonly systemGivesMicrophoneBack: () => void;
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

    it("captures only while recording, and not while the phone has taken the microphone", async () => {
      const subject = await makeSubject();

      expect(subject.recorder.capturing()).toBe(false);
      await subject.recorder.start();
      expect(subject.recorder.capturing()).toBe(true);
      subject.systemTakesMicrophone();
      expect(subject.recorder.capturing()).toBe(false);
      subject.systemGivesMicrophoneBack();
      expect(subject.recorder.capturing()).toBe(true);
      await subject.recorder.stop();
      expect(subject.recorder.capturing()).toBe(false);
    });

    it("hands back what it recorded before the phone took the microphone", async () => {
      const subject = await makeSubject();
      subject.nextRecordingHolds(48_000);
      await subject.recorder.start();
      subject.systemTakesMicrophone();

      const stopped = await subject.recorder.stop();

      expect(stopped).toEqual({ ok: true, value: { uri: subject.recordingsOnDevice()[0], sizeBytes: 48_000 } });
    });

    it("pauses and resumes into one recording", async () => {
      const subject = await makeSubject();
      subject.nextRecordingHolds(48_000);
      await subject.recorder.start();

      expect(await subject.recorder.pause()).toEqual({ ok: true, value: undefined });
      expect(subject.recorder.capturing()).toBe(false);
      expect(await subject.recorder.resume()).toEqual({ ok: true, value: undefined });
      expect(subject.recorder.capturing()).toBe(true);
      const stopped = await subject.recorder.stop();

      expect(stopped).toEqual({ ok: true, value: { uri: subject.recordingsOnDevice()[0], sizeBytes: 48_000 } });
      expect(subject.recordingsOnDevice()).toHaveLength(1);
    });

    it("stays paused when the phone gives the microphone back to a recording the Member paused", async () => {
      const subject = await makeSubject();
      await subject.recorder.start();
      subject.systemTakesMicrophone();
      await subject.recorder.pause();

      subject.systemGivesMicrophoneBack();

      expect(subject.recorder.capturing()).toBe(false);
    });

    it("resumes a recording the phone paused", async () => {
      const subject = await makeSubject();
      await subject.recorder.start();
      subject.systemTakesMicrophone();

      await subject.recorder.resume();

      expect(subject.recorder.capturing()).toBe(true);
    });

    it("hands back a recording stopped while paused", async () => {
      const subject = await makeSubject();
      subject.nextRecordingHolds(48_000);
      await subject.recorder.start();
      await subject.recorder.pause();

      const stopped = await subject.recorder.stop();

      expect(stopped).toEqual({ ok: true, value: { uri: subject.recordingsOnDevice()[0], sizeBytes: 48_000 } });
    });

    it("can't pause or resume a recording it never started", async () => {
      const subject = await makeSubject();

      expect(await subject.recorder.pause()).toEqual({ ok: false, error: "unavailable" });
      expect(await subject.recorder.resume()).toEqual({ ok: false, error: "unavailable" });
      expect(subject.recorder.capturing()).toBe(false);
    });

    it("can't stop a recording it never started", async () => {
      const subject = await makeSubject();

      expect(await subject.recorder.stop()).toEqual({ ok: false, error: "unavailable" });
    });

    it.each([
      { which: "that recorded", before: (recorder: AudioRecorder) => recorder.start() },
      { which: "that never started", before: async () => {} },
    ])("ends the recording of an iPhone's other recorder for good when one $which stops, and keeps its file", async ({ before }) => {
      const { recorder, otherRecorder, nextRecordingHolds, systemGivesMicrophoneBack } = await makeSubject();
      nextRecordingHolds(48_000);
      await before(recorder);
      await otherRecorder.start();
      expect(otherRecorder.capturing()).toBe(true);

      await recorder.stop();

      expect(otherRecorder.capturing()).toBe(false);
      systemGivesMicrophoneBack();
      await otherRecorder.resume();
      expect(otherRecorder.capturing()).toBe(false);
      expect(await otherRecorder.stop()).toMatchObject({ ok: true, value: { sizeBytes: 48_000 } });
    });

    it("lets a paused recording go on after the phone's other recorder stops", async () => {
      const { recorder, otherRecorder } = await makeSubject();
      await otherRecorder.start();
      await otherRecorder.pause();
      await recorder.stop();

      await otherRecorder.resume();

      expect(otherRecorder.capturing()).toBe(true);
    });

    it("empties the recording the phone's other recorder is making when one clears what's left", async () => {
      const { recorder, otherRecorder, nextRecordingHolds, recordingsOnDevice } = await makeSubject();
      nextRecordingHolds(48_000);
      await otherRecorder.start();

      await recorder.clearLeftovers();

      expect(await otherRecorder.stop()).toMatchObject({ ok: true, value: { sizeBytes: 0 } });
      expect(recordingsOnDevice()).toEqual([]);
    });

    it("hands back an empty recording, and keeps no file, when what's left is cleared while it stops", async () => {
      const { recorder, otherRecorder, holdStop, nextRecordingHolds, recordingsOnDevice } = await makeSubject();
      nextRecordingHolds(48_000);
      await recorder.start();
      const stops = holdStop();
      const stopping = recorder.stop();

      await otherRecorder.clearLeftovers();
      stops();

      expect(await stopping).toMatchObject({ ok: true, value: { sizeBytes: 0 } });
      expect(recordingsOnDevice()).toEqual([]);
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
