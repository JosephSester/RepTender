declare const __APP_VERSION__: string;

interface ImportMetaEnv {
  /** The push server's address for local runs, e.g. `http://localhost:8787` (src/lib/pushApi.ts). */
  readonly VITE_PUSH_SERVER_URL?: string;
}
