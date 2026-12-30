# The test corner in AWS

A bucket, a queue with its dead-letter queue, and a role that can touch only those. The S3 and SQS adapters run their shared test suites here, against real AWS.

This is its own Terraform root with its own local state, apart from `infra/aws`, so it can be created and destroyed without touching the app. Never put real recordings in it.

## Create it

**Apply only on the owner's word, after they have seen the plan.** From this folder, signed in to the `lovekeep-admin` profile:

```sh
terraform init
terraform plan -out tfplan
terraform apply tfplan
```

The state file stays on the machine that ran the apply and is git-ignored. Keep it: `terraform destroy` needs it.

## Run tests against it

The live test suites read these settings:

| Setting | Value |
| --- | --- |
| `LOVEKEEP_AWS_TEST_BUCKET` | `terraform output -raw test_bucket` |
| `LOVEKEEP_AWS_TEST_QUEUE_URL` | `terraform output -raw test_queue_url` |
| `LOVEKEEP_AWS_TEST_DEAD_LETTER_QUEUE_URL` | `terraform output -raw test_dead_letter_queue_url` |
| `AWS_REGION` | `us-east-1` |

The queue URLs and the role ARN contain the account id, so keep them out of the repository.

To run as the test role, add a profile to `~/.aws/config`, with the role ARN from `terraform output -raw tests_role_arn`:

```ini
[profile lovekeep-tests]
role_arn = arn:aws:iam::<account-id>:role/lovekeep-tests
source_profile = lovekeep-admin
region = us-east-1
```

Then set `AWS_PROFILE=lovekeep-tests`. A session lasts up to an hour.

Things a suite has to allow for:

- The queues are shared, so two runs at once can take each other's messages. Run one at a time.
- A purge takes up to 60 seconds, can delete messages sent meanwhile, and is allowed once every 60 seconds. Between tests, receive and delete what is left instead.
- A message can be received twice; the next receive moves it to the dead-letter queue.

## What it costs

Near nothing. There is no hourly charge; AWS bills S3 requests, S3 storage, SQS requests and data transferred out. What could cost is a test loop left running, or large files uploaded over and over. Objects expire one day after they are written, at the following midnight UTC.

## Remove it

```sh
terraform destroy
```

This deletes the bucket with everything in it, both queues and the role.
