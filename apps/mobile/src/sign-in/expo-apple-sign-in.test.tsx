import { err, ok } from "@lovekeep/shared";
import { render, screen } from "@testing-library/react-native";
import { ThemeProvider } from "../ui/ThemeProvider";
import { expoAppleSignIn } from "./expo-apple-sign-in";
import type * as InMemorySignInModules from "./in-memory-sign-in-modules";

jest.mock("expo-apple-authentication", () => jest.requireActual("./in-memory-sign-in-modules").apple);

const { apple, standIn } = jest.requireActual<typeof InMemorySignInModules>("./in-memory-sign-in-modules");

const signsInAs = (identityToken: string | null, fullName: { readonly givenName: string | null } | null) =>
  standIn.appleAnswers({ resolves: { identityToken, fullName } });

describe("expoAppleSignIn, over a stand-in for Apple's native module, which Jest can't load", () => {
  it("hands over Apple's identity token with the given name", async () => {
    signsInAs("apple-token", { givenName: "Alex" });

    expect(await expoAppleSignIn.signIn()).toEqual(ok({ identityToken: "apple-token", givenName: "Alex" }));
  });

  it.each([
    ["no name at all", null],
    ["a name without a given name", { givenName: null }],
  ])("leaves the given name out when Apple shares %s", async (_, fullName) => {
    signsInAs("apple-token", fullName);

    expect(await expoAppleSignIn.signIn()).toEqual(ok({ identityToken: "apple-token" }));
  });

  it("fails when Apple signs in without an identity token", async () => {
    signsInAs(null, { givenName: "Alex" });

    expect(await expoAppleSignIn.signIn()).toEqual(err("failed"));
  });

  it.each([
    ["ERR_REQUEST_CANCELED", "cancelled"],
    ["ERR_REQUEST_FAILED", "failed"],
  ] as const)("reads a rejection coded %s as %s", async (code, error) => {
    standIn.appleAnswers({ rejectsWithCode: code });

    expect(await expoAppleSignIn.signIn()).toEqual(err(error));
  });

  it.each([
    ["light", "BLACK"],
    ["dark", "WHITE"],
  ] as const)("shows Apple's %s-theme button in %s", async (scheme, style) => {
    const { Button } = expoAppleSignIn;
    await render(
      <ThemeProvider scheme={scheme}>
        <Button onPress={() => {}} />
      </ThemeProvider>,
    );

    expect(screen.getByTestId("apple-sign-in-button")).toHaveProp(
      "buttonStyle",
      apple.AppleAuthenticationButtonStyle[style],
    );
  });
});
