import { describe, expect, it } from 'vitest';
import { parsePublicGitHubRepoUrl } from './github.js';

describe('parsePublicGitHubRepoUrl SSRF protection', () => {
  it('accepts valid https://github.com/{owner}/{repo} URLs', () => {
    expect(parsePublicGitHubRepoUrl('https://github.com/vercel/next.js')).toEqual({
      owner: 'vercel',
      repo: 'next.js',
    });
    expect(parsePublicGitHubRepoUrl('https://github.com/acme/demo-app.git')).toEqual({
      owner: 'acme',
      repo: 'demo-app',
    });
    expect(parsePublicGitHubRepoUrl('https://github.com/acme/demo/')).toEqual({
      owner: 'acme',
      repo: 'demo',
    });
  });

  it('rejects non-github hosts, http, userinfo, query strings, ports, and subpaths', () => {
    const rejected = [
      'http://github.com/acme/demo',
      'https://evil.example/acme/demo',
      'https://github.com.evil.example/acme/demo',
      'https://127.0.0.1/acme/demo',
      'https://user:pass@github.com/acme/demo',
      'https://github.com:8443/acme/demo',
      'https://github.com/acme/demo?ref=main',
      'https://github.com/acme/demo#readme',
      'https://github.com/acme/demo/tree/main',
      'https://github.com/acme',
      'file:///etc/passwd',
      'not-a-url',
    ];
    for (const url of rejected) {
      expect(parsePublicGitHubRepoUrl(url), url).toBeNull();
    }
  });
});
