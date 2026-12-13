export type ProviderConfig = {
  provider?: "openai" | "gigachat";
  apiKey: string;
  model: string;
  baseUrl: string;
  visionModel?: string;
};
export class ServiceError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export type Completion = {
  choices: {
    message: {
      role: "assistant";
      content: string | null;
      functions_state_id?: string;
      tool_calls?: {
        id: string;
        type: "function";
        function: { name: string; arguments: string };
      }[];
    };
    finish_reason: string;
  }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number };
  cleanupWarning?: string;
};
export type OutputSchema = Record<string, unknown>;
