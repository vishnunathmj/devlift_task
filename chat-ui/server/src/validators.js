const MIN_DESIRED_COUNT = 1;
const MAX_DESIRED_COUNT = 5;

const ALLOWED_FARGATE_COMBINATIONS = {
  256: [512, 1024, 2048],
  512: [1024, 2048, 3072, 4096],
  1024: [2048, 3072, 4096]
};

const ENV_NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;

function formatAllowedCombinations() {
  return Object.entries(ALLOWED_FARGATE_COMBINATIONS)
    .flatMap(([cpu, memories]) => memories.map((memory) => `${cpu}/${memory}`))
    .join(', ');
}

function validateDesiredCount(value) {
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    return {
      valid: false,
      error: `desired_count must be an integer between ${MIN_DESIRED_COUNT} and ${MAX_DESIRED_COUNT}.`
    };
  }
  if (value < MIN_DESIRED_COUNT || value > MAX_DESIRED_COUNT) {
    return {
      valid: false,
      error: `desired_count (${value}) is outside the allowed range of ${MIN_DESIRED_COUNT} to ${MAX_DESIRED_COUNT}.`
    };
  }
  return { valid: true, value };
}

function validateFargateResources(cpu, memory) {
  if (typeof cpu !== 'number' || !Number.isInteger(cpu)) {
    return {
      valid: false,
      error: `cpu must be an integer. Allowed cpu/memory pairs: ${formatAllowedCombinations()}.`
    };
  }
  if (typeof memory !== 'number' || !Number.isInteger(memory)) {
    return {
      valid: false,
      error: `memory must be an integer in MB. Allowed cpu/memory pairs: ${formatAllowedCombinations()}.`
    };
  }

  const allowedMemories = ALLOWED_FARGATE_COMBINATIONS[cpu];
  if (!allowedMemories || !allowedMemories.includes(memory)) {
    return {
      valid: false,
      error: `Invalid Fargate CPU/memory combination (${cpu} CPU / ${memory} MB). Allowed combinations (capped at 1024 CPU / 4096 MB): ${formatAllowedCombinations()}.`
    };
  }

  return { valid: true, cpu, memory };
}

function validateEnvVars(envVars) {
  if (!envVars || typeof envVars !== 'object' || Array.isArray(envVars)) {
    return {
      valid: false,
      error: 'env_vars must be a non-empty JSON object of key/value pairs.'
    };
  }

  const entries = Object.entries(envVars);
  if (entries.length === 0) {
    return {
      valid: false,
      error: 'env_vars must include at least one environment variable.'
    };
  }

  const normalized = {};
  for (const [key, value] of entries) {
    if (!ENV_NAME_PATTERN.test(key)) {
      return {
        valid: false,
        error: `Invalid environment variable name "${key}". Use only letters, digits, and underscores, starting with a letter or underscore.`
      };
    }
    if (typeof value !== 'string') {
      return {
        valid: false,
        error: `Value for environment variable "${key}" must be a string.`
      };
    }
    normalized[key] = value;
  }

  return { valid: true, envVars: normalized };
}

module.exports = {
  MIN_DESIRED_COUNT,
  MAX_DESIRED_COUNT,
  ALLOWED_FARGATE_COMBINATIONS,
  formatAllowedCombinations,
  validateDesiredCount,
  validateFargateResources,
  validateEnvVars
};
