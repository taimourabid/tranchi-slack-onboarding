// Tranchi onboarding: GHL webhook -> Slack client channel + Slack Connect invite
// No dependencies. Node 18+ (uses built-in fetch).

const http = require("http");

const {
  SLACK_BOT_TOKEN,                // xoxb-... from your Slack app
  WEBHOOK_SECRET,                 // any long random string; GHL sends it in a header
  INTERNAL_USER_IDS = "U08DJKYEQ9W,U08D8G28789,U08ES1L3MV3", // Taimour, Deeb, Marc
  CHANNEL_PREFIX = "tranchi-ai-x-",
  PRIVATE_CHANNEL = "true",
  PORT = 3000,
} = process.env;

if (!SLACK_BOT_TOKEN || !WEBHOOK_SECRET) {
  console.error("Missing SLACK_BOT_TOKEN or WEBHOOK_SECRET");
  process.exit(1);
}

async function slack(method, body) {
  const res = await fetch(`https://slack.com/api/${method}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${SLACK_BOT_TOKEN}`,
      "Content-Type": "application/json; charset=utf-8",
    },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!data.ok) {
    const err = new Error(`${method}: ${data.error}`);
    err.slackError = data.error;
    throw err;
  }
  return data;
}

// Slack channel names: lowercase, letters/numbers/hyphens/underscores, max 80 chars
function slugify(s) {
  return String(s || "")
    .normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

async function createChannel(clientName) {
  const base = (CHANNEL_PREFIX + slugify(clientName)).slice(0, 76).replace(/-+$/, "");
  for (let i = 1; i <= 20; i++) {
    const name = i === 1 ? base : `${base}-${i}`;
    try {
      const { channel } = await slack("conversations.create", {
        name,
        is_private: PRIVATE_CHANNEL === "true",
      });
      return channel;
    } catch (e) {
      if (e.slackError === "name_taken") continue; // two clients with same name
      throw e;
    }
  }
  throw new Error("Could not find a free channel name");
}

async function handle(payload) {
  // GHL standard webhook payload has contact fields at the top level;
  // custom data you add in the webhook action lands there too.
  const company = payload.company_name || payload.companyName;
  const fullName =
    payload.full_name ||
    [payload.first_name, payload.last_name].filter(Boolean).join(" ");
  const email = payload.email;
  const clientName = payload.client_name || company || fullName;

  if (!clientName) throw new Error("No client name in payload");
  if (!email) throw new Error("No client email in payload");

  const channel = await createChannel(clientName);

  await slack("conversations.invite", {
    channel: channel.id,
    users: INTERNAL_USER_IDS,
  });

  let connect = "sent";
  try {
    await slack("conversations.inviteShared", {
      channel: channel.id,
      emails: [email],
      external_limited: true, // client can't invite others or change channel settings
    });
  } catch (e) {
    connect = `failed: ${e.slackError || e.message}`;
    // Let the team know so someone can invite manually
    await slack("chat.postMessage", {
      channel: channel.id,
      text: `:warning: Couldn't send the Slack Connect invite to ${email} (${e.slackError || e.message}). Please invite them manually.`,
    }).catch(() => {});
  }

  return { channel: channel.name, channel_id: channel.id, email, connect_invite: connect };
}

http
  .createServer((req, res) => {
    if (req.method === "GET" && req.url === "/health") {
      res.writeHead(200).end("ok");
      return;
    }
    if (req.method !== "POST" || !req.url.startsWith("/ghl/onboarding")) {
      res.writeHead(404).end();
      return;
    }
    if (req.headers["x-webhook-secret"] !== WEBHOOK_SECRET) {
      res.writeHead(401).end("unauthorized");
      return;
    }
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", async () => {
      try {
        const payload = JSON.parse(raw || "{}");
        const result = await handle(payload);
        console.log("onboarding ok", result);
        res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(result));
      } catch (e) {
        console.error("onboarding failed", e.message);
        res.writeHead(500, { "Content-Type": "application/json" }).end(JSON.stringify({ error: e.message }));
      }
    });
  })
  .listen(PORT, () => console.log(`listening on ${PORT}`));
