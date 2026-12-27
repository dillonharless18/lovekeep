import { fireEvent, screen } from "@testing-library/react-native";
import { useState } from "react";
import type { AudioRecorder } from "../recording/ports";
import { press } from "./on-screen";

export const STOP = "Stop and upload";
export const STILL_STARTING =
  "Your phone is still getting the microphone ready. If this message stays, close Lovekeep and open it again.";

export const everyoneAgrees = async () => {
  for (const name of ["Alex", "Sam"]) {
    await fireEvent.press(await screen.findByRole("checkbox", { name: `${name} is OK recording this meeting` }));
  }
  await press("We're OK recording");
};

export const agreeToRecordingFromHome = async () => {
  await press("Start a meeting now");
  await everyoneAgrees();
};

export const startRecording = async () => {
  await press("Start recording");
  await screen.findByRole("button", { name: STOP });
};

export const startRecordingFromHome = async () => {
  await agreeToRecordingFromHome();
  await startRecording();
};

export const oneRecorderPerScreen = (...recorders: readonly AudioRecorder[]) => {
  const unused = [...recorders];
  const useAudioRecorder = () => {
    const [recorder] = useState(() => unused.shift());
    if (!recorder) throw new Error(`Only ${recorders.length} Record screens were expected`);
    return recorder;
  };
  return useAudioRecorder;
};
