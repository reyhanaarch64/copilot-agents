'use strict';

module.exports = {
  apps: [{
    name: 'copilot-agents',
    script: 'copilot-server.js',
    cwd: __dirname,
    args: '--host=0.0.0.0 --port=7777 --scope=root',
    max_memory_restart: '250M',
    autorestart: true
  }]
};
