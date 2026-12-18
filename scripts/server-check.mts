// Checks the free-claim server's protections against a fresh local deployment (anvil, contract at the
// default first address, relayer = anvil account 9). Start the site like this, then run the script:
//   NEXT_PUBLIC_CHAIN=anvil NEXT_PUBLIC_CONTRACT_ADDRESS=0x5FbDB2315678afecb367f032d93F642f64180aa3 \
//   NEXT_PUBLIC_RPC_URL=http://127.0.0.1:8545 RELAYER_PRIVATE_KEY=<anvil key 9> CLAIM_GLOBAL_LIMIT=3 \
//   CLAIM_SIGNER_PRIVATE_KEY=<any anvil key> TURNSTILE_SITE_KEY=1x00000000000000000000AA \
//   TURNSTILE_SECRET_KEY=1x0000000000000000000000000000000AA npx next dev -p 3001
//   npx tsx --env-file=.env.anvil scripts/server-check.mts
// The two TURNSTILE keys are Cloudflare's testing keys: they accept only the dummy token this script sends.
import assert from "node:assert/strict";
import { createPublicClient, createWalletClient, http, zeroAddress, type Address } from "viem";
import { anvil } from "viem/chains";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { luckyAbi } from "../lib/abi";
import { claimRequestTypes, eip712Domain } from "../lib/eip712";

const site = "http://localhost:3001";
const address = "0x5FbDB2315678afecb367f032d93F642f64180aa3" as Address;
const relayer = "0xa0Ee7A142d267C1f36714E4a8F75612F20a79720" as Address;
const pub = createPublicClient({ chain: anvil, transport: http("http://127.0.0.1:8545") });
for (let i = 0; i < 90; i++) { try { await fetch(`${site}/api/claim`); break; } catch { await new Promise((r) => setTimeout(r, 1000)); } }
const HUMAN_CHECK_TOKEN = "XXXX.DUMMY.TOKEN.XXXX";

async function request(tokenId: number, key = generatePrivateKey()) {
  const who = privateKeyToAccount(key);
  const nonce = await pub.readContract({ address, abi: luckyAbi, functionName: "nonceOf", args: [BigInt(tokenId)] });
  const deadline = Number((await pub.getBlock()).timestamp) + 600;
  const signature = await who.signTypedData({ domain: eip712Domain(), types: claimRequestTypes, primaryType: "ClaimRequest",
    message: { tokenId: BigInt(tokenId), claimant: who.address, nonce, deadline: BigInt(deadline) } });
  return { tokenId, claimant: who.address, deadline, signature, humanCheck: HUMAN_CHECK_TOKEN };
}
const post = (body: unknown, ip = "1.1.1.1") => fetch(`${site}/api/claim`, { method: "POST",
  headers: { "content-type": "application/json", "x-forwarded-for": ip }, body: JSON.stringify(body) });
const txCount = () => pub.getTransactionCount({ address: relayer });

// Warm up the route so the first compile doesn't skew timing.
await post({});

// 1. Two people claim charm #1 at the same moment: one wins, the relayer sends exactly one transaction.
let before = await txCount();
const [a, b] = await Promise.all([request(1), request(1)]);
const statuses = (await Promise.all([post(a), post(b)])).map((r) => r.status).sort();
assert.equal(statuses[0], 200);
assert.ok([400, 409].includes(statuses[1]), `second got ${statuses[1]}`);
assert.equal((await txCount()) - before, 1);
console.log(`  ✓ same charm, same moment: statuses ${statuses.join("/")}, relayer sent 1 transaction (no paid revert)`);

// 2. One wallet claims two charms at once (claim limit 1): only one goes through.
before = await txCount();
const key = generatePrivateKey();
const [c, d] = await Promise.all([request(2, key), request(3, key)]);
const s2 = (await Promise.all([post(c, "2.2.2.2"), post(d, "2.2.2.2")])).map((r) => r.status).sort();
assert.equal(s2[0], 200);
assert.ok([400, 409].includes(s2[1]));
assert.equal((await txCount()) - before, 1);
console.log(`  ✓ same wallet, two charms at once: statuses ${s2.join("/")}, relayer sent 1 transaction`);

// 3. Global cap (set to 3 for this test): the 3rd claim works, the 4th is refused even with a new IP.
assert.equal((await post(await request(4), "3.3.3.3")).status, 200);
const capped = await post(await request(5), "9.9.9.9, 4.4.4.4");
assert.equal(capped.status, 429);
console.log("  ✓ hourly global cap holds even when the visitor fakes a new IP");

// 4. The human check: a claim without its token is refused before the relayer does anything.
const info = (await (await fetch(`${site}/api/claim`)).json()) as { humanCheck?: string };
if (info.humanCheck) {
  before = await txCount();
  const { humanCheck: _, ...bare } = await request(6);
  const unchecked = await post(bare, "6.6.6.6");
  assert.equal(unchecked.status, 403);
  assert.equal(((await unchecked.json()) as { humanCheck?: boolean }).humanCheck, true);
  assert.equal(await txCount(), before);
  // (Cloudflare's always-pass testing secret accepts any token, so a forged token can only be tried with real keys.)
  console.log("  ✓ claims without a human-check token are refused, relayer sends nothing");
} else {
  console.log("  - human check is off on this server (set the TURNSTILE testing keys to check it)");
}

// 5. Security headers.
const home = await fetch(site + "/");
assert.equal(home.headers.get("x-frame-options"), "DENY");
assert.match(home.headers.get("content-security-policy") ?? "", /frame-ancestors 'none'/);
assert.equal(home.headers.get("x-powered-by"), null);
console.log("  ✓ anti-framing and other security headers are sent");

// 6. Voucher endpoint fails closed when no allowlist is configured.
const v = await fetch(`${site}/api/voucher?id=6&address=${privateKeyToAccount(generatePrivateKey()).address}`, {
  headers: { "x-human-check": HUMAN_CHECK_TOKEN },
});
assert.equal(v.status, 403);
console.log("  ✓ voucher endpoint refuses to sign when no allowlist is set");

// 7. While the contract requires vouchers, free claims are refused too unless the wallet is listed.
const owner = createWalletClient({ chain: anvil, transport: http("http://127.0.0.1:8545"), account: "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266" });
const setSigner = async (to: Address) =>
  pub.waitForTransactionReceipt({ hash: await owner.writeContract({ address, abi: luckyAbi, functionName: "setClaimSigner", args: [to] }) });
await setSigner("0x23618e81E3f5cdF7f54C3d65f7FBc0aBf5B21E8f"); // anvil account 8, the site's CLAIM_SIGNER key for this check
try {
  before = await txCount();
  const blocked = await post(await request(7), "7.7.7.7");
  assert.equal(blocked.status, 403, await blocked.clone().text());
  assert.equal(await txCount(), before);
  console.log("  ✓ voucher mode: free claims from unlisted wallets are refused, relayer sends nothing");
} finally {
  await setSigner(zeroAddress);
}
// 8. One IP address can't make the server look things up on-chain without limit (60 an hour by default),
//    even with requests that fail: the cap applies before any RPC call.
const flood = await Promise.all(Array.from({ length: 61 }, () => post({}, "5.5.5.5")));
assert.equal(flood.filter((r) => r.status === 429).length, 1);
assert.equal((await post({}, "5.5.5.6")).status, 400); // other visitors are unaffected
console.log("  ✓ per-IP request cap applies before any on-chain lookup");
console.log("Server checks passed.");
