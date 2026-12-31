resource "aws_ecr_repository" "server" {
  name                 = "lovekeep-server"
  image_tag_mutability = "IMMUTABLE"

  image_scanning_configuration {
    scan_on_push = true
  }
}

resource "aws_ecr_lifecycle_policy" "server" {
  repository = aws_ecr_repository.server.name

  policy = jsonencode({
    rules = [{
      rulePriority = 1
      description  = "Keep the last 10 images"
      selection    = { tagStatus = "any", countType = "imageCountMoreThan", countNumber = 10 }
      action       = { type = "expire" }
    }]
  })
}

resource "aws_cloudwatch_log_group" "server" {
  name              = "/lovekeep/server"
  retention_in_days = 30
}

locals {
  database_app_user      = "lovekeep_app"
  database_ca_file       = "/etc/lovekeep/rds-ca.pem"
  shutdown_drain_seconds = 30

  generated_secrets = {
    "database-app-password" = "Password of the database role the server signs in as. Made by AWS, never in Terraform's state."
    "hashing-key"           = "Key for Lovekeep's keyed hashes: the invite ledger and the request limits. Made by AWS, never in Terraform's state."
  }
}

resource "aws_secretsmanager_secret" "expo_access_token" {
  name        = "lovekeep/expo-access-token"
  description = "Expo access token for push notices. Its value is set by hand, never by Terraform."
}

ephemeral "aws_secretsmanager_random_password" "generated" {
  for_each = local.generated_secrets

  password_length     = 48
  exclude_punctuation = true
}

resource "aws_secretsmanager_secret" "generated" {
  for_each = local.generated_secrets

  name        = "lovekeep/${each.key}"
  description = each.value
}

resource "aws_secretsmanager_secret_version" "generated" {
  for_each = local.generated_secrets

  secret_id                = aws_secretsmanager_secret.generated[each.key].id
  secret_string_wo         = ephemeral.aws_secretsmanager_random_password.generated[each.key].random_password
  secret_string_wo_version = 1
}

data "aws_iam_policy_document" "ecs_tasks_trust" {
  statement {
    actions = ["sts:AssumeRole"]

    principals {
      type        = "Service"
      identifiers = ["ecs-tasks.amazonaws.com"]
    }

    condition {
      test     = "StringEquals"
      variable = "aws:SourceAccount"
      values   = [local.account_id]
    }
  }
}

resource "aws_iam_role" "server_start" {
  name               = "lovekeep-server-start"
  description        = "What ECS needs to start the server: pull its image, write its logs, read its secrets"
  assume_role_policy = data.aws_iam_policy_document.ecs_tasks_trust.json
}

resource "aws_iam_role_policy_attachment" "server_start" {
  role       = aws_iam_role.server_start.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy"
}

data "aws_iam_policy_document" "server_secrets" {
  statement {
    sid     = "ReadTheServersSecrets"
    actions = ["secretsmanager:GetSecretValue"]
    resources = concat(
      [aws_secretsmanager_secret.expo_access_token.arn],
      [for secret in aws_secretsmanager_secret.generated : secret.arn],
    )
  }
}

resource "aws_iam_role_policy" "server_secrets" {
  name   = "secrets"
  role   = aws_iam_role.server_start.id
  policy = data.aws_iam_policy_document.server_secrets.json
}

resource "aws_iam_role" "server" {
  name               = "lovekeep-server"
  description        = "What the running server may do in AWS"
  assume_role_policy = data.aws_iam_policy_document.ecs_tasks_trust.json
}

resource "aws_iam_role_policy" "server_app" {
  name   = "recordings-transcripts-summaries"
  role   = aws_iam_role.server.id
  policy = data.aws_iam_policy_document.app.json
}

data "aws_iam_policy_document" "server_work_queue" {
  statement {
    sid = "WorkTheQueue"
    actions = [
      "sqs:SendMessage",
      "sqs:ReceiveMessage",
      "sqs:DeleteMessage",
      "sqs:ChangeMessageVisibility",
      "sqs:GetQueueAttributes",
    ]
    resources = [aws_sqs_queue.work.arn]
  }
}

resource "aws_iam_role_policy" "server_work_queue" {
  name   = "work-queue"
  role   = aws_iam_role.server.id
  policy = data.aws_iam_policy_document.server_work_queue.json
}

resource "aws_ecs_cluster" "main" {
  name = "lovekeep"
}

