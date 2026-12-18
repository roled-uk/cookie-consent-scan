# Contributing

Clone the repository and use Node.js 20 or newer. Install dependencies and Chromium, then try the CLI from the repository root:

```sh
npm ci
npx playwright install chromium
node bin/cookie-consent-scan.js --help
node bin/cookie-consent-scan.js example.com
```

Run the tests with:

```sh
npm test
```

This runs `node --test`. The suite uses a local HTTP server and mocked responses; it does not need a public website. CI runs the same command on Node.js 20, 22 and 24.

Follow the existing JavaScript style: ES modules, two-space indentation, single quotes and semicolons. Playwright is the runtime dependency. Use UK spelling in documentation and messages. There is no separate formatter or lint command.

Keep pull requests small, add or update tests for changed behaviour, and run the suite before submitting. Describe what changed, why and how you tested it. Use `example.com` in examples and remove credentials, personal data and private site details from reports.

For vulnerabilities, follow [SECURITY.md](SECURITY.md).
