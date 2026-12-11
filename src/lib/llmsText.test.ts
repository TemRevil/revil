import { describe, expect, it } from 'vitest';
import { llmsFullText, llmsText } from './llmsText';
import { PAGE_LINKS } from './pageLinks';

describe('llmsText', () => {
    it('is Markdown, headed by the name', () => {
        expect(llmsText().startsWith('# Tem Revil\n')).toBe(true);
    });

    it('links every about, contact and legal page, in both texts', () => {
        for (const text of [llmsText(), llmsFullText()]) {
            for (const { href } of PAGE_LINKS) expect(text).toContain(`https://temrevil.com${href}`);
        }
    });
});