resource "aws_ecs_task_definition" "server" {
  family                   = "lovekeep-server"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = 256
  memory                   = 1024
  execution_role_arn       = aws_iam_role.server_start.arn
  task_role_arn            = aws_iam_role.server.arn

  runtime_platform {
    cpu_architecture        = "ARM64"
    operating_system_family = "LINUX"
  }

  container_definitions = jsonencode([{
    name         = "server"
    image        = "${aws_ecr_repository.server.repository_url}:${var.server_image_tag}"
    essential    = true
    portMappings = [{ containerPort = local.server_port, protocol = "tcp" }]
    stopTimeout  = 60

    environment = concat([
      { name = "NODE_ENV", value = "production" },
      { name = "PORT", value = tostring(local.server_port) },
      { name = "LOVEKEEP_ADAPTERS", value = "postgres" },
      { name = "LOVEKEEP_CALLER_ADDRESS_HEADER", value = local.caller_address_header },
      { name = "LOVEKEEP_SHUTDOWN_DRAIN_SECONDS", value = tostring(local.shutdown_drain_seconds) },
      { name = "APPLE_AUDIENCES", value = var.apple_audiences },
      { name = "LOVEKEEP_DATABASE_HOST", value = aws_db_instance.main.address },
      { name = "LOVEKEEP_DATABASE_PORT", value = tostring(aws_db_instance.main.port) },
      { name = "LOVEKEEP_DATABASE_NAME", value = aws_db_instance.main.db_name },
      { name = "LOVEKEEP_DATABASE_USER", value = local.database_app_user },
      { name = "LOVEKEEP_DATABASE_CA_FILE", value = local.database_ca_file },
      { name = "LOVEKEEP_RECORDINGS_BUCKET", value = aws_s3_bucket.recordings.bucket },
      { name = "LOVEKEEP_WORK_QUEUE_URL", value = aws_sqs_queue.work.url },
      { name = "LOVEKEEP_SUMMARY_MODEL", value = local.summary_model },
    ], var.google_audiences == "" ? [] : [{ name = "GOOGLE_AUDIENCES", value = var.google_audiences }])

    secrets = [
      { name = "LOVEKEEP_DATABASE_PASSWORD", valueFrom = aws_secretsmanager_secret.generated["database-app-password"].arn },
      { name = "LOVEKEEP_HASHING_KEY", valueFrom = aws_secretsmanager_secret.generated["hashing-key"].arn },
      { name = "EXPO_ACCESS_TOKEN", valueFrom = aws_secretsmanager_secret.expo_access_token.arn },
    ]

    healthCheck = {
      command     = ["CMD-SHELL", "node -e \"fetch('http://127.0.0.1:${local.server_port}/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))\""]
      interval    = 10
      timeout     = 5
      retries     = 3
      startPeriod = 30
    }

    logConfiguration = {
      logDriver = "awslogs"
      options = {
        "awslogs-group"         = aws_cloudwatch_log_group.server.name
        "awslogs-region"        = "us-east-1"
        "awslogs-stream-prefix" = "server"
      }
    }
  }])
}

resource "aws_service_discovery_private_dns_namespace" "main" {
  name = "lovekeep.internal"
  vpc  = aws_vpc.main.id
}

resource "aws_service_discovery_service" "server" {
  name = "server"

  # API Gateway finds the server's port only in SRV records:
  # https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-develop-integrations-private.html
  dns_config {
    namespace_id   = aws_service_discovery_private_dns_namespace.main.id
    routing_policy = "MULTIVALUE"

    dns_records {
      type = "SRV"
      ttl  = 10
    }
  }

  health_check_custom_config {}
}

resource "aws_ecs_service" "server" {
  name            = "server"
  cluster         = aws_ecs_cluster.main.id
  task_definition = aws_ecs_task_definition.server.arn
  launch_type     = "FARGATE"
  desired_count   = 1

  deployment_minimum_healthy_percent = 100
  deployment_maximum_percent         = 200
  wait_for_steady_state              = true
  propagate_tags                     = "SERVICE"

  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }

  network_configuration {
    subnets          = [for subnet in aws_subnet.public : subnet.id]
    security_groups  = [aws_security_group.server.id]
    assign_public_ip = true
  }

  service_registries {
    registry_arn   = aws_service_discovery_service.server.arn
    container_name = "server"
    container_port = local.server_port
  }
}
