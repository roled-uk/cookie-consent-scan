# cookie-consent-scan

[![CI](https://github.com/roled-uk/cookie-consent-scan/actions/workflows/ci.yml/badge.svg)](https://github.com/roled-uk/cookie-consent-scan/actions/workflows/ci.yml) [![Licence: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

Cookie Consent Scan helps developers and agencies find cookies and trackers that appear before a visitor interacts with a page. It opens each URL in a fresh headless Chromium context and reports what it observes, helping teams investigate their consent setup.

- Classifies cookies by name or known tracker domain and reports their domain, expiry and security flags.
- Groups recognised tracker requests and counts them, omitting query strings and fragments.
- Lists local and session storage keys from the final page's main frame. Cookie and storage values are never output.
- Reports a result for each page and a summary in text, JSON or Markdown.

## Usage

Node.js 20 or newer is required. Install Chromium once, then run the scanner directly from GitHub:

```sh
npx playwright install chromium
npx github:roled-uk/cookie-consent-scan#v1.0.0 example.com
```

Supply one or more HTTP or HTTPS URLs; bare hosts use HTTPS. Pages are scanned sequentially, each in a separate browser context. The scanner waits for the load event and then waits five seconds by default, without clicking, scrolling or otherwise interacting.

A GitHub Actions workflow can write a Markdown report to the job summary:

```yaml
name: Cookie consent scan
on: [workflow_dispatch]
permissions:
  contents: read
jobs:
  scan:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/setup-node@v7
        with:
          node-version: 24
      - run: npm install --no-save github:roled-uk/cookie-consent-scan#v1.0.0
      - run: npx playwright install --with-deps chromium
      - run: npx cookie-consent-scan example.com --markdown >> "$GITHUB_STEP_SUMMARY"
```

| Option | Description |
| --- | --- |
| `--json` | Output JSON. |
| `--markdown` | Output a Markdown report; cannot be combined with `--json`. |
| `--wait MS` | Wait after load in milliseconds; default `5000`, minimum `0`. |
| `--timeout MS` | Navigation timeout in milliseconds; default `30000`, minimum `1`. |
| `--user-agent UA` | Override Playwright's default user agent. |
| `--fail-on LEVEL` | Set the exit threshold to `fail`, `warn` or `none`; default `fail`. |
| `--help` | Show help. |
| `--version` | Show the version. |

Both time values must be whole numbers no greater than `2147483647`.

Illustrative text output (actual findings vary):

```text
FAIL https://example.com/

Final URL: https://example.com/ (HTTP 200)

Cookies

analytics:
- _ga | .example.com | session | secure=true httpOnly=false sameSite=Lax

Tracker requests
None

Storage keys
local: preferences
session: None

Summary: 0 PASS, 0 WARN, 1 FAIL, 0 ERROR
```

## Results and exit codes

Cookie categories are `necessary`, `consent`, `analytics`, `advertising`, `functional` and `unclassified`. Current rules do not assign `functional`. Recognised requests are categorised as `analytics`, `advertising`, `tag-manager` or `cookieless-analytics`.

- **PASS:** none of the conditions below applies.
- **WARN:** an unclassified third-party cookie or a tag-manager request was observed, with no FAIL or ERROR.
- **FAIL:** an analytics or advertising cookie or recognised request was observed, with no ERROR.
- **ERROR:** an error occurred while scanning or closing the page context.

An HTTP error status alone does not cause an ERROR or FAIL. Storage keys and cookieless analytics requests do not affect the result. Third-party detection uses an approximation of registrable domains, so some domains may be classified incorrectly.

Exit code **0** means the threshold was not reached; **1** means it was reached; **2** means invalid usage or a startup or processing error. The default `fail` threshold includes FAIL and ERROR; `warn` also includes WARN. `none` always returns 0 for page results, including ERROR.

## Limitations

The tool reports what is set before any interaction. Whether that is lawful depends on the jurisdiction and its exemptions: for example, UK law allows some analytics cookies without consent under conditions such as clear information and an opt-out. It is an audit aid, not legal advice.

The tracker and cookie lists are deliberately small and easy to extend in [src/trackers.js](src/trackers.js); classification is a heuristic, not proof of purpose. Sites may behave differently for headless browsers or by region. Only supplied pages and the final main frame's storage are inspected; findings can depend on the wait time and browser policies.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for setup and tests.

## Security

See [SECURITY.md](SECURITY.md) for vulnerability reporting.

## Licence

[MIT](LICENSE).
