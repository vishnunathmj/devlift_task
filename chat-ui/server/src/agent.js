const Anthropic = require('@anthropic-ai/sdk');
const { config, getMissingConfig } = require('./config');
const { tools } = require('./tools');
const {
  getServiceStatus,
  scaleService,
  updateServiceResources,
  updateEnvVars
} = require('./ecsService');
const {
  MIN_DESIRED_COUNT,
  MAX_DESIRED_COUNT,
  formatAllowedCombinations,
  validateDesiredCount,
  validateFargateResources,
  validateEnvVars
} = require('./validators');

const SYSTEM_PROMPT = `You are an AWS ECS operations assistant managing one specific Fargate service.

You have exactly 4 tools:
1. get_service_status — read live ECS service specs, task counts, CPU, memory, environment variables, and deployment status.
2. scale_service — update desired_count (strictly an integer from ${MIN_DESIRED_COUNT} to ${MAX_DESIRED_COUNT}).
3. update_service_resources — update Fargate CPU and memory (capped at 1024 CPU / 4096 MB). Allowed cpu/memory pairs: ${formatAllowedCombinations()}.
4. update_env_vars — add or update container environment variables (such as APP_MESSAGE or APP_VERSION).

Strict rules:
- NEVER guess on ambiguous requests (for example: "make it faster", "optimize it", "scale up a bit", "give it more power", "fix it", "update the app"). Do NOT call any mutation tool. Ask a concise clarifying question listing concrete options.
- If a request is unsupported (for example: delete cluster, change IAM/ALB/security groups, rollback, SSH, redeploy image) or outside allowed limits (desired_count outside ${MIN_DESIRED_COUNT}-${MAX_DESIRED_COUNT}, or invalid/oversized CPU/memory pairs), do NOT call any AWS mutation tool. Clearly explain the limitation and list what is allowed.
- If the user asks for status or current settings, call get_service_status and summarize the returned values concisely.
- When you need to classify your response, include clear, direct plain text explaining what was done or what clarification/correction is needed.
- Never fabricate AWS results or claim a change was applied unless the corresponding tool returned success.`;

function getAnthropicClient() {
  const missing = getMissingConfig(['ANTHROPIC_API_KEY']);
  if (missing.length > 0) {
    throw new Error(`Missing required server configuration: ${missing.join(', ')}`);
  }
  return new Anthropic({ apiKey: config.anthropicApiKey });
}

function buildConversationMessages(history, message) {
  const sanitized = [];
  if (Array.isArray(history)) {
    for (const item of history.slice(-12)) {
      if (
        item &&
        (item.role === 'user' || item.role === 'assistant') &&
        typeof item.content === 'string' &&
        item.content.trim().length > 0
      ) {
        sanitized.push({ role: item.role, content: item.content.trim() });
      }
    }
  }
  sanitized.push({ role: 'user', content: message.trim() });
  return sanitized;
}

