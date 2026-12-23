import { useEffect, useState } from 'react';
import { fetchServiceStatus, sendChatMessage } from './api';

const EXAMPLE_PROMPTS = [
  'Check current service status',
  'Scale to 2 tasks',
  'Set memory to 1024 MB and CPU to 512',
  'Update APP_MESSAGE to Hello from Chat UI',
  'Make it faster'
];

export default function App() {
  const [serviceStatus, setServiceStatus] = useState(null);
  const [statusMessage, setStatusMessage] = useState('');
  const [loadingStatus, setLoadingStatus] = useState(false);
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);

  async function refreshStatus() {
    setLoadingStatus(true);
    setStatusMessage('');
    try {
      const data = await fetchServiceStatus();
      setServiceStatus(data);
    } catch (err) {
      setStatusMessage(err.message);
    } finally {
      setLoadingStatus(false);
    }
  }

  useEffect(() => {
    refreshStatus();
  }, []);

  async function submitPrompt(text) {
    const trimmed = text.trim();
    if (!trimmed || sending) return;

    const history = messages.map((msg) => ({
      role: msg.role,
      content: msg.content
    }));

    setMessages((prev) => [...prev, { id: crypto.randomUUID(), role: 'user', content: trimmed }]);
    setInput('');
    setSending(true);

    try {
      const result = await sendChatMessage(trimmed, history);
      if (result.serviceStatus) {
        setServiceStatus(result.serviceStatus);
        setStatusMessage('');
      }
      setMessages((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          role: 'assistant',
          content: result.reply,
          status: result.status,
          actions: result.actions || []
        }
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          role: 'assistant',
          content: err.message || 'Network error while contacting server.',
          status: 'error',
          actions: []
        }
      ]);
    } finally {
      setSending(false);
    }
  }

  function handleSubmit(event) {
    event.preventDefault();
    submitPrompt(input);
  }

  return (
    <div className="app">
      <header className="status-bar">
        <div className="status-metrics">
          <h1>ECS Chat Control</h1>
          {serviceStatus ? (
            <dl className="metrics">
              <div>
                <dt>Tasks</dt>
                <dd>{serviceStatus.runningCount}/{serviceStatus.desiredCount} running</dd>
              </div>
              <div>
                <dt>CPU</dt>
                <dd>{serviceStatus.cpu}</dd>
              </div>
              <div>
                <dt>Memory</dt>
                <dd>{serviceStatus.memory} MB</dd>
              </div>
              <div>
                <dt>Deployment</dt>
                <dd>{serviceStatus.deploymentStatus}</dd>
              </div>
            </dl>
          ) : (
            <p className="status-note">
              {loadingStatus ? 'Loading status...' : statusMessage || 'Status unavailable'}
            </p>
          )}
        </div>
        <button type="button" onClick={refreshStatus} disabled={loadingStatus}>
          {loadingStatus ? 'Refreshing...' : 'Refresh'}
        </button>
      </header>

      <main className="chat-area">
        <section className="examples" aria-label="Example prompts">
          {EXAMPLE_PROMPTS.map((prompt) => (
            <button
              key={prompt}
              type="button"
              className="example-btn"
              onClick={() => submitPrompt(prompt)}
              disabled={sending}
            >
              {prompt}
            </button>
          ))}
        </section>

        <section className="thread" aria-live="polite">
          {messages.length === 0 && (
            <p className="empty-state">
              Ask to inspect status, scale tasks (1–5), change CPU/memory (up to 1024/4096 MB), or update environment variables.
            </p>
          )}

          {messages.map((msg) => (
            <article key={msg.id} className={`message ${msg.role}`}>
              <div className="message-meta">
                <strong>{msg.role === 'user' ? 'You' : 'Assistant'}</strong>
                {msg.status && (
                  <span className={`badge badge-${msg.status}`}>{msg.status}</span>
                )}
              </div>
              <p className="message-text">{msg.content}</p>
              {msg.actions && msg.actions.length > 0 && (
                <ul className="action-list">
                  {msg.actions.map((action, index) => (
                    <li key={`${msg.id}-${index}`} className={`action-item action-${action.status}`}>
                      <strong>{action.tool}</strong>: {action.summary}
                    </li>
                  ))}
                </ul>
              )}
            </article>
          ))}

          {sending && <p className="pending-text">Applying...</p>}
        </section>
      </main>

      <form className="composer" onSubmit={handleSubmit}>
        <input
          type="text"
          value={input}
          onChange={(event) => setInput(event.target.value)}
          placeholder="Describe an ECS change or ask for status..."
          disabled={sending}
        />
        <button type="submit" disabled={sending || !input.trim()}>
          Send
        </button>
      </form>
    </div>
  );
}
