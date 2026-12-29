import { err } from "@lovekeep/shared";
import { act, screen } from "@testing-library/react-native";
import type { LovekeepApi } from "../api/ports";
import { initI18n } from "../i18n";
import { alexsPhone, bothJoined } from "../test-support/couple";
import { aSecondPassesOn, press } from "../test-support/on-screen";
import { agreeToRecordingFromHome, startRecording, STOP } from "../test-support/recording";
import { makeFakeAudioRecorder } from "./fake-audio-recorder";
import { makeFakeRecordingUploader } from "./fake-recording-uploader";

beforeAll(async () => {
  await initI18n("en");
});

const KEPT = /^A recording on this phone hasn't reached Lovekeep yet\./;
const TRY_AGAIN = "Try the upload again";

type SlotRequest = LovekeepApi["requestUploadSlot"];

const alexRecording = async () => {
  const couple = await bothJoined();
  const { api, alex, clock } = couple;
  const audioRecorder = makeFakeAudioRecorder();
  const recordingUploader = makeFakeRecordingUploader(api.receiveUpload);
  let slotRequests: SlotRequest = api.requestUploadSlot;
  await alexsPhone(couple, {
    api: { ...api, requestUploadSlot: (...asked) => slotRequests(...asked) },
    audioRecorder,
    recordingUploader,
  });
  await agreeToRecordingFromHome();
  await startRecording();
  const meeting = api.meetingInProgress("Alex");
  if (!meeting) throw new Error("Alex started a Meeting");
  const slotNumberNow = async () => {
    const loaded = await api.getMeeting(alex, meeting.id);
    return loaded.ok ? loaded.value.uploadSlotNumber : undefined;
  };
  return {
    api,
    clock,
    audioRecorder,
    recordingUploader,
    slotNumberNow,
    answerSlotRequestsWith: (answering: SlotRequest) => {
      slotRequests = answering;
    },
  };
};
type Phone = Awaited<ReturnType<typeof alexRecording>>;

const waysTheSlotMovesOn = [
  {
    way: "a slot's answer was lost",
    firstTry: async ({ api, answerSlotRequestsWith }: Phone) => {
      answerSlotRequestsWith(async (...asked) => {
        await api.requestUploadSlot(...asked);
        return err("unreachable");
      });
      await press(STOP);
      await screen.findByRole("button", { name: TRY_AGAIN });
      answerSlotRequestsWith(api.requestUploadSlot);
    },
  },
  {
    way: "the upload's own slot request landed late",
    firstTry: async ({ api, answerSlotRequestsWith }: Phone) => {
      let lands = async () => {};
      answerSlotRequestsWith(async (...asked) => {
        lands = async () => void (await api.requestUploadSlot(...asked));
        return err("unreachable");
      });
      await press(STOP);
      await screen.findByRole("button", { name: TRY_AGAIN });
      await lands();
      answerSlotRequestsWith(api.requestUploadSlot);
    },
  },
  {
    way: "the confirm was refused without a subscription, which is back",
    firstTry: async ({ api, clock, recordingUploader }: Phone) => {
      const audioGoes = recordingUploader.holdPuts();
      await press(STOP);
      api.holdPastMeeting("Alex", clock.now());
      api.setSubscribed("Alex", false);
      await act(async () => audioGoes());
      await screen.findByText("Lovekeep has already used your free meeting. It can take this one once you subscribe.");
      api.setSubscribed("Alex", true);
    },
  },
];

const stepsThatFail = [
  { step: "the look at the Meeting", fails: ({ api }: Phone) => api.setUnreachable(new Set(["getMeeting"])) },
  {
    step: "the next slot request",
    fails: ({ api, answerSlotRequestsWith }: Phone) => {
      let asked = 0;
      answerSlotRequestsWith((...request) => {
        asked += 1;
        return asked === 1 ? api.requestUploadSlot(...request) : Promise.resolve(err("unreachable"));
      });
    },
  },
  { step: "sending the audio", fails: ({ recordingUploader }: Phone) => recordingUploader.setReachable(false) },
  { step: "the confirm", fails: ({ api }: Phone) => api.setUnreachable(new Set(["confirmUpload"])) },
];

const orders = waysTheSlotMovesOn.flatMap((moves) => stepsThatFail.map((failing) => ({ ...moves, ...failing })));

it.each(orders)("keeps the recording when $way, you leave during the next try and $step fails, then sends it from home", async (order) => {
  const phone = await alexRecording();
  const { api, clock, audioRecorder, recordingUploader, slotNumberNow, answerSlotRequestsWith } = phone;
  const slotTheRecordingWasGiven = await slotNumberNow();
  await order.firstTry(phone);
  expect(await slotNumberNow()).toBeGreaterThan(slotTheRecordingWasGiven ?? Infinity);

  order.fails(phone);
  const slotAnswered = api.holdNextRequest("requestUploadSlot");
  await press(TRY_AGAIN);
  await press("Back to home");
  aSecondPassesOn(clock);
  await press("Go home");
  await act(async () => slotAnswered());

  expect(await screen.findByText(KEPT)).toBeOnTheScreen();
  expect(audioRecorder.recordingsOnDevice()).toHaveLength(1);

  api.setUnreachable(false);
  recordingUploader.setReachable(true);
  answerSlotRequestsWith(api.requestUploadSlot);
  await press("Send or discard the recording");
  await press(TRY_AGAIN);
  expect(await screen.findByText("Meeting status: uploaded. Lovekeep has your recording.")).toBeOnTheScreen();
  expect(audioRecorder.recordingsOnDevice()).toEqual([]);
});
