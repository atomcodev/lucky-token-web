// Live check of the whole gift-link flow on whatever network the site is configured for:
//   1. a sender wallet claims a charm for free (the site's relayer pays the gas);
//   2. the sender writes a blessing and makes a gift link (paying the pass fee and gas);
//   3. a brand-new wallet with no BNB accepts the link through the site, for free.
// Then the sender's leftover BNB goes back to RETURN_TO.
//   GIFT_SENDER_KEY=0x... RETURN_TO=0x... npx tsx --env-file=.env.local scripts/gift-link-check.mts http://localhost:3000
// Use a throwaway sender key holding about 0.002 BNB on testnet (the fee plus gas). The charm (the highest-numbered
// one available) ends up with a throwaway wallet for one guardian period, and the blessing stays in its history.
import assert from "node:assert/strict";
import { createPublicClient, createWalletClient, getAddress, http, isHex, parseEventLogs, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { luckyAbi } from "../lib/abi";
import { chain, contractAddress, rpcUrl } from "../lib/chain";
import { claimRequestTypes, eip712Domain, passAcceptanceTypes } from "../lib/eip712";
import { createLinkKey, signGiftLink } from "../lib/gift";

const site = process.argv[2] ?? "http://localhost:3000";
const senderKey = process.env.GIFT_SENDER_KEY;
assert.ok(senderKey && isHex(senderKey) && senderKey.length === 66, "Set GIFT_SENDER_KEY to a throwaway private key");
const returnTo = process.env.RETURN_TO ? getAddress(process.env.RETURN_TO) : undefined;
const blessing = process.env.BLESSING ?? "May this charm bring you a lucky week! 🍀";

const pub = createPublicClient({ chain, transport: http(rpcUrl) });
const sender = privateKeyToAccount(senderKey as Hex);
const wallet = createWalletClient({ chain, transport: http(rpcUrl), account: sender });
const c = { address: contractAddress!, abi: luckyAbi } as const;
const explorer = chain.blockExplorers?.default.url ?? "";
const step = (msg: string) => console.log(`  ✓ ${msg}`);
const blockTime = async () => Number((await pub.getBlock()).timestamp);
const post = async (path: string, body: unknown) => {
  const res = await fetch(`${site}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = (await res.json()) as { hash?: Hex; error?: string; errorName?: string };
  assert.equal(res.status, 200, `${path}: ${JSON.stringify(json)}`);
  return json;
};

// With the human check on, a script can't pass Cloudflare's challenge, so it sends Cloudflare's dummy token: the
// server must then run with Turnstile's testing keys (which accept only that token), or with the check off.
const HUMAN_CHECK_TOKEN = "XXXX.DUMMY.TOKEN.XXXX";

console.log(`Gift-link check on ${chain.name}, contract ${c.address}, site ${site}`);
for (const path of ["/api/claim", "/api/accept"]) {
  const status = (await (await fetch(`${site}${path}`)).json()) as { enabled: boolean };
  assert.ok(status.enabled, `${path}: free ${path.slice(5)}s aren't enabled on the site`);
}

const fee = await pub.readContract({ ...c, functionName: "passFee" });
const gasPrice = await pub.getGasPrice();
const startBalance = await pub.getBalance({ address: sender.address });
assert.ok(startBalance >= fee + 400_000n * gasPrice, `Sender ${sender.address} needs the fee plus gas to make a gift link`);

// 1. Free claim of the highest-numbered available charm.
const total = Number(await pub.readContract({ ...c, functionName: "totalMinted" }));
let id = 0;
for (let i = total, now = await blockTime(); i >= 1 && !id; i--) {
  const charm = await pub.readContract({ ...c, functionName: "charm", args: [BigInt(i)] });
  if (Number(charm.expiresAt) <= now) id = i;
}
assert.ok(id, "No available charm to claim");
const nonce = await pub.readContract({ ...c, functionName: "nonceOf", args: [BigInt(id)] });
const claimDeadline = (await blockTime()) + 600;
const claimSig = await sender.signTypedData({
  domain: eip712Domain(),
  types: claimRequestTypes,
  primaryType: "ClaimRequest",
  message: { tokenId: BigInt(id), claimant: sender.address, nonce, deadline: BigInt(claimDeadline) },
});
const claimed = await post("/api/claim", {
  tokenId: id,
  claimant: sender.address,
  deadline: claimDeadline,
  signature: claimSig,
  humanCheck: HUMAN_CHECK_TOKEN,
});
assert.equal(await pub.readContract({ ...c, functionName: "guardianOf", args: [BigInt(id)] }), sender.address);
assert.equal(await pub.getBalance({ address: sender.address }), startBalance);
step(`free claim: sender ${sender.address} guards #${id} and paid nothing (${explorer}/tx/${claimed.hash})`);

// 2. The sender makes a gift link with a blessing, paying the fee.
const link = createLinkKey();
const { request } = await pub.simulateContract({
  ...c,
  functionName: "offerPass",
  args: [BigInt(id), link.address, fee, blessing],
  value: fee,
  account: sender,
  gasPrice,
});
const offerHash = await wallet.writeContract(request);
const offerReceipt = await pub.waitForTransactionReceipt({ hash: offerHash });
assert.equal(offerReceipt.status, "success", "offerPass failed");
const [offered] = parseEventLogs({ abi: luckyAbi, logs: offerReceipt.logs, eventName: "PassOffered" });
const offerId = Number(offered.args.offerId);
const offer = await pub.readContract({ ...c, functionName: "offer", args: [BigInt(offerId)] });
assert.equal(offer.blessing, blessing);
step(`gift link #${offerId} made with the blessing "${blessing}" (${explorer}/tx/${offerHash})`);

// 3. A brand-new wallet with no BNB accepts it through the site.
const friend = privateKeyToAccount(generatePrivateKey());
const acceptDeadline = (await blockTime()) + 600;
const acceptance = await friend.signTypedData({
  domain: eip712Domain(),
  types: passAcceptanceTypes,
  primaryType: "PassAcceptance",
  message: {
    tokenId: BigInt(id),
    offerId: BigInt(offerId),
    from: sender.address,
    to: friend.address,
    blessing,
    deadline: BigInt(acceptDeadline),
  },
});
const linkSignature = await signGiftLink(link.privateKey, offerId, friend.address);
const accepted = await post("/api/accept", {
  offerId,
  to: friend.address,
  deadline: acceptDeadline,
  signature: acceptance,
  linkSignature,
});
assert.equal(await pub.readContract({ ...c, functionName: "guardianOf", args: [BigInt(id)] }), friend.address);
assert.equal(await pub.readContract({ ...c, functionName: "ownerOf", args: [BigInt(id)] }), friend.address);
assert.equal((await pub.readContract({ ...c, functionName: "offer", args: [BigInt(offerId)] })).status, 2); // Accepted
assert.equal(await pub.getBalance({ address: friend.address }), 0n);
step(`free accept: new wallet ${friend.address} (0 balance) now holds #${id} (${explorer}/tx/${accepted.hash})`);

for (const path of [`/charm/${id}`, `/gift/${offerId}`]) {
  const res = await fetch(site + path);
  assert.equal(res.status, 200, `${path} returned ${res.status}`);
}
step(`pages render: ${site}/charm/${id} and ${site}/gift/${offerId}`);

// Send the sender's leftover BNB back.
if (returnTo) {
  const left = await pub.getBalance({ address: sender.address });
  const price = await pub.getGasPrice();
  const cost = 21_000n * price;
  if (left > cost) {
    const hash = await wallet.sendTransaction({ to: returnTo, value: left - cost, gas: 21_000n, gasPrice: price });
    await pub.waitForTransactionReceipt({ hash });
    step(`returned the sender's leftover ${Number(left - cost) / 1e18} BNB to ${returnTo}`);
  }
}
console.log("Gift-link check passed.");
