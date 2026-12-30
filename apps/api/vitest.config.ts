import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    teardownTimeout: 120_000,
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          include: ["src/**/*.test.ts"],
          exclude: ["src/**/*.integration.test.ts", "src/**/*.service.test.ts", "src/**/*.aws.test.ts"],
        },
      },
      {
        extends: true,
        test: {
          name: "aws",
          include: ["src/**/*.aws.test.ts"],
          hookTimeout: 60_000,
          testTimeout: 60_000,
        },
      },
      {
        extends: true,
        test: {
          name: "services",
          include: ["src/**/*.service.test.ts"],
          testTimeout: 60_000,
        },
      },
      {
        extends: true,
        test: {
          name: "integration",
          include: ["src/**/*.integration.test.ts"],
          globalSetup: ["src/testing/postgres-server.ts", "src/testing/azurite-server.ts"],
          hookTimeout: 120_000,
          testTimeout: 60_000,
        },
      },
    ],
  },
});
