<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Project rules
- Data comes from the user's own Supabase project through the browser client in src/lib/supabase.ts (VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY), not Lovable Cloud. Why: the user already owns the schema in database/*.sql.
- Pages read data with useQuery from src/lib/api.ts inside the client-gated `_authenticated` layout, not route loaders. Why: the session lives in browser storage, so the server cannot load it.
- When Supabase is not configured, src/lib/api.ts falls back to src/lib/demo-store.ts (in-memory, labelled sample data). Keep its rules identical to the SQL functions. Why: screens stay usable before setup without faking saved writes.
