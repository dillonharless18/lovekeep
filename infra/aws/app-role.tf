data "aws_iam_policy_document" "app_trust" {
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

resource "aws_iam_role" "app" {
  name                 = "lovekeep-dev"
  assume_role_policy   = data.aws_iam_policy_document.app_trust.json
  max_session_duration = 3600
}

data "aws_iam_policy_document" "app" {
  statement {
    sid       = "FindRecordings"
    actions   = ["s3:ListBucket"]
    resources = [aws_s3_bucket.recordings.arn]
  }

  statement {
    sid       = "StoreAndDeleteRecordings"
    actions   = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"]
    resources = ["${aws_s3_bucket.recordings.arn}/*"]
  }

  # An account opted out of AI training must name its own bucket for the output:
  # https://docs.aws.amazon.com/transcribe/latest/dg/opt-out.html
  statement {
    sid       = "TranscribeIntoOurBucketOnly"
    actions   = ["transcribe:StartTranscriptionJob"]
    resources = ["*"]

    condition {
      test     = "StringEquals"
      variable = "transcribe:OutputBucketName"
      values   = [aws_s3_bucket.recordings.bucket]
    }
  }

  statement {
    sid       = "FollowAndDeleteOurTranscriptions"
    actions   = ["transcribe:GetTranscriptionJob", "transcribe:DeleteTranscriptionJob"]
    resources = ["arn:aws:transcribe:us-east-1:${local.account_id}:transcription-job/lovekeep-*"]
  }

  statement {
    sid       = "SummarizeWithOneModel"
    actions   = ["bedrock:InvokeModel"]
    resources = ["arn:aws:bedrock:us-east-1::foundation-model/${local.summary_model}"]
  }
}

resource "aws_iam_role_policy" "app" {
  name   = "lovekeep-dev"
  role   = aws_iam_role.app.id
  policy = data.aws_iam_policy_document.app.json
}
