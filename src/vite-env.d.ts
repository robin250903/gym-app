/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** URL des Push-Servers (Cloudflare Worker), gesetzt beim Deploy. Leer = keine Benachrichtigungen. */
  readonly VITE_PUSH_SERVER?: string;
}

/** Build-Version (Datum + Commit), gesetzt in vite.config.ts */
declare const __APP_VERSION__: string;
