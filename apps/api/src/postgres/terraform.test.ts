import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { OLDEST_TLS_VERSION } from "./database";

const databaseTerraform = readFileSync(new URL("../../../../infra/aws/database.tf", import.meta.url), "utf8");

const parameterSetTo = (name: string) =>
  new RegExp(`^\\s*name\\s*=\\s*"${name}"\\n\\s*value\\s*=\\s*"(.+)"$`, "m").exec(databaseTerraform)?.[1];

it("AWS's database refuses connections without TLS, or older than the API's own oldest version", () => {
  expect(parameterSetTo("rds.force_ssl")).toBe("1");
  expect(parameterSetTo("ssl_min_protocol_version")).toBe(OLDEST_TLS_VERSION);
  expect(databaseTerraform).toMatch(/^\s*family\s*=\s*"postgres17"$/m);
  expect(databaseTerraform).toMatch(/^\s*parameter_group_name\s*=\s*aws_db_parameter_group\.main\.name$/m);
});
