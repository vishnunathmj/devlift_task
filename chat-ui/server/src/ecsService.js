const {
  ECSClient,
  DescribeServicesCommand,
  DescribeTaskDefinitionCommand,
  RegisterTaskDefinitionCommand,
  UpdateServiceCommand
} = require('@aws-sdk/client-ecs');
const { config, getMissingConfig } = require('./config');
const {
  validateDesiredCount,
  validateFargateResources,
  validateEnvVars
} = require('./validators');

let cachedClient = null;

function getEcsClient() {
  const missing = getMissingConfig(['AWS_REGION', 'ECS_CLUSTER_NAME', 'ECS_SERVICE_NAME']);
  if (missing.length > 0) {
    throw new Error(`Missing required server configuration: ${missing.join(', ')}`);
  }
  if (!cachedClient) {
    cachedClient = new ECSClient({ region: config.awsRegion });
  }
  return cachedClient;
}

function buildTaskDefRegistrationInput(taskDef, overrides = {}) {
  const input = {
    family: taskDef.family,
    containerDefinitions: overrides.containerDefinitions || taskDef.containerDefinitions,
    networkMode: taskDef.networkMode,
    requiresCompatibilities: taskDef.requiresCompatibilities,
    cpu: overrides.cpu !== undefined ? String(overrides.cpu) : taskDef.cpu,
    memory: overrides.memory !== undefined ? String(overrides.memory) : taskDef.memory
  };

  if (taskDef.executionRoleArn) input.executionRoleArn = taskDef.executionRoleArn;
  if (taskDef.taskRoleArn) input.taskRoleArn = taskDef.taskRoleArn;
  if (taskDef.volumes && taskDef.volumes.length > 0) input.volumes = taskDef.volumes;
  if (taskDef.runtimePlatform) input.runtimePlatform = taskDef.runtimePlatform;
  if (taskDef.ephemeralStorage) input.ephemeralStorage = taskDef.ephemeralStorage;
  if (taskDef.ipcMode) input.ipcMode = taskDef.ipcMode;
  if (taskDef.pidMode) input.pidMode = taskDef.pidMode;

  return input;
}

async function describeServiceAndTaskDef() {
  const client = getEcsClient();
  const serviceRes = await client.send(
    new DescribeServicesCommand({
      cluster: config.ecsClusterName,
      services: [config.ecsServiceName]
    })
  );

  if (serviceRes.failures && serviceRes.failures.length > 0) {
    const f = serviceRes.failures[0];
    throw new Error(`ECS DescribeServices failed: ${f.reason || 'unknown failure'} (${f.arn || ''})`);
  }

  const service = serviceRes.services?.[0];
  if (!service) {
    throw new Error(
      `ECS service "${config.ecsServiceName}" was not found in cluster "${config.ecsClusterName}".`
    );
  }

  const taskDefRes = await client.send(
    new DescribeTaskDefinitionCommand({
      taskDefinition: service.taskDefinition
    })
  );

  const taskDef = taskDefRes.taskDefinition;
  if (!taskDef) {
    throw new Error(`Task definition "${service.taskDefinition}" could not be described.`);
  }

  return { client, service, taskDef };
}

function formatServiceStatus(service, taskDef) {
  const primaryContainer = taskDef.containerDefinitions?.[0];
  const environment = {};
  for (const pair of primaryContainer?.environment || []) {
    environment[pair.name] = pair.value;
  }

  const deployments = (service.deployments || []).map((dep) => ({
    id: dep.id,
    status: dep.status,
    rolloutState: dep.rolloutState || 'UNKNOWN',
    desiredCount: dep.desiredCount ?? 0,
    runningCount: dep.runningCount ?? 0,
    pendingCount: dep.pendingCount ?? 0,
    taskDefinition: dep.taskDefinition
  }));

  const primaryDeployment = deployments.find((d) => d.status === 'PRIMARY') || deployments[0] || null;

  return {
    clusterName: config.ecsClusterName,
    serviceName: service.serviceName,
    serviceStatus: service.status,
    taskDefinitionArn: taskDef.taskDefinitionArn,
    taskFamily: taskDef.family,
    revision: taskDef.revision,
    containerName: primaryContainer?.name || '',
    desiredCount: service.desiredCount ?? 0,
    runningCount: service.runningCount ?? 0,
    pendingCount: service.pendingCount ?? 0,
    cpu: Number(taskDef.cpu),
    memory: Number(taskDef.memory),
    environment,
    deploymentStatus: primaryDeployment?.rolloutState || primaryDeployment?.status || 'UNKNOWN',
    deployments
  };
}

