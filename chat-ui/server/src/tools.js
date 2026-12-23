const {
  MIN_DESIRED_COUNT,
  MAX_DESIRED_COUNT,
  formatAllowedCombinations
} = require('./validators');

const tools = [
  {
    name: 'get_service_status',
    description:
      'Reads the live AWS ECS service status and active task definition specifications, including desired count, running count, pending count, CPU, memory, environment variables, and active deployment status.',
    input_schema: {
      type: 'object',
      properties: {},
      additionalProperties: false
    }
  },
  {
    name: 'scale_service',
    description: `Updates the ECS service desired task count. Strictly validated between ${MIN_DESIRED_COUNT} and ${MAX_DESIRED_COUNT}. Do not call this for ambiguous requests or values outside ${MIN_DESIRED_COUNT}-${MAX_DESIRED_COUNT}.`,
    input_schema: {
      type: 'object',
      properties: {
        desired_count: {
          type: 'integer',
          description: `Target number of tasks (${MIN_DESIRED_COUNT} to ${MAX_DESIRED_COUNT}).`,
          minimum: MIN_DESIRED_COUNT,
          maximum: MAX_DESIRED_COUNT
        }
      },
      required: ['desired_count'],
      additionalProperties: false
    }
  },
  {
    name: 'update_service_resources',
    description: `Updates AWS Fargate task CPU and memory by registering a new task definition revision and updating the ECS service. Capped at 1024 CPU / 4096 MB memory. Allowed cpu/memory pairs: ${formatAllowedCombinations()}.`,
    input_schema: {
      type: 'object',
      properties: {
        cpu: {
          type: 'integer',
          description: 'Fargate CPU units (256, 512, or 1024).',
          enum: [256, 512, 1024]
        },
        memory: {
          type: 'integer',
          description: 'Fargate memory in MB matching the selected CPU (capped at 4096).',
          enum: [512, 1024, 2048, 3072, 4096]
        }
      },
      required: ['cpu', 'memory'],
      additionalProperties: false
    }
  },
  {
    name: 'update_env_vars',
    description:
      'Adds or updates container environment variables (such as APP_MESSAGE or APP_VERSION) by registering a new task definition revision and updating the ECS service. Existing environment variables not specified are preserved.',
    input_schema: {
      type: 'object',
      properties: {
        env_vars: {
          type: 'object',
          description: 'Map of environment variable names to string values.',
          additionalProperties: { type: 'string' }
        }
      },
      required: ['env_vars'],
      additionalProperties: false
    }
  }
];

module.exports = { tools };
