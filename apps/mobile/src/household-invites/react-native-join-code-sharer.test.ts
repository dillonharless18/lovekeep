import { err, ok } from "@lovekeep/shared";
import { makeReactNativeJoinCodeSharer } from "./react-native-join-code-sharer";

const MESSAGE = "Join me on Lovekeep with 7KQ2M-X9D4T.";

it("opens the phone's share sheet on the message", async () => {
  let opened: unknown;
  const sharer = makeReactNativeJoinCodeSharer({
    share: async (content) => {
      opened = content;
    },
  });

  expect(await sharer.share(MESSAGE)).toEqual(ok(undefined));
  expect(opened).toEqual({ message: MESSAGE });
});

it("says so when the phone can't open its share sheet", async () => {
  const sharer = makeReactNativeJoinCodeSharer({ share: () => Promise.reject(new Error("no share sheet")) });

  expect(await sharer.share(MESSAGE)).toEqual(err("share-failed"));
});

it("doesn't count closing the share sheet without sending as a failure", async () => {
  const sharer = makeReactNativeJoinCodeSharer({ share: async () => ({ action: "dismissedAction" }) });

  expect(await sharer.share(MESSAGE)).toEqual(ok(undefined));
});