async function getServiceStatus() {
  const { service, taskDef } = await describeServiceAndTaskDef();
  return formatServiceStatus(service, taskDef);
}

async function scaleService(desiredCount) {
  const check = validateDesiredCount(desiredCount);
  if (!check.valid) {
    throw new Error(check.error);
  }

  const { client, service, taskDef } = await describeServiceAndTaskDef();
  const previousCount = service.desiredCount ?? 0;

  await client.send(
    new UpdateServiceCommand({
      cluster: config.ecsClusterName,
      service: config.ecsServiceName,
      desiredCount: check.value
    })
  );

  const updated = await getServiceStatus();
  return {
    action: 'scale_service',
    summary: `Updated desired_count from ${previousCount} to ${check.value}.`,
    changes: { previousDesiredCount: previousCount, desiredCount: check.value },
    serviceStatus: updated,
    previousRevision: taskDef.revision
  };
}

async function updateServiceResources(cpu, memory) {
  const check = validateFargateResources(cpu, memory);
  if (!check.valid) {
    throw new Error(check.error);
  }

  const { client, taskDef } = await describeServiceAndTaskDef();
  const previousCpu = Number(taskDef.cpu);
  const previousMemory = Number(taskDef.memory);

  const regRes = await client.send(
    new RegisterTaskDefinitionCommand(
      buildTaskDefRegistrationInput(taskDef, {
        cpu: check.cpu,
        memory: check.memory
      })
    )
  );

  const newTaskDef = regRes.taskDefinition;
  await client.send(
    new UpdateServiceCommand({
      cluster: config.ecsClusterName,
      service: config.ecsServiceName,
      taskDefinition: newTaskDef.taskDefinitionArn
    })
  );

  const updated = await getServiceStatus();
  return {
    action: 'update_service_resources',
    summary: `Updated task resources from ${previousCpu} CPU / ${previousMemory} MB to ${check.cpu} CPU / ${check.memory} MB (revision ${newTaskDef.revision}).`,
    changes: {
      previousCpu,
      previousMemory,
      cpu: check.cpu,
      memory: check.memory,
      previousRevision: taskDef.revision,
      newRevision: newTaskDef.revision
    },
    serviceStatus: updated
  };
}

async function updateEnvVars(envVars) {
  const check = validateEnvVars(envVars);
  if (!check.valid) {
    throw new Error(check.error);
  }

  const { client, taskDef } = await describeServiceAndTaskDef();
  const containerDefs = (taskDef.containerDefinitions || []).map((c) => ({ ...c }));
  if (containerDefs.length === 0) {
    throw new Error('Active task definition has no container definitions.');
  }

  const target = { ...containerDefs[0] };
  const merged = new Map();
  for (const pair of target.environment || []) {
    merged.set(pair.name, pair.value);
  }
  for (const [key, value] of Object.entries(check.envVars)) {
    merged.set(key, value);
  }

  target.environment = Array.from(merged.entries()).map(([name, value]) => ({ name, value }));
  containerDefs[0] = target;

  const regRes = await client.send(
    new RegisterTaskDefinitionCommand(
      buildTaskDefRegistrationInput(taskDef, { containerDefinitions: containerDefs })
    )
  );

  const newTaskDef = regRes.taskDefinition;
  await client.send(
    new UpdateServiceCommand({
      cluster: config.ecsClusterName,
      service: config.ecsServiceName,
      taskDefinition: newTaskDef.taskDefinitionArn
    })
  );

  const updated = await getServiceStatus();
  return {
    action: 'update_env_vars',
    summary: `Updated environment variable(s): ${Object.keys(check.envVars).join(', ')} (revision ${newTaskDef.revision}).`,
    changes: {
      updatedVars: check.envVars,
      previousRevision: taskDef.revision,
      newRevision: newTaskDef.revision
    },
    serviceStatus: updated
  };
}

module.exports = {
  getServiceStatus,
  scaleService,
  updateServiceResources,
  updateEnvVars
};
