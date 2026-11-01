// Integration tests talk to real services over the network, so they run in
// plain Node: the jest-expo preset replaces fetch with a stub.
module.exports = {
  testEnvironment: "node",
  testMatch: ["**/*.integration.test.ts"],
  transform: {
    "\\.[jt]sx?$": ["babel-jest", { presets: ["babel-preset-expo"] }],
  },
};
