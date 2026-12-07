# Local development chain (Hardhat node). Test accounts only: never expose this to the internet.
FROM node:22-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY hardhat.config.js ./
EXPOSE 8545
CMD ["npx", "hardhat", "node", "--hostname", "0.0.0.0", "--port", "8545"]
