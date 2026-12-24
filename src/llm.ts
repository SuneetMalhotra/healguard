import { spawn } from 'child_process';

/**
 * Minimal LLM interface. healguard never needs a specific vendor: any client
 * that turns a prompt into text works. Three are provided.
 */
export interface LLMClient {
  name: string;
  complete(prompt: string, opts?: { temperature?: number; maxTokens?: number }): Promise<string>;
}

/** What the server said went wrong, e.g. a retired model or a rejected parameter. */
async function httpError(who: string, res: Response): Promise<Error> {
  const body = await res.text().catch(() => '');
  return new Error(`${who}: HTTP ${res.status}${body ? ` ${body.replace(/\s+/g, ' ').slice(0, 200)}` : ''}`);
}

/** Anthropic Messages API via fetch (ANTHROPIC_API_KEY). `temperature` is not sent: current Claude models reject it. */
export class AnthropicClient implements LLMClient {
  name: string;
  constructor(private model = process.env.HEALGUARD_LLM_MODEL || 'claude-sonnet-5-6', private apiKey = process.env.ANTHROPIC_API_KEY) {
    this.name = `anthropic:${model}`;
    if (!apiKey) throw new Error('AnthropicClient: ANTHROPIC_API_KEY is not set');
  }
  async complete(prompt: string, opts: { temperature?: number; maxTokens?: number } = {}): Promise<string> {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': this.apiKey!, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({
        model: this.model,
        max_tokens: opts.maxTokens ?? 4000, // includes the model's thinking
        messages: [{ role: 'user', content: prompt }],
      }),
    });
    if (!res.ok) throw await httpError('AnthropicClient', res);
    const data: any = await res.json();
    if (data.stop_reason === 'refusal' || data.stop_reason === 'max_tokens') throw new Error(`AnthropicClient: no complete answer (stop_reason: ${data.stop_reason})`);
    return (data.content || []).map((c: any) => c.text || '').join('');
  }
}

/** OpenAI-compatible chat completions (OPENAI_API_KEY, optional OPENAI_BASE_URL). Works with local servers such as Ollama. */
export class OpenAICompatibleClient implements LLMClient {
  name: string;
  constructor(
    private model = process.env.HEALGUARD_LLM_MODEL || 'gpt-4o-mini',
    private apiKey = process.env.OPENAI_API_KEY || '',
    private baseUrl = process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1',
  ) {
    this.name = `openai:${model}`;
  }
  async complete(prompt: string, opts: { temperature?: number; maxTokens?: number } = {}): Promise<string> {
    const res = await fetch(`${this.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(this.apiKey ? { authorization: `Bearer ${this.apiKey}` } : {}) },
      body: JSON.stringify({
        model: this.model,
        temperature: opts.temperature ?? 0,
        max_tokens: opts.maxTokens ?? 600,
        messages: [{ role: 'user', content: prompt }],
      }),
    });
    if (!res.ok) throw await httpError('OpenAICompatibleClient', res);
    const data: any = await res.json();
    return data.choices?.[0]?.message?.content ?? '';
  }
}

/**
 * Runs any command that reads a prompt on stdin and prints the answer, e.g.
 * `claude -p`, `llm -m gpt-4o`, `ollama run llama3`. Set HEALGUARD_LLM_CMD.
 */
export class CommandClient implements LLMClient {
  name: string;
  constructor(private command = process.env.HEALGUARD_LLM_CMD || 'claude -p', private timeoutMs = 120000) {
    this.name = `cmd:${command.split(' ')[0]}`;
  }
  complete(prompt: string): Promise<string> {
    return new Promise((resolve, reject) => {
      // Own process group, so a timeout kills the real command and not only the shell that started it.
      const detached = process.platform !== 'win32';
      const child = spawn(this.command, { shell: true, stdio: ['pipe', 'pipe', 'pipe'], detached });
      let out = '', err = '', done = false;
      const finish = (e: Error | null, v?: string) => {
        if (done) return; done = true; clearTimeout(t);
        e ? reject(e) : resolve(v!);
      };
      const killAll = () => {
        try { if (detached && child.pid) process.kill(-child.pid, 'SIGKILL'); else child.kill('SIGKILL'); } catch { /* already gone */ }
      };
      const t = setTimeout(() => { killAll(); finish(new Error('CommandClient: timeout')); }, this.timeoutMs);
      child.stdout.on('data', d => (out += d));
      child.stderr.on('data', d => (err += d));
      // A command that exits without reading stdin raises EPIPE on the pipe; unhandled, that crashes the test run.
      child.stdin.on('error', () => { /* reported through the exit code */ });
      child.on('error', e => { killAll(); finish(new Error(`CommandClient: ${e.message}`)); });
      child.on('close', code => {
        code === 0 ? finish(null, out) : finish(new Error(`CommandClient: exit ${code}: ${err.slice(0, 200)}`));
      });
      child.stdin.end(prompt);
    });
  }
}

/** Picks a client from the environment, or returns null when none is configured. */
export function llmFromEnv(): LLMClient | null {
  if (process.env.HEALGUARD_LLM_CMD) return new CommandClient();
  if (process.env.ANTHROPIC_API_KEY) return new AnthropicClient();
  if (process.env.OPENAI_API_KEY || process.env.OPENAI_BASE_URL) return new OpenAICompatibleClient();
  return null;
}
