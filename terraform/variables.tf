variable "aws_region" {
  description = "AWS region for deploying resources"
  type        = string
  default     = "us-east-1"
}

variable "project_name" {
  description = "Base name prefix for AWS resources"
  type        = string
  default     = "ecs-chat-demo"
}

variable "image_uri" {
  description = "ECR image URI for the containerized Node.js app"
  type        = string
}

variable "container_port" {
  description = "Container port exposed by the application"
  type        = number
  default     = 3000
}

variable "cpu" {
  description = "Fargate task CPU units (256, 512, or 1024)"
  type        = number
  default     = 256

  validation {
    condition     = contains([256, 512, 1024], var.cpu)
    error_message = "cpu must be one of: 256, 512, 1024."
  }
}

variable "memory" {
  description = "Fargate task memory in MB (must be valid for chosen CPU, capped at 4096)"
  type        = number
  default     = 512

  validation {
    condition     = contains([512, 1024, 2048, 3072, 4096], var.memory)
    error_message = "memory must be one of: 512, 1024, 2048, 3072, 4096."
  }
}

variable "desired_count" {
  description = "Initial desired number of ECS tasks (1 to 5)"
  type        = number
  default     = 1

  validation {
    condition     = var.desired_count >= 1 && var.desired_count <= 5 && floor(var.desired_count) == var.desired_count
    error_message = "desired_count must be an integer between 1 and 5."
  }
}

variable "app_version" {
  description = "Initial APP_VERSION environment variable"
  type        = string
  default     = "1.0.0"
}

variable "app_message" {
  description = "Initial APP_MESSAGE environment variable"
  type        = string
  default     = "Hello from AWS ECS"
}

variable "log_retention_days" {
  description = "CloudWatch log retention in days"
  type        = number
  default     = 14
}
