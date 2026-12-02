// Simple one-room chat server. No dependencies: needs only Node.js 18+.
// Run:  node server.js     then open http://localhost:3000 in a browser.

const http = require('http');

const PORT = process.env.PORT || 3000;
const clients = new Set();   // open connections (one per browser tab)
const history = [];          // last messages, so newcomers see recent chat
const MAX_HISTORY = 50;

const PAGE = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Chat</title>
<style>
  body { font-family: sans-serif; max-width: 600px; margin: 1rem auto; padding: 0 1rem; }
  #log { border: 1px solid #ccc; height: 60vh; overflow-y: auto; padding: .5rem; border-radius: 6px; }
  .sys { color: #888; font-style: italic; }
  form { display: flex; gap: .5rem; margin-top: .5rem; }
  #text { flex: 1; padding: .5rem; }
  input, button { font-size: 1rem; }
</style>
</head>
<body>
<h2>Chat room</h2>
<div id="log"></div>
<form id="form">
  <input id="name" placeholder="Your name" size="10" maxlength="20">
  <input id="text" placeholder="Type a message..." autocomplete="off" maxlength="500">
  <button>Send</button>
</form>
<script>
  const log = document.getElementById('log');
  const nameBox = document.getElementById('name');
  const textBox = document.getElementById('text');
  nameBox.value = 'user' + Math.floor(Math.random() * 1000);

  function add(msg) {
    const div = document.createElement('div');
    if (msg.system) {
      div.className = 'sys';
      div.textContent = msg.text;
    } else {
      const b = document.createElement('b');
      b.textContent = msg.name + ': ';
      div.append(b, msg.text);   // textContent-style: no HTML injection
    }
    log.appendChild(div);
    log.scrollTop = log.scrollHeight;
  }

  // Open a long-lived connection; the server pushes each message to us.
  const events = new EventSource('/events');
  events.onmessage = (e) => add(JSON.parse(e.data));

  document.getElementById('form').onsubmit = (e) => {
    e.preventDefault();
    const text = textBox.value.trim();
    if (!text) return;
    fetch('/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: nameBox.value, text })
    });
    textBox.value = '';
  };
</script>
</body>
</html>`;

// Send one message to every connected client.
function broadcast(msg) {
  const data = `data: ${JSON.stringify(msg)}\n\n`;
  for (const res of clients) res.write(data);
}

function post(msg) {
  history.push(msg);
  if (history.length > MAX_HISTORY) history.shift();
  broadcast(msg);
}

// Hosting proxies close connections that stay silent for a minute or so.
// A comment line every 25 seconds keeps each stream open (browsers ignore it).
setInterval(() => {
  for (const res of clients) res.write(': ping\n\n');
}, 25000);

const server = http.createServer((req, res) => {
  // 1. Serve the chat page
  if (req.method === 'GET' && req.url === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(PAGE);
  }

  // 2. A browser opens a never-ending stream to receive messages
  if (req.method === 'GET' && req.url === '/events') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive'
    });
    for (const msg of history) res.write(`data: ${JSON.stringify(msg)}\n\n`);
    clients.add(res);
    broadcast({ system: true, text: `Someone joined (${clients.size} online)` });
    req.on('close', () => {
      clients.delete(res);
      broadcast({ system: true, text: `Someone left (${clients.size} online)` });
    });
    return;
  }

  // 3. A browser sends a message
  if (req.method === 'POST' && req.url === '/send') {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 2000) req.destroy();   // refuse huge messages
    });
    req.on('end', () => {
      try {
        const { name, text } = JSON.parse(body);
        const clean = (s, max) => String(s || '').trim().slice(0, max);
        if (!clean(text, 500)) throw new Error('empty');
        post({ name: clean(name, 20) || 'anonymous', text: clean(text, 500) });
        res.writeHead(204).end();
      } catch {
        res.writeHead(400).end('Bad message');
      }
    });
    return;
  }

  res.writeHead(404).end('Not found');
});

server.listen(PORT, () => console.log(`Chat server running on http://localhost:${PORT}`));
