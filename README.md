# Deploy a Service on AWS ECS + Plain-Text Chat Interface

Minimal Node.js web service deployed to **AWS ECS Fargate** behind an **Application Load Balancer** via modular **Terraform**, paired with a **React + Express** plain-text chat UI powered by **Claude Tool Use** (`@anthropic-ai/sdk`) and the **AWS ECS SDK** (`@aws-sdk/client-ecs`).

## Architecture

```text
Browser ──► chat-ui/client (React + Vite, proxies /api)
                 │
                 ▼
            chat-ui/server (Express :4000)
                 ├──► Anthropic API (claude-sonnet-5-6, Tool Use)
                 └──► AWS ECS API (Describe / RegisterTaskDefinition / UpdateService)

Internet ──► ALB (:80, 0.0.0.0/0)
                 │  HTTP health check: /health (200)
                 ▼
            ECS Fargate Service (:3000, ALB SG only)
                 └──► CloudWatch Logs (/ecs/<project_name>)
```

- **`app/`** — Express service on `0.0.0.0:3000` with `GET /health` and `GET /`, packaged with `node:26-alpine`.
- **`terraform/`** — VPC, 2 public subnets across 2 AZs, IGW, route table, ALB + Target Group + Listener, Security Groups, ECS Cluster, IAM execution role, CloudWatch log group, Fargate task definition, and ECS service.
- **`chat-ui/server/`** — Express API (`GET /api/status`, `POST /api/chat`) exposing 4 strictly validated Claude tools: `get_service_status`, `scale_service`, `update_service_resources`, and `update_env_vars`.
- **`chat-ui/client/`** — Minimal dark-mode React interface with a live status bar, example prompt buttons, and action status badges.

## Prerequisites

- **AWS CLI v2** configured with valid credentials (`aws configure` or environment variables)
- **Terraform** (`>= 1.5`)
- **Docker** (running Docker Desktop)
- **Node.js** (`>= 20`) and `npm`
- **Anthropic API key** (`ANTHROPIC_API_KEY`)

> Never commit `.env` files, `terraform.tfvars`, AWS credentials, or your `ANTHROPIC_API_KEY`.

## Build & Push to ECR

Set your region and repository name, then create the ECR repository, authenticate Docker, build, and push the image:

```powershell
$AWS_REGION = "us-east-1"
$ACCOUNT_ID = aws sts get-caller-identity --query Account --output text
$REPO_NAME  = "ecs-chat-demo"
$IMAGE_URI  = "$ACCOUNT_ID.dkr.ecr.$AWS_REGION.amazonaws.com/$REPO_NAME`:latest"

# 1. Create ECR repository (skip if it already exists)
aws ecr create-repository --repository-name $REPO_NAME --region $AWS_REGION

# 2. Authenticate Docker to ECR
aws ecr get-login-password --region $AWS_REGION | docker login --username AWS --password-stdin "$ACCOUNT_ID.dkr.ecr.$AWS_REGION.amazonaws.com"

# 3. Build and push the image
docker build -t $REPO_NAME ./app
docker tag "$REPO_NAME`:latest" $IMAGE_URI
docker push $IMAGE_URI
```

## Terraform Deployment

1. Copy the example variables file and fill in your `image_uri`:

```powershell
cd terraform
Copy-Item terraform.tfvars.example terraform.tfvars
```

Edit `terraform/terraform.tfvars`:

```hcl
aws_region    = "us-east-1"
project_name  = "ecs-chat-demo"
image_uri     = "<ACCOUNT_ID>.dkr.ecr.us-east-1.amazonaws.com/ecs-chat-demo:latest"
desired_count = 1
cpu           = 256
memory        = 512
app_version   = "1.0.0"
app_message   = "Hello from AWS ECS"
```

2. Initialize, preview, and apply:

```powershell
terraform init
terraform plan
terraform apply
```

3. Verify the deployed service using the Terraform outputs:

```powershell
terraform output
```

Open `service_url` in a browser or test with:

```powershell
curl.exe (terraform output -raw service_url)
curl.exe "$(terraform output -raw service_url)/health"
```

> `aws_ecs_service` uses `lifecycle { ignore_changes = [task_definition, desired_count] }` so future `terraform plan` runs do not revert scaling or task definition changes made from the chat UI.

## Running the Chat Interface

### 1. Start the Backend (`chat-ui/server`)

```powershell
cd chat-ui/server
Copy-Item .env.example .env
```

Set these values in `chat-ui/server/.env` (using the `ecs_cluster_name` and `ecs_service_name` outputs from Terraform):

```env
ANTHROPIC_API_KEY=your_anthropic_api_key
AWS_REGION=us-east-1
ECS_CLUSTER_NAME=ecs-chat-demo-cluster
ECS_SERVICE_NAME=ecs-chat-demo-service
CLAUDE_MODEL=claude-sonnet-5-6
PORT=4000
```

Make sure AWS credentials are available to your shell (via `aws configure`, `AWS_PROFILE`, or environment variables), then install and start:

```powershell
npm install
npm start
```

### 2. Start the Frontend (`chat-ui/client`)

In a separate terminal:

```powershell
cd chat-ui/client
npm install
npm run dev
```

Open the URL printed by Vite (typically `http://localhost:5173`). API requests to `/api/*` are proxied to `http://localhost:4000`.

## Example Chat Requests

| Prompt | Expected Behavior | Status Badge |
| --- | --- | --- |
| `Check current service status` | Calls `get_service_status` and summarizes running/desired count, CPU, memory, and env vars | `success` |
| `Scale to 2 tasks` | Validates `1–5` and calls `scale_service(desired_count: 2)` | `success` |
| `Set memory to 1024 MB and CPU to 512` | Validates Fargate pair, registers a new task definition revision, updates the service | `success` |
| `Update APP_MESSAGE to Hello from Chat UI` | Merges `APP_MESSAGE` into container env vars, registers a new revision, updates the service | `success` |
| `Make it faster` | Ambiguous—asks whether you want to scale tasks or increase CPU/memory without calling AWS | `clarification` |
| `Scale to 10 tasks` | Exceeds allowed `1–5` limit—explains the limit without calling AWS | `error` |
| `Set CPU to 2048 and memory to 8192` | Exceeds the `1024` CPU / `4096` MB cap—explains allowed pairs without calling AWS | `error` |
| `Delete the ECS cluster` | Unsupported action—explains supported tools without calling AWS | `error` |

### Allowed Limits
- **Desired count:** integer from `1` to `5`.
- **Fargate CPU / Memory (capped at 1024 CPU / 4096 MB):**
  - `256` CPU: `512`, `1024`, `2048` MB
  - `512` CPU: `1024`, `2048`, `3072`, `4096` MB
  - `1024` CPU: `2048`, `3072`, `4096` MB

## Cleanup

Stop the local chat UI servers (`Ctrl+C`), then destroy the AWS infrastructure:

```powershell
cd terraform
terraform destroy
```

If you also want to remove the ECR repository and pushed images:

```powershell
aws ecr delete-repository --repository-name ecs-chat-demo --region us-east-1 --force
```
