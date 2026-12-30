import { makeBedrockMeetingAnalyzer } from "./processing/bedrock-meeting-analyzer";
import { runEvaluationCommand } from "./processing/evaluation/command";

const run = await runEvaluationCommand(process.env, makeBedrockMeetingAnalyzer);
if (run.kind === "refused") console.error(run.reason);
else for (const line of run.lines) console.log(line);
process.exitCode = run.kind === "scored" && run.isComplete ? 0 : 1;
