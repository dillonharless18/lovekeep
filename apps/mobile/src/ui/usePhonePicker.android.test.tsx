import { act, renderHook } from "@testing-library/react-native";
import { standIn } from "./stand-in-date-time-picker";
import type { PhonePickerRequest } from "./phone-picker";
import { usePhonePicker } from "./usePhonePicker.android";

// Jest runs as iOS, where the package leaves out its Android dialog.
jest.mock("@react-native-community/datetimepicker", () => jest.requireActual("./stand-in-date-time-picker").dateTimePicker);

const christmasEve = new Date("2026-12-24T18:00:00.000Z");
const newYearsEve = new Date("2026-12-31T18:00:00.000Z");

const renderPicker = async (request: Partial<PhonePickerRequest> = {}) => {
  const picked: Date[] = [];
  const { result } = await renderHook(() =>
    usePhonePicker({
      label: "New date",
      mode: "date",
      value: christmasEve,
      timeZone: "America/Chicago",
      onPick: (date) => picked.push(date),
      ...request,
    }),
  );
  return { picked, press: () => act(() => result.current.toggle()) };
};

beforeEach(() => standIn.reset());

describe("the phone's picker on Android", () => {
  it("opens the system's dialog on the field's value, in the zone it is read in", async () => {
    const { press } = await renderPicker();
    expect(standIn.shown()).toBeUndefined();

    await press();

    expect(standIn.shown()).toEqual({ mode: "date", value: christmasEve, timeZoneName: "America/Chicago" });
  });

  it("opens the system's time dialog, and answers with the time picked", async () => {
    const sevenPm = new Date("2026-01-01T19:00:00.000Z");
    const halfPastSeven = new Date("2026-01-01T19:30:00.000Z");
    const { picked, press } = await renderPicker({ label: "Time", mode: "time", value: sevenPm, timeZone: "UTC" });

    await press();
    expect(standIn.shown()).toEqual({ mode: "time", value: sevenPm, timeZoneName: "UTC" });
    standIn.pressOk(halfPastSeven);

    expect(picked).toEqual([halfPastSeven]);
  });

  it("answers with what was picked on OK", async () => {
    const { picked, press } = await renderPicker();

    await press();
    standIn.pressOk(newYearsEve);

    expect(picked).toEqual([newYearsEve]);
  });

  it("changes nothing on Cancel", async () => {
    const { picked, press } = await renderPicker();

    await press();
    standIn.pressCancel();

    expect(picked).toEqual([]);
  });
});