async function executeTool(name, input) {
  switch (name) {
    case 'get_service_status': {
      const status = await getServiceStatus();
      return {
        ok: true,
        action: {
          tool: name,
          status: 'success',
          summary: `Fetched status: ${status.runningCount}/${status.desiredCount} running, ${status.cpu} CPU, ${status.memory} MB memory.`
        },
        serviceStatus: status,
        payload: status
      };
    }

    case 'scale_service': {
      const check = validateDesiredCount(input?.desired_count);
      if (!check.valid) {
        return {
          ok: false,
          action: { tool: name, status: 'error', summary: check.error },
          payload: { error: check.error }
        };
      }
      const result = await scaleService(check.value);
      return {
        ok: true,
        action: {
          tool: name,
          status: 'success',
          summary: result.summary,
          changes: result.changes
        },
        serviceStatus: result.serviceStatus,
        payload: {
          summary: result.summary,
          changes: result.changes,
          serviceStatus: result.serviceStatus
        }
      };
    }

    case 'update_service_resources': {
      const check = validateFargateResources(input?.cpu, input?.memory);
      if (!check.valid) {
        return {
          ok: false,
          action: { tool: name, status: 'error', summary: check.error },
          payload: { error: check.error }
        };
      }
      const result = await updateServiceResources(check.cpu, check.memory);
      return {
        ok: true,
        action: {
          tool: name,
          status: 'success',
          summary: result.summary,
          changes: result.changes
        },
        serviceStatus: result.serviceStatus,
        payload: {
          summary: result.summary,
          changes: result.changes,
          serviceStatus: result.serviceStatus
        }
      };
    }

    case 'update_env_vars': {
      const check = validateEnvVars(input?.env_vars);
      if (!check.valid) {
        return {
          ok: false,
          action: { tool: name, status: 'error', summary: check.error },
          payload: { error: check.error }
        };
      }
      const result = await updateEnvVars(check.envVars);
      return {
        ok: true,
        action: {
          tool: name,
          status: 'success',
          summary: result.summary,
          changes: result.changes
        },
        serviceStatus: result.serviceStatus,
        payload: {
          summary: result.summary,
          changes: result.changes,
          serviceStatus: result.serviceStatus
        }
      };
    }

    default: {
      const error = `Unsupported tool "${name}".`;
      return {
        ok: false,
        action: { tool: name, status: 'error', summary: error },
        payload: { error }
      };
    }
  }
}

function classifyNoToolReply(replyText) {
  const lower = replyText.toLowerCase();
  if (
    lower.includes('outside the allowed') ||
    lower.includes('not supported') ||
    lower.includes('unsupported') ||
    lower.includes('cannot ') ||
    lower.includes("can't ") ||
    lower.includes('only supports') ||
    lower.includes('allowed range') ||
    lower.includes('allowed combinations') ||
    lower.includes('exceeds') ||
    lower.includes('capped at')
  ) {
    return 'error';
  }
  return 'clarification';
}

function extractText(contentBlocks) {
  return (contentBlocks || [])
    .filter((block) => block.type === 'text')
    .map((block) => block.text)
    .join('\n')
    .trim();
}

async function runChatTurn(message, history) {
  const anthropic = getAnthropicClient();
  const messages = buildConversationMessages(history, message);
  const actions = [];
  let latestServiceStatus = null;
  let hadError = false;
  let finalReply = '';

  const maxIterations = 5;
  for (let i = 0; i < maxIterations; i += 1) {
    const response = await anthropic.messages.create({
      model: config.claudeModel,
      max_tokens: 1024,
      system: SYSTEM_PROMPT,
      tools,
      messages
    });

    const toolUses = (response.content || []).filter((block) => block.type === 'tool_use');
    if (toolUses.length === 0) {
      finalReply = extractText(response.content);
      break;
    }

    messages.push({ role: 'assistant', content: response.content });

    const toolResults = [];
    for (const toolUse of toolUses) {
      try {
        const result = await executeTool(toolUse.name, toolUse.input);
        actions.push(result.action);
        if (!result.ok) hadError = true;
        if (result.serviceStatus) latestServiceStatus = result.serviceStatus;

        toolResults.push({
          type: 'tool_result',
          tool_use_id: toolUse.id,
          content: JSON.stringify(result.payload),
          is_error: !result.ok
        });
      } catch (err) {
        hadError = true;
        const errMessage = err.message || 'Unexpected AWS ECS error.';
        actions.push({
          tool: toolUse.name,
          status: 'error',
          summary: errMessage
        });
        toolResults.push({
          type: 'tool_result',
          tool_use_id: toolUse.id,
          content: JSON.stringify({ error: errMessage }),
          is_error: true
        });
      }
    }

    messages.push({ role: 'user', content: toolResults });
  }

  if (!finalReply) {
    finalReply = 'Completed processing your request.';
  }

  let status;
  if (hadError) {
    status = 'error';
  } else if (actions.length > 0) {
    status = 'success';
  } else {
    status = classifyNoToolReply(finalReply);
  }

  return {
    reply: finalReply,
    status,
    actions,
    serviceStatus: latestServiceStatus
  };
}

module.exports = { runChatTurn };
