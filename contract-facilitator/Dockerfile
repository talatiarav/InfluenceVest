# syntax=docker/dockerfile:1
FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/dist ./dist
# The runtime compiler reads the Solidity sources next to dist/
COPY --from=build /app/src/contracts ./src/contracts
USER node
EXPOSE 3002
CMD ["node", "dist/server.js"]
