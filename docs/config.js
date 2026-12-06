// Focus uses Supabase Realtime only to let browsers find each other (no database tables).
// The publishable key is meant to be public; it is safe in browser code.
window.FOCUS_CONFIG = {
  appName: 'Focus', // change this one word to rename the app everywhere
  supabaseUrl: 'https://chhzljommdeyomwfznmw.supabase.co',
  supabaseKey: 'sb_publishable_1ZiCU8AtelcTUIXnFqYwOA_ReG6Lop0',
  pageSize: 25, // tiles per page in Gallery view (meetings allow 100 people when the Cloudflare video server is set up, otherwise 12)
};
