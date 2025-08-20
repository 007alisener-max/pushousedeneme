// ===========================
// Supabase Client
// ===========================

// [CFG:SUPABASE_KEYS] .env.local'dan geliyor (değiştirmek istersen buraya bak)
import { createClient } from "@supabase/supabase-js";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

// [CFG:SUPABASE_CLIENT] İleri aşamada service-role vs. eklemek istersen burayı kullanacağız.
export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
