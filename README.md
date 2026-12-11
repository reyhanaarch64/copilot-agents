# Copilot Agents

Standalone browser application for a personal GitHub Copilot agent. The project is independent from `vps-access`; it contains the Copilot service, its UI, and only the filesystem/auth helpers needed by those features.

## Run

Create `~/.copilot-agents/` with private permissions and put an application `token.txt` (at least 8 characters) there, then install dependencies and start the app:

```sh
npm ci
npm start
```

The default listener is `localhost:7777`. Configure it using `COPILOT_HOST` and `COPILOT_PORT`, or `--host` and `--port`. `--scope=root` is the default; `--scope=full` gives the agent access according to the server process permissions and runs commands without the filesystem sandbox.

For the current network listener, start it with:

```sh
npm start -- --host=0.0.0.0 --port=7777 --scope=root
```

Or use PM2 with `npm run up`. The PM2 configuration binds to `0.0.0.0:7777`.

The web UI requires `~/.copilot-agents/token.txt`. GitHub Copilot account login is a separate device-code flow in the UI and can be cancelled while running. With explicit consent, the Copilot CLI stores its token as plaintext in the selected account's home; this does not require a system keychain/keyring or D-Bus. Account homes and token settings are private to the user running the service. Application settings, chats, credentials, uploads, MCP connectors, indexes, and memory all live under `~/.copilot-agents/`. The UI supports up to ten Copilot accounts and switches only when selected; each account's CLI auth home is isolated under `accounts/<account-id>/` (the primary account uses the shared home). Deleting the active secondary account switches back to the primary account.

On first startup, existing data from `~/.vpsacc-copilot-standalone/` and a project-root `token.txt` are moved into the new home without overwriting conflicting files. The user's separate `~/.copilot/` directory is not modified.

When binding to a public or LAN interface, protect access with a trusted network boundary and HTTPS reverse proxy. The app still requires its bearer token.
