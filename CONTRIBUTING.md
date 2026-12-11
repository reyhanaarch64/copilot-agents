# Contributing

Thanks for considering a contribution to Copilot Agents.

## Before you start

- Open an issue for larger features or behavior changes so the scope can be discussed first.
- Search existing issues and pull requests before starting duplicate work.
- Keep changes focused and follow existing project patterns.

## Development setup

Use a supported Node.js version (`20.19.x` or `22.12.0+`), install dependencies, and create a local application token as described in the README:

```sh
npm ci
npm test
```

Run the app locally with `npm start`. GitHub Copilot login and server-backed features require network access.

## Pull requests

- Explain the problem and the behavior changed.
- Include focused tests for new behavior or bug fixes.
- Run `npm test` and any relevant syntax or browser checks before submitting.
- Update README or SPEC documentation when user-facing behavior or setup changes.
- Keep unrelated formatting or refactoring out of the pull request.

## Security and private data

Never commit application tokens, Copilot credentials, `.env` files, chat data, uploads, or other private information. Do not include real secrets in tests, screenshots, logs, or issue reports. Report security issues privately to the repository owner rather than opening a public issue with exploit details.

## License

By submitting a contribution, you agree that it is provided under the project's [MIT License](LICENSE).
