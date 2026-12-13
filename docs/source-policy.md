# Source policy

Only `https://myanimelist.net` over HTTPS is allowed, plus MyAnimeList's official API v2 (`https://api.myanimelist.net/v2`) for the user anime and manga lists, used only when the Worker has a client id (`MAL_CLIENT_ID`, a secret). URLs are centralized in `src/source/mal-urls.ts`; they never come from the client. The client uses a timeout, a maximum size, a content-type check, required markers and a configurable user-agent. The API client follows `paging.next` only while it points at the same list on the API.

The official API is MyAnimeList's documented interface for this data, not an internal endpoint. Nothing here passes the challenge MyAnimeList puts on its profile and list pages fetched from Cloudflare (2026-12-07): the list pages are still fetched as before when the API is not configured or fails, and the profile pages, which the API cannot replace, stay blocked.

Login, CAPTCHA, challenge, rate limit, empty HTML, a generic redirect and a document without its essential structure are all suspicious responses. They do not overwrite D1 content that is already valid. There is no mass sweeping, no headless browser and no internal endpoint.
