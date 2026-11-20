import { createClient } from '@supabase/supabase-js';
import { loadConfig } from './config';

// Built from settings saved on this computer (or the dev env), not from the
// build. Before setup runs there is nothing to connect to, and nothing calls
// this during render — only inside effects — so a null client is safe.
const config = loadConfig();

export const supabase = config
  ? createClient(config.supabaseUrl, config.supabaseKey)
  : (null as any);
