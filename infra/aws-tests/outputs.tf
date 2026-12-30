output "test_bucket" {
  value = aws_s3_bucket.tests.bucket
}

output "test_queue_url" {
  value = aws_sqs_queue.work.url
}

output "test_dead_letter_queue_url" {
  value = aws_sqs_queue.work_dead_letters.url
}

output "tests_role_arn" {
  value = aws_iam_role.tests.arn
}
