ARG BUILD_FROM=ghcr.io/hassio-addons/base:stable
# hadolint ignore=DL3006
FROM ${BUILD_FROM}

# Install the reviewed npm dependency graph, including transitive versions.
COPY package.json package-lock.json /opt/
COPY LICENSE LICENSING.md PREMIUM_LICENSE.md COMMERCIAL_LICENSE.md /opt/

# Set workdir
WORKDIR /opt

# Set shell
SHELL ["/bin/bash", "-o", "pipefail", "-c"]

# Setup base
# npm 12 rejects legacy CLI flags (upstream issue #205). Pass the
# native build preference only to the serialport rebuild via environment.
RUN apk update \
    && apk add --no-cache --upgrade \
        musl \
        musl-utils \
        musl-dev \
    && apk add --no-cache --virtual .build-dependencies \
        build-base \
        linux-headers \
        py3-pip \
        python3-dev \
    && apk add --no-cache \
        git \
        icu-data-full \
        nginx \
        nodejs \
        npm \
        openssh-client \
        patch \
        can-utils \
        iproute2 \
        bash \
        mosquitto-clients \
    && npm config set fetch-timeout 300000 \
    && npm config set fetch-retry-mintimeout 20000 \
    && npm config set fetch-retry-maxtimeout 120000 \
    && npm config set fetch-retries 5 \
    && npm config set registry https://registry.npmjs.org/ \
    && npm ci \
        --no-audit \
        --no-fund \
        --no-update-notifier \
        --omit=dev \
        --fetch-timeout=300000 \
        --fetch-retry-mintimeout=20000 \
        --fetch-retry-maxtimeout=120000 \
    && npm_config_build_from_source=true npm rebuild @serialport/bindings-cpp \
    && npm cache clear --force \
    && echo "StrictHostKeyChecking no" >> /etc/ssh/ssh_config \
    && apk del --no-cache --purge .build-dependencies \
    && rm -rf \
        /etc/nginx \
        /root/.cache \
        /root/.npm \
        /root/.nrpmrc \
        /tmp/*

# Copy root filesystem
COPY rootfs /
# The checked-in flow is the pristine 4.1.12 baseline. Materialize the
# already-authored community correction once, before the original #192 patch.
COPY community-versions.json /tmp/community-versions.json
RUN node /etc/node-red/issue166-apply.cjs /etc/node-red/flows.json /tmp/flows-community.json --manifest /tmp/community-versions.json \
    && mv /tmp/flows-community.json /etc/node-red/flows.json \
    && rm /tmp/community-versions.json
COPY issue192_patch.cjs /opt/issue192_patch.cjs
RUN node /opt/issue192_patch.cjs && rm /opt/issue192_patch.cjs

# Garantir les droits dans l'image Docker
RUN chmod +x \
    /etc/s6-overlay/s6-rc.d/init-customizations/run \
    /etc/s6-overlay/s6-rc.d/init-customizations/up \
    /etc/s6-overlay/s6-rc.d/init-customizations/type

# Health check
HEALTHCHECK --start-period=10m \
    CMD curl --fail http://127.0.0.1:1891 || exit 1

# Build arguments
ARG BUILD_ARCH
ARG BUILD_DATE
ARG BUILD_DESCRIPTION
ARG BUILD_NAME
ARG BUILD_REF
ARG BUILD_REPOSITORY
ARG BUILD_VERSION

ENV VERSION=${BUILD_VERSION}

# Labels
LABEL \
    io.hass.name="${BUILD_NAME}" \
    io.hass.description="${BUILD_DESCRIPTION}" \
    io.hass.arch="${BUILD_ARCH}" \
    io.hass.type="addon" \
    io.hass.version=${BUILD_VERSION} \
    maintainer="Adam Gasz (gaszu)" \
    org.opencontainers.image.title="${BUILD_NAME}" \
    org.opencontainers.image.description="${BUILD_DESCRIPTION}" \
    org.opencontainers.image.vendor="gaszu community fork" \
    org.opencontainers.image.authors="Jean-Luc Martinelli / SmartPhoton; addon framework: Home Assistant Community Add-ons; fork: Adam Gasz" \
    org.opencontainers.image.licenses="PolyForm-Noncommercial-1.0.0 (community); see LICENSE and separate component licenses" \
    org.opencontainers.image.url="https://github.com/gaszu/jkbms-rs485-addon" \
    org.opencontainers.image.source="https://github.com/${BUILD_REPOSITORY}" \
    org.opencontainers.image.documentation="https://github.com/${BUILD_REPOSITORY}/blob/main/README.md" \
    org.opencontainers.image.created=${BUILD_DATE} \
    org.opencontainers.image.revision=${BUILD_REF} \
    org.opencontainers.image.version=${BUILD_VERSION}
