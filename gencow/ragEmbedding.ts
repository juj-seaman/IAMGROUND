export interface EmbeddingProvider {
  readonly model: string;
  embed(inputs: readonly string[]): Promise<number[][]>;
}

export function configuredEmbedding(): EmbeddingProvider | undefined {
  const model = process.env.RAG_OLLAMA_MODEL?.trim();
  if (!model) return undefined;
  const port = process.env.RAG_OLLAMA_PORT?.trim() || '11434';
  const revision = process.env.RAG_OLLAMA_REVISION?.trim() || 'default';
  return {
    model: `ollama:${model}@${revision}`,
    async embed(inputs) {
      if (!/^[1-9]\d{0,4}$/.test(port) || Number(port) > 65535 || model.toLowerCase().includes('cloud')) {
        throw new Error('LOCAL_EMBEDDING_CONFIGURATION');
      }
      const response = await fetch(`http://127.0.0.1:${port}/api/embed`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ model, input: inputs, truncate: false }),
        redirect: 'error', signal: AbortSignal.timeout(15_000),
      });
      if (!response.ok) throw new Error('LOCAL_EMBEDDING_UNAVAILABLE');
      const { embeddings } = await response.json() as { embeddings?: unknown };
      if (!Array.isArray(embeddings) || embeddings.length !== inputs.length) throw new Error('INVALID_EMBEDDINGS');
      const dimension = Array.isArray(embeddings[0]) ? embeddings[0].length : 0;
      for (const vector of embeddings) {
        if (!Array.isArray(vector) || vector.length !== dimension || !dimension || dimension > 4096 ||
            vector.some(value => typeof value !== 'number' || !Number.isFinite(value)) || !vector.some(value => value !== 0)) {
          throw new Error('INVALID_EMBEDDINGS');
        }
      }
      return embeddings as number[][];
    },
  };
}
