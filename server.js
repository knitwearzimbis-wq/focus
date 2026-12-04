// Focus — tiny local web server. The app itself is static (in /docs) and uses
// Supabase Realtime to connect people, so any static host (e.g. GitHub Pages) works too.
const express = require('express');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
app.use(express.static(path.join(__dirname, 'docs')));
app.listen(PORT, () => console.log(`\n  Focus is running.  Open  http://localhost:${PORT}  in your browser.\n`));
