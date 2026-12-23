import { act, renderHook } from "@testing-library/react-native";
import { standIn } from "./stand-in-date-time-picker";
import { usePhonePicker } from "./usePhonePicker.android";

// Jest runs as iOS, where the package leaves out its Android dialog.
jest.mock("@react-native-community/datetimepicker", () => jest.requireActual("./stand-in-date-time-picker").dateTimePicker);

const christmasEve = new Date("2026-12-24T18:00:00.000Z");
const newYearsEve = new Date("2026-12-31T18:00:00.000Z");

const renderPicker = async () => {
  const picked: Date[] = [];
  const { result } = await renderHook(() =>
    usePhonePicker({
      label: "New date",
      mode: "date",
      value: christmasEve,
      timeZone: "America/Chicago",
      onPick: (date) => picked.push(date),
    }),
  );
  return { picked, press: () => act(() => result.current.toggle()) };
};

describe("the phone's picker on Android", () => {
  it("opens the system's dialog on the field's value, in the zone it is read in", async () => {
    const { press } = await renderPicker();
    expect(standIn.shown()).toBeUndefined();

    await press();

    expect(standIn.shown()).toEqual({ mode: "date", value: christmasEve, timeZoneName: "America/Chicago" });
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
