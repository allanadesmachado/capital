"use client";
import { SUPABASE_URL, SUPABASE_KEY } from "@/lib/supabase/config";
import { createBrowserClient } from "@supabase/ssr";

export function supabaseBrowser() {
  return createBrowserClient(
    SUPABASE_URL,
    SUPABASE_KEY,
  );
}
