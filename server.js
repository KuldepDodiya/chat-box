const express = require("express");
const http = require("http");
const { WebSocketServer } = require("ws");
const path = require("path");

const PORT = 3000;

const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ server });

// In-memory "database" - same shape as the DynamoDB tables in the AWS version.
// Restarting the server clears this, which is fine for local testing.
const connections = new Map(); // ws -> { username }
const messages = []; // { timestamp, username, text }

// Serve the frontend file directly, so you don't need a separate static server.
app.use(express.static(path.join(__dirname, "public")));

// Mirrors the getHistory Lambda: GET /history returns the last 50 messages.
app.get("/history", (req, res) => {
  res.json({ messages: messages.slice(-50) });
});

wss.on("connection", (ws, req) => {
  // Mirrors onConnect: read ?name= from the query string.
  const url = new URL(req.url, `http://${req.headers.host}`);
  const username = url.searchParams.get("name") || `guest-${Math.floor(Math.random() * 10000)}`;
  connections.set(ws, { username });
  console.log(`[connect] ${username} (${connections.size} online)`);

  ws.on("message", (raw) => {
    // Mirrors sendMessage: parse {"action":"sendMessage","text":"..."}
    let payload;
    try {
      payload = JSON.parse(raw.toString());
    } catch (err) {
      return;
    }
    if (payload.action !== "sendMessage" || !payload.text || !payload.text.trim()) return;

    const message = {
      timestamp: Date.now(),
      username: connections.get(ws).username,
      text: payload.text.trim(),
    };
    messages.push(message);
    console.log(`[message] ${message.username}: ${message.text}`);

    // Broadcast to every connected client, same as the Lambda's fan-out loop.
    const frame = JSON.stringify({ type: "message", message });
    for (const client of wss.clients) {
      if (client.readyState === client.OPEN) client.send(frame);
    }
  });

  ws.on("close", () => {
    const user = connections.get(ws);
    connections.delete(ws);
    console.log(`[disconnect] ${user ? user.username : "unknown"} (${connections.size} online)`);
  });
});

server.listen(PORT, () => {
  console.log(`\nLocal chat server running:`);
  console.log(`  Open http://localhost:${PORT} in your browser`);
  console.log(`  Open it in a second tab to chat with yourself\n`);
});
