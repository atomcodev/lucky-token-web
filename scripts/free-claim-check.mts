// Live check of free claims on whatever network the site is configured for:
// a brand-new wallet with no BNB signs a claim request, the site's relayer submits it,
// and the check confirms the wallet became guardian and still has no BNB.
//   npx tsx --env-file=.env.local scripts/free-claim-check.mts http://localhost:3000
// Note: it claims a real charm (the highest-numbered one available) for one guardian period.
import assert from "node:assert/strict";
import { createPublicClient, http } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { luckyAbi } from "../lib/abi";
import { chain, contractAddress, rpcUrl } from "../lib/chain";
import { claimRequestTypes, eip712Domain } from "../lib/eip712";

const site = process.argv[2] ?? "http://localhost:3000";
// With the human check on, a script can't pass Cloudflare's challenge, so it sends Cloudflare's dummy token: the
// server must then run with Turnstile's testing keys (which accept only that token), or with the check off.
const HUMAN_CHECK_TOKEN = "XXXX.DUMMY.TOKEN.XXXX";

const pub = createPublicClient({ chain, transport: http(rpcUrl) });
const c = { address: contractAddress!, abi: luckyAbi } as const;

const status = (await (await fetch(`${site}/api/claim`)).json()) as { enabled: boolean };
assert.ok(status.enabled, "Free claims aren't enabled on the site");

const total = Number(await pub.readContract({ ...c, functionName: "totalMinted" }));
const now = Number((await pub.getBlock()).timestamp);
let id = 0;
for (let i = total; i >= 1; i--) {
  const charm = await pub.readContract({ ...c, functionName: "charm", args: [BigInt(i)] });
  if (Number(charm.expiresAt) <= now) {
    id = i;
    break;
  }
}
assert.ok(id, "No available charm to claim");

const newcomer = privateKeyToAccount(generatePrivateKey());
assert.equal(await pub.getBalance({ address: newcomer.address }), 0n);
const nonce = await pub.readContract({ ...c, functionName: "nonceOf", args: [BigInt(id)] });
const deadline = now + 600;
const signature = await newcomer.signTypedData({
  domain: eip712Domain(),
  types: claimRequestTypes,
  primaryType: "ClaimRequest",
  message: { tokenId: BigInt(id), claimant: newcomer.address, nonce, deadline: BigInt(deadline) },
});

const res = await fetch(`${site}/api/claim`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ tokenId: id, claimant: newcomer.address, deadline, signature, humanCheck: HUMAN_CHECK_TOKEN }),
});
const body = (await res.json()) as { hash?: string; error?: string; errorName?: string };
assert.equal(res.status, 200, JSON.stringify(body));

assert.equal(await pub.readContract({ ...c, functionName: "guardianOf", args: [BigInt(id)] }), newcomer.address);
assert.equal(await pub.readContract({ ...c, functionName: "ownerOf", args: [BigInt(id)] }), newcomer.address);
assert.equal(await pub.getBalance({ address: newcomer.address }), 0n);
console.log(`Free claim works on ${chain.name}: new wallet ${newcomer.address} (0 balance) now guards #${id} and holds it in its wallet.`);
console.log(`Transaction: ${chain.blockExplorers?.default.url ?? ""}/tx/${body.hash}`);
