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

# Register 'claude' as a global command (wraps node dist/cli.js)
RUN printf '#!/bin/bash\nnode /app/dist/cli.js "$@"' > /usr/local/bin/claude && chmod +x /usr/local/bin/claude

# Set working directory to /app
WORKDIR /app

# Default command
CMD ["claude", "--version"]
