'use client'
import { useEffect } from 'react'
import App from '../home/App'
import { registerWebMcpTools } from '../lib/webmcp'

// Prerendered: the build writes the hero and the section frame into index.html, and the
// browser hydrates it. Anything that needs the browser (its storage, the screen size,
// the address) is read just after hydration, before the first paint (see App's start).
export default function HomeApp() {
  // WebMCP: read-only tools for the browser's agent (lib/webmcp.ts). Nothing happens
  // where the browser has no WebMCP.
  useEffect(() => registerWebMcpTools(), [])
  return <App />
}
