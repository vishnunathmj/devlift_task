const express = require('express');
const cors = require('cors');
const { config } = require('./config');
const { getServiceStatus } = require('./ecsService');
const { runChatTurn } = require('./agent');

const app = express();

app.use(cors());
app.use(express.json({ limit: '1mb' }));

app.get('/api/status', async (_req, res) => {
  try {
    const status = await getServiceStatus();
    res.json(status);
  } catch (err) {
    res.status(500).json({
      error: err.message || 'Failed to fetch ECS service status.'
    });
  }
});

app.post('/api/chat', async (req, res) => {
  const { message, history } = req.body || {};
  if (typeof message !== 'string' || message.trim().length === 0) {
    res.status(400).json({
      reply: 'Please enter a non-empty message.',
      status: 'error',
      actions: [],
      serviceStatus: null
    });
    return;
  }

  try {
    const result = await runChatTurn(message, history);
    res.json(result);
  } catch (err) {
    res.status(500).json({
      reply: err.message || 'Failed to process chat request.',
      status: 'error',
      actions: [],
      serviceStatus: null
    });
  }
});

app.listen(config.port, () => {
  console.log(`ECS chat server listening on http://localhost:${config.port}`);
  console.log(`Using model: ${config.claudeModel}`);
});
