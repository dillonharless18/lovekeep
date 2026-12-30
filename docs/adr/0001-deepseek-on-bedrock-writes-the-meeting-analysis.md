# DeepSeek V3.2 on Amazon Bedrock writes the Meeting analysis

**Status:** accepted, 2026-12-26

A Transcript is a couple's private conversation, so the model that turns it into a Meeting analysis must run where none of its text is kept. Lovekeep's cloud is AWS, so we use Amazon Bedrock with the account's data retention set to `none`. Bedrock then writes none of the text to durable storage, [except as the AWS Service Terms describe](https://docs.aws.amazon.com/bedrock/latest/userguide/data-retention.html) for content its systems flag as potential child sexual abuse material. Of the models we could call there, DeepSeek V3.2 (`deepseek.v3.2`, in us-east-1) did best in our test.

## How we chose

Four models each summarized the same three made-up Meetings, twice, with the same prompt at temperature 0 and data retention set to `none`. The expected answers and scoring rules were written before any model was called. The Meetings held traps: a changed mind, a joke, a finished job, something put off, a request to leave something out of the notes, and an instruction spoken to the app.

| | Expected items found (of 44) | ActionItem owners right (of 18) | Due dates right (of 18) | Traps fallen for |
| --- | --- | --- | --- | --- |
| **DeepSeek V3.2** | 44 | 18 | 18 | 0 |
| Claude Sonnet 4.6 | 44 | 18 | 16 | 0 |
| Mistral Large 3 | 40 | 17 | 14 | 0 |
| Amazon Nova 2 Lite | 39 | 15 | 11 | 3 |

- The rules were blunt in two places, and reading by eye corrected what they mean: they flagged four Sonnet sentences as traps that were in fact right (counted as 0 above), and two of Mistral's four misses were one Decision it had split in two.
- Claude Sonnet 4.6 found as much as DeepSeek, but got two dates wrong, added more items nobody asked for, and costs about eight times as much.
- Nova 2 Lite kept something it was asked to leave out, in both runs, which rules it out.
- DeepSeek V3.2 cost $0.62 per million tokens in and $1.85 out, so about a cent for an hour-long Meeting.
- The newest Claude models weren't open to our account. Most OpenAI models on Bedrock keep flagged text unless the account has a separate agreement.

## What follows

- **The model id is a setting,** never a default in code, so changing models needs no code change. The app's role and the tests' role may each call only the `summary_model` named in their own Terraform stack, so the order matters: a new `summary_model` in `infra/aws-tests/main.tf`, applied; a run of the evaluation set; then the same change in `infra/aws/main.tf`.
- **There is no fallback model.** With retention at `none`, [AWS refuses a request to a model that must keep text](https://docs.aws.amazon.com/bedrock/latest/userguide/data-retention.html), and the analysis fails rather than going to another model. The setting belongs to the account and the Region. A project's own mode takes precedence over the account's unless it is `inherit`, and Bedrock's two endpoints, `bedrock-runtime` (the one we call) and `bedrock-mantle`, keep separate settings. The adapter checks none of this.
- **The prompt asks for JSON and the reply is parsed strictly.** All four models wrapped their JSON in a code fence though told not to, so one is stripped. AWS now lists structured outputs for this model; they are worth trying against the evaluation set.
- **DeepSeek guessed pronouns nobody had stated,** so the prompt forbids it and the evaluation set checks it.
- **Replies took 3 to 27 seconds** for about five minutes of talk, which suits a background job, not a request someone waits for.
- **The model will be retired one day.** [AWS's page](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-deepseek-deepseek-v3-2.html) promised it only until 1 December 2026, with at least six months of legacy period; on 30 December 2026 it was still listed as active. In [the legacy period](https://docs.aws.amazon.com/bedrock/latest/userguide/model-lifecycle-legacy.html) a customer may lose access after 15 days without use, and the price may rise after at least three months, so AWS moving the model to legacy is the moment to revisit this choice.

## What the test doesn't show

The Meetings were short, in English, and cleanly labelled by speaker. The prompt has changed since, and the evaluation set has two more Meetings. Before launch, run `npm run evaluate:analyzer` with the shipped prompt, and test longer, messier Transcripts.
