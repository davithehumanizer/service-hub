#!/bin/sh
# Logs are kept 12 months (privacy policy): each daily index is deleted 365
# days after it was created. Run at every deploy; each call replaces the
# previous state, so running it again changes nothing.
set -e
ES=http://elasticsearch:9200

put() {
  curl -fsS -u "elastic:$ELASTIC_PASSWORD" -X PUT "$ES/$1" -H 'Content-Type: application/json' -d "$2"
  echo
}

put _ilm/policy/logs-12-months '{
  "policy": { "phases": { "delete": { "min_age": "365d", "actions": { "delete": {} } } } }
}'

# Only the lifecycle: the mappings stay dynamic, as they were without a template.
put _index_template/logs-12-months '{
  "index_patterns": ["api-gateway-*", "repair-monitor-*"],
  "priority": 10,
  "template": { "settings": { "index.lifecycle.name": "logs-12-months" } }
}'

# Indices made before the template.
put 'api-gateway-*,repair-monitor-*/_settings?allow_no_indices=true' '{
  "index.lifecycle.name": "logs-12-months"
}'
