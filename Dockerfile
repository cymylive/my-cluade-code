FROM node:20-slim

# Install system dependencies
# git is required because Claude Code integrates with Git.
# curl and unzip are needed for Bun.
# ca-certificates is required for HTTPS requests.
RUN apt-get update && apt-get install -y \
    curl \
    unzip \
    git \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*

# Install Bun globally
RUN npm install -g bun

# Set working directory to /app
WORKDIR /app

# Default command: build and run version check
CMD ["node", "dist/cli.js", "--version"]
