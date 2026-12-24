#!/bin/sh
# The accounts the services use, set at every deploy, then stops. People sign
# in to Kibana with their own, made by an administrator (docs/OPERATIONS.md,
# Logs). Each call replaces the previous state: running it again changes
# nothing, and a password changed in the root .env is applied.
set -e
ES=http://elasticsearch:9200

# Healthy before its security index is ready: wait until elastic can sign in.
i=0
until curl -fsS -o /dev/null -u "elastic:$ELASTIC_PASSWORD" "$ES/_security/_authenticate"; do
  i=$((i + 1))
  if [ "$i" -ge 60 ]; then echo "elastic cannot sign in: is ELASTIC_PASSWORD right?"; exit 1; fi
  sleep 2
done

call() {
  curl -fsS -u "elastic:$ELASTIC_PASSWORD" -X "$1" "$ES/$2" \
    -H 'Content-Type: application/json' -d "$3" > /dev/null
  echo "$1 $2"
}

# Kibana's own link to Elasticsearch.
call POST _security/user/kibana_system/_password "{\"password\": \"$KIBANA_SYSTEM_PASSWORD\"}"

# The services: their search indices, not the logs.
call PUT _security/role/service_hub '{
  "indices": [{ "names": ["repairers", "devices", "device_models"], "privileges": ["all"] }]
}'
call PUT _security/user/service_hub "{\"password\": \"$ES_SERVICE_PASSWORD\", \"roles\": [\"service_hub\"]}"

# Fluentd writes the logs and reads none of them.
call PUT _security/role/fluentd '{
  "cluster": ["monitor"],
  "indices": [{
    "names": ["api-gateway-*", "repair-monitor-*"],
    "privileges": ["create_index", "index", "auto_configure"]
  }]
}'
call PUT _security/user/fluentd "{\"password\": \"$FLUENTD_ES_PASSWORD\", \"roles\": [\"fluentd\"]}"
