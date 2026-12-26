import { err, ok } from "@lovekeep/shared";
import { render, screen } from "@testing-library/react-native";
import { ThemeProvider } from "../ui/ThemeProvider";
import type * as InMemorySignInModules from "./in-memory-sign-in-modules";
import { makeNativeGoogleSignIn } from "./native-google-sign-in";

jest.mock("@react-native-google-signin/google-signin", () => jest.requireActual("./in-memory-sign-in-modules").google);

const { google, standIn } = jest.requireActual<typeof InMemorySignInModules>("./in-memory-sign-in-modules");

const signIn = () => makeNativeGoogleSignIn({ iosClientId: "lovekeep-ios-client" }).signIn();

const signsInAs = (idToken: string | null, givenName: string | null) =>
  standIn.googleAnswers({ resolves: { type: "success", data: { idToken, user: { givenName } } } });

describe("makeNativeGoogleSignIn, over a stand-in for Google's native module, which Jest can't load", () => {
  it("hands over Google's ID token with the given name", async () => {
    signsInAs("google-token", "Sam");

    expect(await signIn()).toEqual(ok({ identityToken: "google-token", givenName: "Sam" }));
  });

  it("leaves the given name out when Google has none", async () => {
    signsInAs("google-token", null);

    expect(await signIn()).toEqual(ok({ identityToken: "google-token" }));
  });

  it("fails when Google signs in without an ID token", async () => {
    signsInAs(null, "Sam");

    expect(await signIn()).toEqual(err("failed"));
  });

  it("is cancelled when the person backs out of Google's sheet", async () => {
    standIn.googleAnswers({ resolves: { type: "cancelled", data: null } });

    expect(await signIn()).toEqual(err("cancelled"));
  });

  it.each([
    ["SIGN_IN_CANCELLED", "cancelled"],
    ["NETWORK_ERROR", "failed"],
  ] as const)("reads a rejection coded %s as %s", async (code, error) => {
    standIn.googleAnswers({ rejectsWithCode: code });

    expect(await signIn()).toEqual(err(error));
  });

  it.each([
    ["light", "Dark"],
    ["dark", "Light"],
  ] as const)("shows Google's %s-theme button in its %s colour", async (scheme, colour) => {
    const { Button } = makeNativeGoogleSignIn({ iosClientId: "lovekeep-ios-client" });
    await render(
      <ThemeProvider scheme={scheme}>
        <Button onPress={() => {}} />
      </ThemeProvider>,
    );

    expect(screen.getByTestId("google-sign-in-button")).toHaveProp("color", google.GoogleSigninButton.Color[colour]);
  });
});
