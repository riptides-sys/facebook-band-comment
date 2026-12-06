#!/bin/sh
# Local test (run the bot with DRY_RUN=true first).
# Usage: sh test.sh comment      -> fake comment on your post
#        sh test.sh "Yes we are" -> fake Messenger reply from that same person
SECRET="${APP_SECRET:-test-secret}"
if [ "${1:-comment}" = "comment" ]; then
  BODY='{"object":"page","entry":[{"id":"123","changes":[{"field":"feed","value":{"item":"comment","verb":"add","comment_id":"123_456","post_id":"123_789","from":{"id":"999","name":"Jamie Rivera"},"message":"Interested! How do I book?"}}]}]}'
else
  BODY='{"object":"page","entry":[{"id":"123","messaging":[{"sender":{"id":"psid_999"},"recipient":{"id":"123"},"message":{"mid":"m1","text":"'"$1"'"}}]}]}'
fi
SIG="sha256=$(printf '%s' "$BODY" | openssl dgst -sha256 -hmac "$SECRET" | sed 's/^.* //')"
curl -s -X POST "http://localhost:${PORT:-3000}/webhook" \
  -H "Content-Type: application/json" -H "X-Hub-Signature-256: $SIG" -d "$BODY"
echo
