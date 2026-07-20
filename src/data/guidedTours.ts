export const GUIDED_TOURS = {
  apexlint: {
    repoLabel: 'Apexlint',
    repoUrl: 'https://github.com/dallascrilley/apexlint-demo',
    steps: [
      {
        label: 'Paste ops code',
        body: 'Use Apex, Flow JSON, or an n8n workflow. Samples are editable, so this feels like a real review gate — not a screenshot.',
      },
      {
        label: 'Run the same rules locally or on the server',
        body: 'Check on server runs the same 16 rules on a live backend. No AI model decides whether the code is safe to ship.',
      },
      {
        label: 'Trace every finding',
        body: 'Each result names a rule ID, line, severity, and fix direction, with public pass/fail examples in the repo.',
      },
    ],
  },
} as const;
