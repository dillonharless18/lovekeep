import { useEffect, useState } from "react";

type Upload = {
  readonly url: string;
  readonly method: string;
  readonly headers: Record<string, string>;
  readonly sizeBytes: number;
};

const sizesByUri = new Map<string, number>();
const uploads: Upload[] = [];
let microphoneGranted = true;
let uploadAnswer: number | Error = 201;
let recordingMode = false;
let backgroundRecordingMode = false;
let nextRecordingBytes = 0;
let recordingsMade = 0;
let permissionFailure: Error | undefined;
let stopFailure: Error | undefined;
let prepareFailure: Error | undefined;
let metering: number | undefined;
let meteringEnabled = false;
let statusFailure: Error | undefined;
let audioModeHeld: Promise<void> | undefined;
let stopsHeld: Promise<void> | undefined;

const CACHE = "file:///cache/";
const URI_BEFORE_RECORDING = `${CACHE}ExpoAudio/not-yet-recorded.m4a`;

class Directory {
  readonly uri: string;

  constructor(parent: { readonly uri: string }, name: string) {
    this.uri = `${parent.uri}${name}/`;
  }

  private files() {
    return [...sizesByUri.keys()].filter((uri) => uri.startsWith(this.uri));
  }

  get exists() {
    return this.files().length > 0;
  }

  delete() {
    if (!this.exists) throw new Error(`${this.uri} doesn't exist`);
    for (const uri of this.files()) sizesByUri.delete(uri);
  }
}

class File {
  readonly uri: string;

  constructor(uri: string) {
    this.uri = uri;
  }

  get exists() {
    return sizesByUri.has(this.uri);
  }

  get size() {
    return sizesByUri.get(this.uri) ?? 0;
  }

  delete() {
    if (!sizesByUri.delete(this.uri)) throw new Error(`${this.uri} doesn't exist`);
  }
}

class UploadTask {
  constructor(
    private readonly file: File,
    private readonly url: string,
    private readonly options: { readonly httpMethod: string; readonly headers: Record<string, string> },
  ) {}

  async uploadAsync() {
    if (uploadAnswer instanceof Error) throw uploadAnswer;
    if (!this.file.exists) throw new Error(`${this.file.uri} can't be read`);
    uploads.push({ url: this.url, method: this.options.httpMethod, headers: this.options.headers, sizeBytes: this.file.size });
    return { status: uploadAnswer, body: "", headers: {} };
  }

  release() {}
}

const makeRecorder = () => {
  let recording: "not-begun" | "begun" | "finished" = "not-begun";
  let released = false;
  let pausedBySystem = false;
  const recorder = {
    uri: URI_BEFORE_RECORDING,
    isRecording: false,
    prepareToRecordAsync: async () => {
      if (prepareFailure) throw prepareFailure;
      if (!recordingMode) throw new Error("iOS refuses to record outside a recording audio mode");
      recording = "not-begun";
    },
    getStatus: () => {
      if (statusFailure) throw statusFailure;
      return { isRecording: recorder.isRecording, metering: meteringEnabled ? metering : undefined };
    },
    record: () => {
      if (recording === "finished") return;
      if (recording === "not-begun") {
        recording = "begun";
        recordingsMade += 1;
        recorder.uri = `${CACHE}ExpoAudio/recording-${recordingsMade}.m4a`;
        sizesByUri.set(recorder.uri, 0);
      }
      recorder.isRecording = true;
      pausedBySystem = false;
    },
    pause: () => {
      pausedBySystem = false;
      recorder.isRecording = false;
    },
    stop: async () => {
      if (stopFailure) throw stopFailure;
      await stopsHeld;
      finish();
    },
    finishIfRecording: () => {
      if (recorder.isRecording) finish();
    },
    release: () => {
      recorder.finishIfRecording();
      released = true;
    },
    pauseForSystem: () => {
      pausedBySystem ||= recorder.isRecording;
      recorder.isRecording = false;
    },
    resumeAfterSystem: () => {
      recorder.isRecording ||= pausedBySystem;
      pausedBySystem = false;
    },
  };
  const finish = () => {
    if (recording !== "begun") return;
    recording = "finished";
    recorder.isRecording = false;
    pausedBySystem = false;
    if (sizesByUri.has(recorder.uri)) sizesByUri.set(recorder.uri, nextRecordingBytes);
  };
  const untilReleased = new Proxy(recorder, {
    get: (target, property) => {
      if (released) throw new Error("The recorder has already been released");
      return Reflect.get(target, property);
    },
  });
  return { ...recorder, untilReleased, isRecording: () => recorder.isRecording };
};

