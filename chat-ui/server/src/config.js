require('dotenv').config();

const config = {
  port: Number(process.env.PORT) || 4000,
  anthropicApiKey: process.env.ANTHROPIC_API_KEY || '',
  claudeModel: process.env.CLAUDE_MODEL || 'claude-sonnet-5-6',
  awsRegion: process.env.AWS_REGION || '',
  ecsClusterName: process.env.ECS_CLUSTER_NAME || '',
  ecsServiceName: process.env.ECS_SERVICE_NAME || ''
};

function getMissingConfig(keys) {
  const map = {
    ANTHROPIC_API_KEY: config.anthropicApiKey,
    AWS_REGION: config.awsRegion,
    ECS_CLUSTER_NAME: config.ecsClusterName,
    ECS_SERVICE_NAME: config.ecsServiceName
  };
  return keys.filter((key) => !map[key]);
}

module.exports = { config, getMissingConfig };
