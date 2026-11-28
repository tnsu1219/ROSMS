import { createClient } from "@supabase/supabase-js";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim();
const supabaseKey = (
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
  import.meta.env.VITE_SUPABASE_ANON_KEY ||
  ""
).trim();

let supabaseUrlIsValid = false;
if (supabaseUrl) {
  try {
    const parsedUrl = new URL(supabaseUrl);
    supabaseUrlIsValid = ["http:", "https:"].includes(parsedUrl.protocol) && Boolean(parsedUrl.hostname);
  } catch {
    supabaseUrlIsValid = false;
  }
}

export const supabaseConfigError = !supabaseUrl
  ? "VITE_SUPABASE_URL is missing."
  : !supabaseUrlIsValid
    ? "VITE_SUPABASE_URL must be a complete URL such as https://your-project.supabase.co."
    : !supabaseKey
      ? "VITE_SUPABASE_PUBLISHABLE_KEY is missing."
      : "";
export const isSupabaseConfigured = !supabaseConfigError;
export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseKey, {
      auth: {
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: true,
      },
    })
  : null;
