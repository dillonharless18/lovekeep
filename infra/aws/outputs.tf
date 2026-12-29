output "api_address" {
  value = aws_apigatewayv2_stage.live.invoke_url
}

output "server_image_repository" {
  value = aws_ecr_repository.server.repository_url
}

output "work_queue" {
  value = aws_sqs_queue.work.url
}
