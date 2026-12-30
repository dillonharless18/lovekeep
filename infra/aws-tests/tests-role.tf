data "aws_iam_policy_document" "tests_trust" {
  statement {
    actions = ["sts:AssumeRole"]

    principals {
      type        = "AWS"
      identifiers = ["arn:aws:iam::${local.account_id}:root"]
    }

    condition {
      test     = "ArnLike"
      variable = "aws:PrincipalArn"
      values   = ["arn:aws:iam::${local.account_id}:role/aws-reserved/sso.amazonaws.com/AWSReservedSSO_AdministratorAccess_*"]
    }
  }
}

resource "aws_iam_role" "tests" {
  name                 = "lovekeep-tests"
  assume_role_policy   = data.aws_iam_policy_document.tests_trust.json
  max_session_duration = 3600
}

data "aws_iam_policy_document" "tests" {
  statement {
    sid       = "FindTestAudio"
    actions   = ["s3:ListBucket"]
    resources = [aws_s3_bucket.tests.arn]
  }

  statement {
    sid       = "StoreAndDeleteTestAudio"
    actions   = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"]
    resources = ["${aws_s3_bucket.tests.arn}/*"]
  }

  statement {
    sid       = "QueueAndRunTestJobs"
    actions   = ["sqs:SendMessage", "sqs:ChangeMessageVisibility"]
    resources = [aws_sqs_queue.work.arn]
  }

  statement {
    sid       = "ReadAndEmptyTestQueues"
    actions   = ["sqs:ReceiveMessage", "sqs:DeleteMessage", "sqs:GetQueueAttributes"]
    resources = [aws_sqs_queue.work.arn, aws_sqs_queue.work_dead_letters.arn]
  }

  # An account opted out of AI training must name its own bucket for the output:
  # https://docs.aws.amazon.com/transcribe/latest/dg/opt-out.html
  statement {
    sid       = "TranscribeIntoTheTestBucketOnly"
    actions   = ["transcribe:StartTranscriptionJob"]
    resources = ["*"]

    condition {
      test     = "StringEquals"
      variable = "transcribe:OutputBucketName"
      values   = [aws_s3_bucket.tests.bucket]
    }
  }

  statement {
    sid       = "FollowAndDeleteTestTranscriptions"
    actions   = ["transcribe:GetTranscriptionJob", "transcribe:DeleteTranscriptionJob"]
    resources = ["arn:aws:transcribe:us-east-1:${local.account_id}:transcription-job/lovekeep-test-*"]
  }
}

resource "aws_iam_role_policy" "tests" {
  name   = "lovekeep-tests"
  role   = aws_iam_role.tests.id
  policy = data.aws_iam_policy_document.tests.json
}
