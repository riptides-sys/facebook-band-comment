// Facebook Page comment bot
// When someone comments on your Page's post, it:
//   1) replies publicly under their comment, then
//   2) sends them a private Messenger message (a "private reply").
//
// No npm packages needed. Requires Node 18 or newer.
// Settings come from environment variables (see README.md).

const http = require("http");
const crypto = require("crypto");

const {
  PAGE_ID,
  PAGE_ACCESS_TOKEN,
  APP_SECRET,
  VERIFY_TOKEN,
  PORT = 3000,
  GRAPH_VERSION = "v24.0",
  // Optional: only respond on these posts (comma-separated post IDs). Blank = all posts.
  POST_IDS = "",
  // Optional: only respond when the comment contains one of these words (comma-separated). Blank = every comment.
  KEYWORDS = "",
  PUBLIC_REPLY = "Thanks {first_name}! Just sent you a message 📩",
  PRIVATE_MESSAGE = "Are you a band? Do you want to book with us?",
  // Sent when they answer "yes" to the private message. {form_link} is replaced with FORM_LINK.
  FORM_LINK = "https://docs.google.com/forms/d/e/1FAIpQLSc_64HMTcPU9cUAq5VZXwWu7vl82oUEIhsNmhsq-SXGQxdKPw/viewform",
  YES_MESSAGE = "Awesome! Please fill out this form: {form_link}",
  DRY_RUN = "false",
} = process.env;

const fs = require("fs");
const path = require("path");
// People the bot has asked "Are you a band?", saved to disk so a restart doesn't forget them.
const ASKED_FILE = path.join(__dirname, "asked.json");
let asked = {};
try { asked = JSON.parse(fs.readFileSync(ASKED_FILE, "utf8")); } catch {}
function saveAsked() {
  try { fs.writeFileSync(ASKED_FILE, JSON.stringify(asked)); } catch (e) { console.error("Couldn't save asked.json:", e.message); }
}

const YES_WORDS = /^(yes|yeah|yea|yep|yup|ya|y|sure|absolutely|definitely|of course|we are|i am|totally|for sure)\b/i;

for (const [k, v] of Object.entries({ PAGE_ID, PAGE_ACCESS_TOKEN, APP_SECRET, VERIFY_TOKEN })) {
  if (!v) {
    console.error(`Missing required setting: ${k}`);
    process.exit(1);
  }
}

// Ignore stray spaces or line breaks that sneak in when pasting the secret.
const SECRET = APP_SECRET.trim();
console.log(
  `APP_SECRET loaded: ${SECRET.length} characters` +
    (/^[0-9a-f]{32}$/i.test(SECRET) ? " (looks like a valid Meta App Secret)" : " — WARNING: a Meta App Secret is exactly 32 letters/numbers; this one isn't")
);

const postFilter = POST_IDS.split(",").map((s) => s.trim()).filter(Boolean);
const keywords = KEYWORDS.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
const dryRun = DRY_RUN === "true";
const handled = new Set(); // comment IDs already answered (Facebook can resend webhooks)

function fill(template, from) {
  const first = (from?.name || "").split(" ")[0] || "there";
  return template.replaceAll("{first_name}", first).replaceAll("{name}", from?.name || "there");
}

