#!/bin/bash

# Port number to check
PORT=3001
APP_DIR="/home/truemargin/htdocs/truemargin.space"
LOG_DIR="/home/truemargin/logs"
LOG_FILE="$LOG_DIR/node-app.log"

# Ensure log directory exists
mkdir -p "$LOG_DIR"

# Navigate to app directory
cd "$APP_DIR" || exit 1

# Check if port is in use
if ! lsof -i :$PORT > /dev/null; then
    echo "$(date '+%Y-%m-%d %H:%M:%S') - [Keep-Alive] Port $PORT is down. Starting application..." >> "$LOG_FILE"
    
    # Start the app in the background, redirecting output to the log file
    # We use nohup and detach it so it survives terminal closures
    nohup node app.js >> "$LOG_FILE" 2>&1 &
    
    # Give it a second to start and verify
    sleep 2
    if lsof -i :$PORT > /dev/null; then
        echo "$(date '+%Y-%m-%d %H:%M:%S') - [Keep-Alive] Application started successfully." >> "$LOG_FILE"
    else
        echo "$(date '+%Y-%m-%d %H:%M:%S') - [Keep-Alive] Failed to start application." >> "$LOG_FILE"
    fi
else
    # Application is already running, do nothing
    :
fi
