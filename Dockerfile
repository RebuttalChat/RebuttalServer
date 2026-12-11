FROM node:25-alpine3.22 AS server
WORKDIR /app
RUN apk add --no-cache python3 py3-pip make g++ libunwind-dev
COPY package.json yarn.lock ./
COPY protocol/ ./protocol
COPY storage/ ./storage
RUN yarn install --frozen-lockfile \
    && yarn run build-protocol-iface \
    && yarn run build-storage-iface \
    && yarn install --production --prefer-offline --frozen-lockfile

FROM node:25-alpine3.22 AS webapp
WORKDIR /app/webapp
COPY webapp/ .
RUN yarn install --frozen-lockfile && yarn run build

FROM node:25-alpine3.22 AS runner
WORKDIR /app
ENV NODE_ENV=production
RUN apk add --no-cache libunwind
COPY --from=server /app/node_modules ./node_modules
COPY --from=server /app/protocol ./protocol
COPY --from=server /app/storage ./storage
COPY --from=webapp /app/webapp/dist ./webapp/dist

COPY index.ts server.ts events.ts types.ts totp.ts config.ts tsconfig.json package.json ./
COPY plugin/ ./plugin
COPY handler/ ./handler
COPY invite/ ./invite
EXPOSE 9000
RUN mkdir -p /app/uploads && chown -R node:node /app
USER node
CMD ["node", "index.ts"]