async function graphPost(path, body) {
  if (dryRun) {
    console.log("[dry run] POST", path, JSON.stringify(body));
    return { dry_run: true };
  }
  const res = await fetch(`https://graph.facebook.com/${GRAPH_VERSION}/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...body, access_token: PAGE_ACCESS_TOKEN }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`${path}: ${JSON.stringify(data.error || data)}`);
  return data;
}

function skipReason(v) {
  if (v.item !== "comment" || v.verb !== "add") return `not a new comment (${v.item}/${v.verb})`;
  if (!v.from) return "no commenter info (the commenter may not have a role on the app yet)";
  if (v.from.id === PAGE_ID) return "comment was posted AS THE PAGE — comment from your personal profile instead";
  if (v.parent_id && v.parent_id !== v.post_id) return "reply to another comment";
  // Accept either the full ID ("PAGEID_POSTID") or just the post's own number.
  if (postFilter.length && !postFilter.some((id) => v.post_id === id || v.post_id?.endsWith(`_${id}`)))
    return `post ${v.post_id} is not in POST_IDS (${POST_IDS})`;
  if (keywords.length) {
    const text = (v.message || "").toLowerCase();
    if (!keywords.some((k) => text.includes(k))) return "no keyword match";
  }
  if (handled.has(v.comment_id)) return "already answered";
  return null;
}

function shouldRespond(v) {
  const reason = skipReason(v);
  if (reason) console.log(`Skipped comment ${v.comment_id || ""}: ${reason}`);
  return !reason;
}

async function handleComment(v) {
  handled.add(v.comment_id);
  console.log(`New comment from ${v.from.name}: "${v.message || ""}"`);

  try {
    await graphPost(`${v.comment_id}/comments`, { message: fill(PUBLIC_REPLY, v.from) });
    console.log("  ✓ public reply posted");
  } catch (e) {
    console.error("  ✗ public reply failed:", e.message);
  }

  try {
    const sent = await graphPost(`${PAGE_ID}/messages`, {
      recipient: { comment_id: v.comment_id },
      message: { text: fill(PRIVATE_MESSAGE, v.from) },
      messaging_type: "RESPONSE",
    });
    // Messenger gives back the person's chat ID; remember it so we know a "yes" is an answer to our question.
    const psid = sent.recipient_id || (dryRun ? `psid_${v.from.id}` : null);
    if (psid) {
      asked[psid] = { name: v.from.name, at: Date.now(), answered: false };
      saveAsked();
    }
    console.log("  ✓ private message sent");
  } catch (e) {
    console.error("  ✗ private message failed:", e.message);
  }
}

// Someone replied in Messenger. If it's a "yes" to our band question, send the form.
async function handleMessage(event) {
  const psid = event.sender?.id;
  const text = (event.message?.text || "").trim();
  if (!psid || !text || event.message.is_echo) return; // ignore the Page's own messages
  const person = asked[psid];
  if (!person || person.answered) return; // not someone we asked, or already sent the form
  if (!YES_WORDS.test(text)) {
    console.log(`Reply from ${person.name} wasn't a yes ("${text}"); leaving it for you in the inbox.`);
    return;
  }
  try {
    await graphPost(`${PAGE_ID}/messages`, {
      recipient: { id: psid },
      message: { text: fill(YES_MESSAGE, { name: person.name }).replaceAll("{form_link}", FORM_LINK) },
      messaging_type: "RESPONSE",
    });
    person.answered = true;
    saveAsked();
    console.log(`  ✓ form sent to ${person.name}`);
  } catch (e) {
    console.error("  ✗ form message failed:", e.message);
  }
}

function validSignature(raw, header) {
  if (!header) return false;
  const expected = "sha256=" + crypto.createHmac("sha256", SECRET).update(raw).digest("hex");
  const a = Buffer.from(header);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, "http://localhost");

  // Facebook's one-time check when you register the webhook
  if (req.method === "GET" && url.pathname === "/webhook") {
    if (url.searchParams.get("hub.mode") === "subscribe" && url.searchParams.get("hub.verify_token") === VERIFY_TOKEN) {
      console.log("✓ Webhook verified by Facebook");
      res.writeHead(200).end(url.searchParams.get("hub.challenge"));
    } else {
      console.error("✗ Webhook verification failed: verify token doesn't match VERIFY_TOKEN");
      res.writeHead(403).end();
    }
    return;
  }

  if (req.method === "POST" && url.pathname === "/webhook") {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const raw = Buffer.concat(chunks);
      if (!validSignature(raw, req.headers["x-hub-signature-256"])) {
        console.error("✗ Webhook rejected: signature check failed. APP_SECRET in Render doesn't match your Meta app's App Secret.");
        res.writeHead(401).end();
        return;
      }
      res.writeHead(200).end("EVENT_RECEIVED"); // answer fast; work happens after
      let body;
      try { body = JSON.parse(raw); } catch { return; }
      console.log(`Webhook received from Facebook: ${JSON.stringify(body).slice(0, 300)}`);
      if (body.object !== "page") return;
      for (const entry of body.entry || []) {
        for (const change of entry.changes || []) {
          if (change.field === "feed" && shouldRespond(change.value)) handleComment(change.value);
        }
        for (const event of entry.messaging || []) {
          if (event.message) handleMessage(event);
        }
      }
    });
    return;
  }

  if (req.method === "GET" && url.pathname === "/") {
    res.writeHead(200).end("Comment bot is running.");
    return;
  }
  res.writeHead(404).end();
});

server.listen(PORT, () => console.log(`Comment bot listening on port ${PORT}${dryRun ? " (dry run)" : ""}`));
