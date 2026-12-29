locals {
  # VPC links do not support the zone use1-az3, and zone names differ between accounts, so the subnets name zone ids:
  # https://docs.aws.amazon.com/apigateway/latest/developerguide/apigateway-vpc-links-v2.html
  public_subnets  = { "1" = "10.0.0.0/24", "2" = "10.0.1.0/24" }
  private_subnets = { "1" = "10.0.10.0/24", "2" = "10.0.11.0/24" }
  server_port     = 3000
}

resource "aws_vpc" "main" {
  cidr_block           = "10.0.0.0/16"
  enable_dns_support   = true
  enable_dns_hostnames = true

  tags = { Name = "lovekeep" }
}

resource "aws_internet_gateway" "main" {
  vpc_id = aws_vpc.main.id

  tags = { Name = "lovekeep" }
}

resource "aws_subnet" "public" {
  for_each = local.public_subnets

  vpc_id               = aws_vpc.main.id
  availability_zone_id = "use1-az${each.key}"
  cidr_block           = each.value

  tags = { Name = "lovekeep-public-${each.key}" }
}

resource "aws_subnet" "private" {
  for_each = local.private_subnets

  vpc_id               = aws_vpc.main.id
  availability_zone_id = "use1-az${each.key}"
  cidr_block           = each.value

  tags = { Name = "lovekeep-private-${each.key}" }
}

resource "aws_route_table" "public" {
  vpc_id = aws_vpc.main.id

  route {
    cidr_block = "0.0.0.0/0"
    gateway_id = aws_internet_gateway.main.id
  }

  tags = { Name = "lovekeep-public" }
}

resource "aws_route_table_association" "public" {
  for_each = aws_subnet.public

  subnet_id      = each.value.id
  route_table_id = aws_route_table.public.id
}

resource "aws_default_security_group" "closed" {
  vpc_id = aws_vpc.main.id

  tags = { Name = "lovekeep-default-closed" }
}

resource "aws_security_group" "front_door" {
  name        = "lovekeep-front-door"
  description = "VPC link of API Gateway"
  vpc_id      = aws_vpc.main.id

  tags = { Name = "lovekeep-front-door" }
}

resource "aws_security_group" "server" {
  name        = "lovekeep-server"
  description = "The Lovekeep server"
  vpc_id      = aws_vpc.main.id

  tags = { Name = "lovekeep-server" }
}

resource "aws_security_group" "database" {
  name        = "lovekeep-database"
  description = "The Lovekeep database"
  vpc_id      = aws_vpc.main.id

  tags = { Name = "lovekeep-database" }
}

resource "aws_vpc_security_group_egress_rule" "front_door_to_server" {
  security_group_id            = aws_security_group.front_door.id
  description                  = "Requests to the server"
  referenced_security_group_id = aws_security_group.server.id
  ip_protocol                  = "tcp"
  from_port                    = local.server_port
  to_port                      = local.server_port
}

resource "aws_vpc_security_group_ingress_rule" "server_from_front_door" {
  security_group_id            = aws_security_group.server.id
  description                  = "Requests from the VPC link only"
  referenced_security_group_id = aws_security_group.front_door.id
  ip_protocol                  = "tcp"
  from_port                    = local.server_port
  to_port                      = local.server_port
}

resource "aws_vpc_security_group_egress_rule" "server_to_anywhere" {
  security_group_id = aws_security_group.server.id
  description       = "AWS services, Expo, Apple, Google and the database"
  cidr_ipv4         = "0.0.0.0/0"
  ip_protocol       = "-1"
}

resource "aws_vpc_security_group_ingress_rule" "database_from_server" {
  security_group_id            = aws_security_group.database.id
  description                  = "SQL from the server only"
  referenced_security_group_id = aws_security_group.server.id
  ip_protocol                  = "tcp"
  from_port                    = 5432
  to_port                      = 5432
}
