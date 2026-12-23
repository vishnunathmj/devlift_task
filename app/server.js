const express = require('express');
const os = require('os');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const SERVICE_NAME = process.env.SERVICE_NAME || 'ecs-demo-service';

app.get('/health', (_req, res) => {
  res.status(200).json({ status: 'ok' });
});

app.get('/', (_req, res) => {
  res.json({
    service: SERVICE_NAME,
    hostname: os.hostname(),
    version: process.env.APP_VERSION || '1.0.0',
    message: process.env.APP_MESSAGE || 'Hello from AWS ECS',
    timestamp: new Date().toISOString()
  });
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`${SERVICE_NAME} listening on 0.0.0.0:${PORT}`);
});
