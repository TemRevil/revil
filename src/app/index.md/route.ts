import { llmsText } from '../../lib/llmsText';

export const dynamic = 'force-static';

// The homepage as Markdown, for a client that asks for it (`Accept: text/markdown`;
// deploy/hostinger/.htaccess maps that request for "/" to this file). The homepage's
// real content is drawn by JavaScript, so this is the same text llms.txt carries.
export function GET() {
    return new Response(llmsText(), { headers: { 'Content-Type': 'text/markdown; charset=utf-8' } });
}
