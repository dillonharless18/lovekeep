import { makeBedrockMeetingAnalyzer } from "./processing/bedrock-meeting-analyzer";
import { runEvaluationCommand } from "./processing/evaluation/command";

const { ok, lines } = await runEvaluationCommand(process.env, makeBedrockMeetingAnalyzer);
for (const line of lines) (ok ? console.log : console.error)(line);
process.exitCode = ok ? 0 : 1;
