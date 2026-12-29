locals {
  caller_address_header = "lovekeep-caller-address"
}

resource "aws_apigatewayv2_api" "front_door" {
  name          = "lovekeep"
  protocol_type = "HTTP"
}

resource "aws_apigatewayv2_vpc_link" "front_door" {
  name               = "lovekeep"
  subnet_ids         = [for subnet in aws_subnet.private : subnet.id]
  security_group_ids = [aws_security_group.front_door.id]
}

resource "aws_apigatewayv2_integration" "server" {
  api_id             = aws_apigatewayv2_api.front_door.id
  integration_type   = "HTTP_PROXY"
  integration_method = "ANY"
  connection_type    = "VPC_LINK"
  connection_id      = aws_apigatewayv2_vpc_link.front_door.id
  integration_uri    = aws_service_discovery_service.server.arn

  # A caller can send its own X-Forwarded-For, and that header is reserved here, so the address
  # API Gateway saw goes in a header only it can set:
  # https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-parameter-mapping.html#http-api-mapping-reserved-headers
  request_parameters = {
    "overwrite:header.${local.caller_address_header}" = "$context.identity.sourceIp"
  }
}

resource "aws_apigatewayv2_route" "everything" {
  api_id    = aws_apigatewayv2_api.front_door.id
  route_key = "$default"
  target    = "integrations/${aws_apigatewayv2_integration.server.id}"
}

resource "aws_cloudwatch_log_group" "front_door" {
  name              = "/lovekeep/front-door"
  retention_in_days = 30
}

resource "aws_apigatewayv2_stage" "live" {
  api_id      = aws_apigatewayv2_api.front_door.id
  name        = "$default"
  auto_deploy = true

  default_route_settings {
    throttling_rate_limit  = 25
    throttling_burst_limit = 50
  }

  access_log_settings {
    destination_arn = aws_cloudwatch_log_group.front_door.arn
    format = jsonencode({
      request  = "$context.requestId"
      caller   = "$context.identity.sourceIp"
      time     = "$context.requestTime"
      method   = "$context.httpMethod"
      route    = "$context.path"
      status   = "$context.status"
      ms       = "$context.responseLatency"
      upstream = "$context.integrationErrorMessage"
    })
  }
}
