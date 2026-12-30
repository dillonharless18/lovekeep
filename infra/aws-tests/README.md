# The test corner in AWS

A bucket, a queue with its dead-letter queue, and a role that can touch only those and ask one Bedrock model. The S3 and SQS adapters run their shared test suites here, against real AWS, and the Bedrock Meeting analyzer its live test.

This is its own Terraform root with its own local state, apart from `infra/aws`, so it can be created and destroyed without touching the app. Never put real recordings in it.

## Create it

**Apply only on the owner's word, after they have seen the plan.** Apply from the main checkout, after the change is merged, never from a temporary worktree: the state file would be deleted with the worktree, leaving the bucket, queues and role with nothing to manage them.

From this folder:

```sh
aws sso login --profile lovekeep-admin
terraform init
terraform plan -out tfplan
terraform apply tfplan
```

`init` downloads the AWS provider even though the lock file is here, unless `-plugin-dir` points at a copy. The state file stays on the machine that ran the apply and is git-ignored. Keep it: `terraform destroy` needs it.

## Run tests against it

The live test suites read these settings:

| Setting | Value |
| --- | --- |
| `LOVEKEEP_AWS_TEST_BUCKET` | `terraform output -raw test_bucket` |
| `LOVEKEEP_AWS_TEST_QUEUE_URL` | `terraform output -raw test_queue_url` |
| `LOVEKEEP_AWS_TEST_DEAD_LETTER_QUEUE_URL` | `terraform output -raw test_dead_letter_queue_url` |
| `LOVEKEEP_AWS_TEST_SUMMARY_MODEL` | the `summary_model` in `main.tf`, the only model the role can ask |
| `AWS_REGION` | `us-east-1` |
| `AWS_PROFILE` | `lovekeep-tests` |

**Never run the suites as the administrator.** With a wrong bucket or queue pasted in, their deletes would reach real recordings or jobs.

The queue URLs and the role ARN contain the account id, so keep them out of the repository.

For the `lovekeep-tests` profile, add this to `~/.aws/config`, with the role ARN from `terraform output -raw tests_role_arn`:

```ini
[profile lovekeep-tests]
role_arn = arn:aws:iam::<account-id>:role/lovekeep-tests
source_profile = lovekeep-admin
region = us-east-1
```

The Bedrock test and the evaluation command are paid calls, a cent or two each time, and send only the made-up Meetings in the repository. From `apps/api`:

```sh
npm run test:aws -- src/processing/bedrock-meeting-analyzer.aws.test.ts
npm run evaluate:analyzer
```

Set only the model, the region and the `lovekeep-tests` profile to run these two, and the S3 and SQS suites are skipped.

A session lasts up to an hour. Only the IAM Identity Center administrator can assume the role.

This profile limits what the tests can touch. It doesn't contain an automated runner, because whoever can use it can also use the administrator profile it is built on. So automated agents don't run these suites.

Things a suite has to allow for:

- The queues are shared, so two runs at once can take each other's messages. Run one at a time.
- Delete every message a test receives. A received message is hidden for 30 seconds, so emptying the queue afterwards misses it and it turns up in a later test.
- Release a message (`ChangeMessageVisibility` with 0, test queue only) only when the test means to receive it again. Released as clean-up after its second receive, it moves to the dead-letter queue on the next one and can stay there for up to a day.
- Empty both queues between tests, by receiving and deleting.
- Tests about expiry, retries or dead letters shouldn't wait out the 30 seconds: set a short `VisibilityTimeout` on receive, or release with 0. At the default, a dead-letter test takes about a minute.
- The role can't purge. A purge takes up to 60 seconds and can delete messages sent meanwhile; after a broken run, the administrator can purge by hand.
- A message can be received twice; the next receive moves it to the dead-letter queue.

## What it costs

Near nothing. There is no hourly charge; AWS bills S3 requests, S3 storage, SQS requests, data transferred out and the text the Bedrock model reads and writes. What could cost is a test loop left running, or large files uploaded over and over. Objects expire one day after they are written, at the following midnight UTC.

## Remove it

```sh
terraform destroy
```

This deletes the bucket with everything in it, both queues and the role.
