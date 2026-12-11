# Copilot Agents

A standalone, browser-based personal workspace for GitHub Copilot. This project is independent from `vps-access` and keeps only the Copilot UI and the server-side helpers it needs.

## Features

- Chat with GitHub Copilot using the GitHub Copilot SDK.
- Manage multiple Copilot accounts and continue saved chats from the selected account.
- Review and approve command and MCP tool activity; optionally configure read-only or allow-all approval modes.
- Use scoped file tools, a headless browser, MCP connectors, persistent memory, and interactive visualizations.
- Cache chat history and images locally in IndexedDB. Previously cached chats can be viewed offline; sending messages and other server actions require a connection.
- Install the web app as a PWA in supported browsers.

## Supported platforms

- **Server:** Linux. The current server implementation uses `/root` as its default filesystem scope and is configured for a Linux deployment.
- **Node.js:** `20.19.x` or `22.12.0` and later versions, as declared in `package.json`.
- **Browser:** A modern browser with JavaScript, IndexedDB, and Service Worker support. Chromium-based browsers are the primary tested target. PWA installation and offline asset caching require HTTPS, except on `localhost`.

The server uses `better-sqlite3` and Playwright/Chromium. Install dependencies on the target machine and follow Playwright's Linux browser requirements if Chromium is not already available. Windows and macOS server deployments are not currently supported.

## Requirements

- A supported Node.js version and npm.
- A GitHub Copilot account.
- Network access for Copilot login, chat, and server-backed actions.
- PM2 installed globally only if using the PM2 instructions below.

## Quick start

Clone the repository and install dependencies:

```sh
git clone https://github.com/reyhanaarch64/copilot-agents.git
cd copilot-agents
npm ci
```

Create a private application bearer token. This token protects access to the web app and is separate from the GitHub Copilot login performed in the UI:

```sh
install -d -m 700 "$HOME/.copilot-agents"
openssl rand -hex 32 > "$HOME/.copilot-agents/token.txt"
chmod 600 "$HOME/.copilot-agents/token.txt"
```

Start the server:

```sh
npm start
```

Open <http://localhost:7777>, enter the application token, then sign in to GitHub Copilot using the device-code flow in the UI.

The default listener is `localhost:7777`. To set options on the command line:

```sh
npm start -- --host=127.0.0.1 --port=7777 --scope=root
```

You can also configure the host and port with environment variables:

```sh
COPILOT_HOST=127.0.0.1 COPILOT_PORT=7777 npm start
```

## Run with PM2

Install PM2 globally if needed:

```sh
npm install --global pm2
```

Start the configured service and save the PM2 process list:

```sh
pm2 start ecosystem.config.js
pm2 save
```

The PM2 configuration listens on `0.0.0.0:7777` with `--scope=root`, making it reachable from other devices allowed by the host firewall. To recreate this named PM2 process after changing configuration, use `npm run up`; this command deletes any existing PM2 process named `copilot-agents` before starting it again.

Useful commands:

```sh
pm2 status
pm2 logs copilot-agents
pm2 restart copilot-agents
pm2 stop copilot-agents
```

To restore PM2 processes after a machine reboot, configure PM2 startup for your Linux service manager, then run `pm2 save`.

## Configuration and data

- `COPILOT_HOST` and `COPILOT_PORT` set the listener; command-line `--host` and `--port` options take precedence.
- `--scope=root` is the default and limits filesystem tools to `/root`, subject to additional application protections. `--scope=full` expands the filesystem scope to `/` and lets commands run with the server process's operating-system permissions. Use it only when that level of access is intended.
- Application data, settings, chat databases, uploads, MCP configuration, and the application token are stored under `~/.copilot-agents/`.
- The app may migrate older data from `~/.vpsacc-copilot-standalone/` on first startup. It does not modify the user's separate `~/.copilot/` directory.
- The UI supports multiple Copilot accounts. Each account's CLI authentication home is isolated; saving a Copilot token requires explicit consent in the UI.

## Network and security

Keep the application token private. Do not expose the service directly to an untrusted network. When remote access is needed, use a trusted network boundary, firewall, and HTTPS reverse proxy. The bearer token is still required. In `--scope=full` mode, the agent can access files and run commands according to the server process's permissions.

## Offline behavior

After the app has been opened online, the browser can show cached chat history and cached images while offline. Chat sending, approvals, tool execution, and other operations that require the server are unavailable until connectivity returns. Browser storage can be evicted, so local cache should not be treated as a backup.

## Development

Run the test suite with:

```sh
npm test
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for contribution guidelines.

## License

This project is distributed under the MIT License. See [LICENSE](LICENSE).
