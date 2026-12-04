/// <reference types="vite/client" />

declare const __CAPACITOR_GOOGLE_SERVICES_CONFIGURED__: boolean;
declare const __APP_BUILD_NUMBER__: number;
declare const __APP_BUILD_SHA__: string;
declare const __APP_BUILD_TIME__: string;

interface ImportMetaEnv {
  readonly VITE_APP_BUILD_NUMBER?: string;
  readonly VITE_APP_BUILD_SHA?: string;
  readonly VITE_APP_BUILD_TIME?: string;
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_ANON_KEY?: string;
  readonly VITE_API_BASE_URL?: string;
  readonly VITE_ENABLE_NATIVE_PUSH?: string;
  readonly VITE_FIREBASE_API_KEY?: string;
  readonly VITE_FIREBASE_AUTH_DOMAIN?: string;
  readonly VITE_FIREBASE_PROJECT_ID?: string;
  readonly VITE_FIREBASE_STORAGE_BUCKET?: string;
  readonly VITE_FIREBASE_MESSAGING_SENDER_ID?: string;
  readonly VITE_FIREBASE_APP_ID?: string;
  readonly VITE_FIREBASE_VAPID_KEY?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
