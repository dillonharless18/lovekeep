resource "aws_sqs_queue" "work_dead_letters" {
  name                      = "lovekeep-work-dead-letters-tests"
  message_retention_seconds = 86400
  receive_wait_time_seconds = 2
  sqs_managed_sse_enabled   = true
}

resource "aws_sqs_queue" "work" {
  name                       = "lovekeep-work-tests"
  visibility_timeout_seconds = 30
  message_retention_seconds  = 3600
  receive_wait_time_seconds  = 2
  sqs_managed_sse_enabled    = true

  redrive_policy = jsonencode({
    deadLetterTargetArn = aws_sqs_queue.work_dead_letters.arn
    maxReceiveCount     = 2
  })
}

resource "aws_sqs_queue_redrive_allow_policy" "work_dead_letters" {
  queue_url = aws_sqs_queue.work_dead_letters.id

  redrive_allow_policy = jsonencode({
    redrivePermission = "byQueue"
    sourceQueueArns   = [aws_sqs_queue.work.arn]
  })
}

locals {
  test_queues = {
    work              = aws_sqs_queue.work
    work_dead_letters = aws_sqs_queue.work_dead_letters
  }
}

data "aws_iam_policy_document" "queue_https_only" {
  for_each = local.test_queues

  statement {
    effect    = "Deny"
    actions   = ["sqs:*"]
    resources = [each.value.arn]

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

resource "aws_sqs_queue_policy" "https_only" {
  for_each = local.test_queues

  queue_url = each.value.id
  policy    = data.aws_iam_policy_document.queue_https_only[each.key].json
}
