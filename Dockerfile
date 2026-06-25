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

# Register global commands
RUN printf '#!/bin/bash\n/app/claude/dist/claude "$@"' > /usr/local/bin/claude && chmod +x /usr/local/bin/claude
RUN printf '#!/bin/bash\n/app/mcc/dist/mcc "$@"' > /usr/local/bin/mcc && chmod +x /usr/local/bin/mcc

# Set working directory
WORKDIR /app/claude

# Default command
CMD ["claude", "--version"]
