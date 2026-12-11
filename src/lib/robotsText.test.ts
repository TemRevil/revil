import { describe, expect, it } from 'vitest';
import { robotsText } from './robotsText';

describe('robotsText', () => {
    const lines = robotsText().split('\n');

    it('declares the content signals inside the group that allows crawling', () => {
        const group = lines.slice(lines.indexOf('User-agent: *'), lines.indexOf(''));
        expect(group).toContain('Content-Signal: search=yes, ai-input=yes, ai-train=no');
        expect(group).toContain('Allow: /');
    });

    it('keeps the sitemap', () => {
        expect(lines).toContain('Sitemap: https://temrevil.com/sitemap.xml');
    });
});