let recorders: readonly ReturnType<typeof makeRecorder>[] = [];

export const fileSystem = { Directory, File, Paths: { cache: { uri: CACHE } }, UploadTask, UploadType: { BINARY_CONTENT: 0, MULTIPART: 1 } };

export const audio = {
  AudioQuality: { MEDIUM: 64 },
  IOSOutputFormat: { MPEG4AAC: "aac " },
  requestRecordingPermissionsAsync: async () => {
    if (permissionFailure) throw permissionFailure;
    return { granted: microphoneGranted };
  },
  setAudioModeAsync: async (mode: {
    readonly allowsRecording?: boolean;
    readonly allowsBackgroundRecording?: boolean;
  }) => {
    await audioModeHeld;
    recordingMode = mode.allowsRecording ?? recordingMode;
    if (!recordingMode) recorders.forEach((recorder) => recorder.finishIfRecording());
    backgroundRecordingMode = mode.allowsBackgroundRecording ?? backgroundRecordingMode;
  },
  useAudioRecorder: (options: { readonly isMeteringEnabled?: boolean }) => {
    meteringEnabled = options.isMeteringEnabled ?? false;
    const [recorder] = useState(() => {
      const made = makeRecorder();
      recorders = [...recorders, made];
      return made;
    });
    useEffect(
      () => () => {
        void Promise.resolve().then(recorder.release);
      },
      [recorder],
    );
    return recorder.untilReleased;
  },
};

export const standIn = {
  reset: () => {
    sizesByUri.clear();
    uploads.length = 0;
    microphoneGranted = true;
    uploadAnswer = 201;
    recordingMode = false;
    backgroundRecordingMode = false;
    nextRecordingBytes = 0;
    recorders = [];
    permissionFailure = undefined;
    stopFailure = undefined;
    prepareFailure = undefined;
    metering = undefined;
    meteringEnabled = false;
    statusFailure = undefined;
    audioModeHeld = undefined;
    stopsHeld = undefined;
  },
  holdStops: () => {
    let release = () => {};
    stopsHeld = new Promise<void>((released) => (release = released));
    return () => {
      stopsHeld = undefined;
      release();
    };
  },
  holdAudioModeChanges: () => {
    let release = () => {};
    audioModeHeld = new Promise<void>((released) => (release = released));
    return () => {
      audioModeHeld = undefined;
      release();
    };
  },
  pauseForSystem: () => {
    recorders.forEach((recorder) => recorder.pauseForSystem());
  },
  resumeAfterSystem: () => {
    recorders.forEach((recorder) => recorder.resumeAfterSystem());
  },
  goToBackground: () => {
    if (!backgroundRecordingMode) standIn.pauseForSystem();
  },
  recordsInBackground: () => backgroundRecordingMode,
  failPreparing: () => {
    prepareFailure = new Error("The recorder couldn't prepare");
  },
  failPermissionRequests: () => {
    permissionFailure = new Error("The permission request failed");
  },
  failStops: () => {
    stopFailure = new Error("The recorder couldn't stop");
  },
  putFile: (uri: string, sizeBytes: number) => sizesByUri.set(uri, sizeBytes),
  filesOnDevice: () => [...sizesByUri.keys()],
  denyMicrophone: () => {
    microphoneGranted = false;
  },
  failStatusReads: () => {
    statusFailure = new Error("The recorder couldn't read its status");
  },
  meterAt: (decibels: number) => {
    metering = decibels;
  },
  recordBytes: (sizeBytes: number) => {
    nextRecordingBytes = sizeBytes;
  },
  answerUploadsWith: (answer: number | Error) => {
    uploadAnswer = answer;
  },
  isRecording: () => recorders.some((recorder) => recorder.isRecording()),
  inRecordingMode: () => recordingMode,
  uploads: () => [...uploads],
};
