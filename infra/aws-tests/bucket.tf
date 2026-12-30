resource "aws_s3_bucket" "tests" {
  bucket_prefix = "lk-tests-"
  force_destroy = true
}

resource "aws_s3_bucket_public_access_block" "tests" {
  bucket = aws_s3_bucket.tests.id

  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_lifecycle_configuration" "tests" {
  bucket = aws_s3_bucket.tests.id

  rule {
    id     = "expire-after-a-day"
    status = "Enabled"

    filter {}

    expiration {
      days = 1
    }

    abort_incomplete_multipart_upload {
      days_after_initiation = 1
    }
  }
}

data "aws_iam_policy_document" "tests_https_only" {
  statement {
    effect    = "Deny"
    actions   = ["s3:*"]
    resources = [aws_s3_bucket.tests.arn, "${aws_s3_bucket.tests.arn}/*"]

    principals {
      type        = "*"
      identifiers = ["*"]
    }

    condition {
      test     = "Bool"
      variable = "aws:SecureTransport"
      values   = ["false"]
    }
  }
}

resource "aws_s3_bucket_policy" "tests" {
  bucket = aws_s3_bucket.tests.id
  policy = data.aws_iam_policy_document.tests_https_only.json

  depends_on = [aws_s3_bucket_public_access_block.tests]
}
