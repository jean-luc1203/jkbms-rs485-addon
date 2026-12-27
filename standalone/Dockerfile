# Node-RED 5 requires Node >=22.9. Node 24 is also used for local validation.
FROM node:24-alpine

# Create directories and set ownership to existing node user
RUN mkdir -p /usr/src/node-red /data \
    && chown -R node:node /data \
    && chown -R node:node /usr/src/node-red

# Set working directory
WORKDIR /usr/src/node-red

# Copy Node-RED package manifest to install dependencies
COPY package.json package-lock.json /usr/src/node-red/
COPY LICENSE LICENSING.md PREMIUM_LICENSE.md COMMERCIAL_LICENSE.md /usr/src/node-red/

# Install dependencies declared in package.json
# npm 12 rejects legacy CLI flags (upstream issue #205). Pass the
# native build preference only to the serialport rebuild via environment.
RUN apk add --no-cache --virtual .build-dependencies \
    build-base \
    linux-headers \
    python3 \
    && npm ci \
        --no-audit \
        --no-fund \
        --no-update-notifier \
        --omit=dev \
    && npm_config_build_from_source=true npm rebuild @serialport/bindings-cpp \
    && npm cache clear --force \
    \
    && apk del --no-cache --purge .build-dependencies \
    && rm -fr \
        /root/.cache \
        /root/.npm \
        /root/.nrpmrc \
        /tmp/* \
    \
    && chown -R node:node /usr/src/node-red

# Create entrypoint.sh to call envoptions.js and run node-red main process
COPY standalone/entrypoint.sh /usr/src/node-red/entrypoint.sh
RUN chmod +x /usr/src/node-red/entrypoint.sh

# Script for generating /data/options.json based on the HA schema.
COPY standalone/envoptions.js config.yaml /usr/src/node-red/

# Generate exactly the same community flow as the HA image. Keep the pristine
# baseline and patch sources outside the Node-RED user directory.
COPY rootfs/etc/node-red/ /tmp/jkbms-build/
COPY community-versions.json /tmp/jkbms-build/community-versions.json
RUN node /tmp/jkbms-build/issue166-apply.cjs /tmp/jkbms-build/flows.json /data/flows.json --manifest /tmp/jkbms-build/community-versions.json \
    && cp /tmp/jkbms-build/config.js /tmp/jkbms-build/settings.js /data/ \
    && chown -R node:node /data \
    && rm -rf /tmp/jkbms-build

USER node

# Env variables
ENV NODE_PATH=/usr/src/node-red/node_modules:/data/node_modules \
    PATH=/usr/src/node-red/node_modules/.bin:${PATH} \
    FLOWS=flows.json

# Expose the listening port of node-red
EXPOSE 1880

# Set entry point for the container
ENTRYPOINT ["./entrypoint.sh"]

# Labels
LABEL \
    org.opencontainers.image.title="jkbms-rs485-standalone" \
    org.opencontainers.image.description="Standalone Docker image for running the JK-BMS RS485 and CAN bus integration with Home Assistant Docker."
