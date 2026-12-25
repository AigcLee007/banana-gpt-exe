// Only for explicitly enabled development builds. These exact site IDs completed
// S0 native streams and tool round trips. The release catalog remains independent.
module.exports = [
  { modelId: 'claude-sonnet-5-6', displayName: 'Claude Sonnet 5.6', protocol: 'messages', engines: ['general'] },
  { modelId: 'gemini-4-neon', displayName: 'Gemini 4 Neon', protocol: 'gemini', engines: ['general'] },
  { modelId: 'gpt-6.3-astra', displayName: 'GPT-6.3 Astra', protocol: 'responses', engines: ['general', 'codex'] },
].map(item => ({ ...item, capabilities: ['text', 'stream', 'tools'] }))
