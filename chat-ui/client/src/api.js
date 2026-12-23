export async function fetchServiceStatus() {
  const response = await fetch('/api/status');
  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error || 'Failed to fetch service status.');
  }
  return data;
}

export async function sendChatMessage(message, history) {
  const response = await fetch('/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message, history })
  });
  const data = await response.json();
  if (!response.ok) {
    return {
      reply: data.reply || data.error || 'Request failed.',
      status: 'error',
      actions: data.actions || [],
      serviceStatus: data.serviceStatus || null
    };
  }
  return data;
}
