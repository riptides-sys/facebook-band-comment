# Facebook Page Comment Bot

When someone comments on your Facebook Page post, the bot:
1. Replies under their comment (for example, "Thanks Jamie! Just sent you a message 📩")
2. Sends them a private Messenger message with your details or link

Facebook allows **one** private message per comment, and only within **7 days** of the comment. If the person writes back, the Messenger conversation is open and you can keep replying from your Page inbox.

---

## 1. Create a Meta app (about 15 minutes)
1. Go to **developers.facebook.com**, then **My Apps → Create App → Business** type.
2. Add the **Messenger** and **Webhooks** products.
3. Under **App settings → Basic**, copy the **App Secret**.
4. Link your Facebook Page and generate a **Page Access Token**. You need these permissions:
   - `pages_manage_engagement` (public replies)
   - `pages_messaging` (private messages)
   - `pages_read_engagement`, `pages_manage_metadata` (to receive comments)
5. Find your **Page ID** under Page → About → Page transparency (or in the app dashboard).

## 2. Host the bot
It needs a public HTTPS address. Any Node host works: Render, Railway, Fly.io, or a small VPS.
- Upload `bot.js`. The start command is `node bot.js` (needs Node 18 or newer, no packages).
- Set these environment variables:

| Variable | Required | What it is |
|---|---|---|
| `PAGE_ID` | yes | Your Page's ID |
| `PAGE_ACCESS_TOKEN` | yes | Token from step 1 |
| `APP_SECRET` | yes | App Secret from step 1 |
| `VERIFY_TOKEN` | yes | Any password you invent, for example `my-bot-secret-42` |
| `PUBLIC_REPLY` | no | The public comment reply. `{first_name}` is replaced with their first name. |
| `PRIVATE_MESSAGE` | no | The private message text, including your link |
| `POST_IDS` | no | Only respond on these posts (comma-separated). Blank means all posts. |
| `KEYWORDS` | no | Only respond if the comment contains a word such as `info,book,interested`. Blank means every comment. |
| `FORM_LINK` | yes, for the form step | The link to your form |
| `YES_MESSAGE` | no | Sent when they answer yes. Default: "Awesome! Please fill out this form: {form_link}" |
| `DRY_RUN` | no | `true` logs what it would send without sending anything |

## 3. Connect the webhook
In the app, go to **Webhooks → Page → Subscribe**:
- Callback URL: `https://YOUR-HOST/webhook`
- Verify token: the same `VERIFY_TOKEN` you chose
- Subscribe to the **feed** field (comments) and the **messages** field (their replies), then subscribe your Page to the app.

## How the conversation goes
1. Someone comments → public reply + private message: "Are you a band? Do you want to book with us?"
2. They answer "yes" (or "yeah", "yep", "sure", "we are"…) → the bot sends the form link, once.
3. Any other answer is left in your Page inbox for you to handle.

The bot remembers who it asked in `asked.json` next to `bot.js`. On hosts that wipe files when you redeploy, people asked before the redeploy won't get the automatic form reply.

## 4. Test, then go live
- While the app is in **Development mode**, only people with a role on the app (you, and testers you add) trigger the bot. Comment on your post from your own account to test it.
- To respond to the public, switch the app to **Live** and request **Advanced Access** for the permissions above through Meta's **App Review**. Meta reviews the request, which usually takes several days.

## Built-in safety behavior
- Ignores the Page's own comments and replies-to-replies, so it can't loop.
- Never answers the same comment twice.
- Rejects any request not signed by Facebook.

## Local test
```sh
PAGE_ID=123 PAGE_ACCESS_TOKEN=x APP_SECRET=test-secret VERIFY_TOKEN=vt DRY_RUN=true node bot.js
sh test.sh comment   # in a second terminal: sends a fake comment
sh test.sh "Yes!"    # then a fake "yes" reply from the same person
```
