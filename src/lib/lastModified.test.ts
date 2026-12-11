import { describe, expect, it } from 'vitest';
import { lastModified, newest } from './lastModified';

const fake = (shallow: string, log: string | Error) => (args: string[]) => {
    if (args[0] === 'rev-parse') return shallow;
    if (log instanceof Error) throw log;
    return log;
};

describe('lastModified', () => {
    it('is the date of the newest commit touching the paths', () => {
        expect(lastModified(['src/app/page.tsx'], fake('false', '2026-11-02'))).toBe('2026-11-02');
    });

    it('is unknown in a shallow clone, where every path would get the clone commit\'s date', () => {
        expect(lastModified(['a'], fake('true', '2026-12-11'))).toBeUndefined();
    });

    it('is unknown when the paths have no history', () => {
        expect(lastModified(['nope'], fake('false', ''))).toBeUndefined();
    });

    it('is unknown, not a thrown build error, when git is missing', () => {
        expect(lastModified(['a'], fake('false', new Error('ENOENT')))).toBeUndefined();
    });

    it('asks git about exactly the paths it was given', () => {
        let seen: string[] = [];
        lastModified(['x', 'y'], (args) => { if (args[0] === 'log') seen = args; return args[0] === 'rev-parse' ? 'false' : '2026-01-01'; });
        expect(seen.slice(seen.indexOf('--') + 1)).toEqual(['x', 'y']);
    });
});

describe('newest', () => {
    it('picks the latest known date', () => {
        expect(newest('2026-10-26', undefined, '2026-11-02')).toBe('2026-11-02');
        expect(newest(undefined)).toBeUndefined();
    });
});
