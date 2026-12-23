# Connect to Twiggy Genie

**Production** uses `https://twiggy-genie-weld.vercel.app/mcp` with Streamable HTTP and an Authorization header containing `Bearer <token>`. For local development use `http://127.0.0.1:4317/mcp` and a token from that local instance. This is a simulated ordering service. It does not charge a payment method.

## Claude Code

Start PowerShell in this repository. For local judging only, point the MCP client at http://127.0.0.1:4317/mcp and run the following. This assigns the token directly to the shell environment without printing it.

```powershell
$base = 'http://127.0.0.1:4317'
$profile = '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
$env:TWIGGY_MCP_TOKEN = (Invoke-RestMethod -Method Post -Uri "$base/api/eval/token" -ContentType 'application/json' -Body $profile).token
claude
```

The project [.mcp.json](.mcp.json) reads TWIGGY_MCP_TOKEN from the environment. Review the endpoint and approve twiggy-genie when prompted. Use /mcp to check the connection. Do not commit tokens or put them in chat messages.

For your own saved profile, sign in, save your preferences, reopen Profile and expand **Connect an AI assistant**. Create and copy a token. In PowerShell 7 use `$env:TWIGGY_MCP_TOKEN = Read-Host -MaskInput 'Paste your token'` instead of minting an evaluation account, then launch Claude Code. The assistant shares your cart and can place and cancel simulated orders. Only connect trusted clients. Tokens expire in at most one hour. Replacing a token, revoking it in the same Profile session or signing out invalidates it. Restart the client with a fresh token after expiry.

Try asking “Find a vegetarian dish at Chaat Hub 1 under ₹500 with no peanuts. Add one serving and show the preview. Wait for my yes before ordering.” Review the total before approving. Ask for tracking, then request cancellation within 30 seconds if desired.

## Inspector and other clients

Use a Streamable HTTP client with custom bearer headers. For MCP Inspector, choose the HTTP transport and enter the endpoint and private authorization header. Connect, select Tools, list the tools and use the inputs below. For browser applications use an MCP client with a server-side proxy. Direct cross-origin browser calls are restricted. This service does not advertise OAuth.

| Tool | Example arguments | Expected behaviour |
|---|---|---|
| search_restaurants | `{"q":"Chaat Hub 1","budget":500}` | Open options in your profile city, with eligible dish counts and minimum price and ETA |
| get_menu | `{"restaurant_id":"R001","budget":500}` | Dishes allowed by diet, allergens, budget and any filters |
| add_to_cart | `{"dish_id":"D0001","quantity":1,"constraints":{"budget":500}}` | Server-priced cart. Optional actions include set, swap with replacement_id, remove and clear |
| view_cart | `{}` | Current quantities, total and any blocked reason |
| preview_order | `{}` | Show items, total and ETA. Wait for human approval. Keep the returned confirmation_id private |
| place_order | `{"confirmation_id":"<from preview>","confirmed":true}` | Returns order_id or AWAITING_SECOND_APPROVAL |
| track_order | `{"order_id":"<from placement>"}` | Current order status |
| cancel_order | `{"order_id":"<from placement>"}` | Cancel before preparation if requested by the user |

For orders above ₹2,000 ask again after the first approval. Only after another explicit yes call place_order with the **new** confirmation_id, confirmed set to true and secondApproval set to true. A preview expires after five minutes. Edits, profile saves and new previews invalidate previous IDs. After an ambiguous network failure check current state first. Never automatically approve on behalf of a user.

Search and menu accept q, cuisine, quantity, minRating, minPrice, maxPrice, diet, allergens, budget, minSpice, maxSpice and maxEta. Carry tighter diet, allergen, budget, spice and ETA constraints into add_to_cart. Tools use structuredContent alongside text. A failed tool call sets isError. Invalid or expired authentication returns HTTP 401. GET on the authenticated endpoint returns 405 because this stateless service uses POST only.

## Reproduce the checks

Run `npm test` for the local suite. To exercise all eight tools locally with two fresh evaluator sessions, run the following after npm ci. This places and cancels a simulated order and revokes both sessions.

```powershell
node --import tsx --input-type=module -e "import {checkMcp} from './server/mcp-check.ts'; await checkMcp('http://127.0.0.1:4317')"
```

The SDK check covers authenticated discovery, unsafe dish rejection, profile isolation, cart edits, stale previews, high-value double confirmation, tracking, cancellation and replay. Inspector CLI was also used for live tools/list and tools/call with view_cart. The Claude Code client requires interactive project approval.
