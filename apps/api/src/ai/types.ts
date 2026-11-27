export interface ChatMessage { role: 'system' | 'user' | 'assistant'; content: string }
export interface StreamResult { text: string; evalCount: number; promptCount: number; aborted: boolean }
export interface StreamOpts { signal: AbortSignal; temperature?: number; model?: string }
export interface JsonOpts { signal: AbortSignal; temperature?: number; model?: string }
export interface AiHealth { provider: string; reachable: boolean; model: string; modelInstalled: boolean; installed?: string[] }

/** Contrat d'un fournisseur d'IA : streaming conversationnel, sortie JSON contrainte, santé. */
export interface AiProvider {
  name: string;
  stream(messages: ChatMessage[], onToken: (t: string) => void, opts: StreamOpts): Promise<StreamResult>;
  json(messages: ChatMessage[], schema: object, opts: JsonOpts): Promise<{ raw: string; model: string; tokens: number }>;
  health(): Promise<AiHealth>;
}
