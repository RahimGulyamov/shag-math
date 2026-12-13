declare namespace Cloudflare {
  interface Env {
    DEFENSE_RUNNER_HASH?: string;
    DB?: D1Database;
    BUCKET?: R2Bucket;
    LLM_API_KEY?: string;
    LLM_MODEL?: string;
    LLM_VISION_MODEL?: string;
    LLM_BASE_URL?: string;
    LLM_PROVIDER?: string;
    GIGACHAT_AUTH_KEY?: string;
    GIGACHAT_FREEMIUM_CONFIRMED?: string;
    GIGACHAT_CREDENTIAL_ENCRYPTION_KEY?: string;
  }
}
