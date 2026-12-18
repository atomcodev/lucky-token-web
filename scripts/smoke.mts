// End-to-end smoke test against a local Anvil chain, using the site's own gift-link and signing code.
//   anvil  (in another terminal), deploy with contracts/script/Deploy.s.sol, then:
//   npx tsx --env-file=.env.local scripts/smoke.mts [http://localhost:3000]
// Pass the site URL to also check that pages render and the voucher API works.
import assert from "node:assert/strict";
import {
  createPublicClient,
  createTestClient,
  createWalletClient,
  hashTypedData,
  http,
  parseEventLogs,
  zeroAddress,
  type Address,
} from "viem";
import { anvil } from "viem/chains";
import { luckyAbi } from "../lib/abi";
import { contractAddress } from "../lib/chain";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { charmSvg } from "../lib/charmSvg.mjs";
import { claimRequestTypes, eip712Domain, passAcceptanceTypes } from "../lib/eip712";
import { cleanBlessing, createLinkKey, giftUrl, keyFromFragment, signGiftLink } from "../lib/gift";

const site = process.argv[2];
const rpc = http("http://127.0.0.1:8545");
const pub = createPublicClient({ chain: anvil, transport: rpc });
const test = createTestClient({ chain: anvil, mode: "anvil", transport: rpc });
const address = contractAddress!;
const c = { address, abi: luckyAbi } as const;

const [owner, alice, bob, charlie, dave] = await createWalletClient({ chain: anvil, transport: rpc }).getAddresses();
const wallet = (account: Address) => createWalletClient({ chain: anvil, transport: rpc, account });

async function send(account: Address, functionName: string, args: readonly unknown[], value?: bigint) {
  const { request } = await pub.simulateContract({ ...c, functionName, args, value, account } as never);
  const hash = await wallet(account).writeContract(request as never);
  const receipt = await pub.waitForTransactionReceipt({ hash });
  assert.equal(receipt.status, "success", `${functionName} failed`);
  return receipt;
}

const read = <T,>(functionName: string, args: readonly unknown[] = []) =>
  pub.readContract({ ...c, functionName, args } as never) as Promise<T>;

function step(msg: string) {
  console.log(`  ✓ ${msg}`);
}

console.log(`Smoke test against ${address}`);

// Pick a charm nobody has touched yet, so the test can be re-run on the same deployment.
const total = Number(await read<bigint>("totalMinted"));
let id = 0;
for (let i = 1; i <= total; i++) {
  if ((await read<{ journeyCount: number }>("charm", [BigInt(i)])).journeyCount === 0) {
    id = i;
    break;
  }
}
assert.ok(id, "No untouched charm left: redeploy or mint more");
const period = Number(await read<bigint>("guardianPeriod"));
const cooldown = Number(await read<bigint>("reclaimCooldown"));
const fee = await read<bigint>("passFee");
const holder = (tokenId: number) => read<Address>("ownerOf", [BigInt(tokenId)]);

// 0. The artwork wallets read from the contract is the same picture the site draws.
for (let i = 1; i <= total; i++) {
  assert.equal(await read<string>("charmImage", [BigInt(i)]), charmSvg(i), `artwork differs for #${i}`);
}
const uri = await read<string>("tokenURI", [BigInt(id)]);
if (uri.startsWith("data:application/json;base64,")) {
  const meta = JSON.parse(Buffer.from(uri.slice(29), "base64").toString("utf8")) as { name: string; image: string };
  assert.equal(meta.name, `Lucky Token #${String(id).padStart(4, "0")}`);
  assert.equal(Buffer.from(meta.image.replace("data:image/svg+xml;base64,", ""), "base64").toString("utf8"), charmSvg(id));
}
assert.equal(await read("locked", [BigInt(id)]), true);
step(`on-chain artwork matches the site for all ${total} charms; tokenURI is valid JSON; charms are locked`);

// 1. Alice claims.
await send(alice, "claim", [BigInt(id)]);
assert.equal(await read("guardianOf", [BigInt(id)]), alice);
assert.equal(await holder(id), alice);
await assert.rejects(pub.simulateContract({ ...c, functionName: "safeTransferFrom", args: [alice, bob, BigInt(id)], account: alice }));
step(`Alice claimed #${id}; it is in her wallet and she can't transfer it`);

// 2. Alice writes a blessing and makes a gift link: she pays the fee now and the contract holds it.
const blessing = cleanBlessing("  May luck find you 🍀 恭喜发财\u202E  ");
assert.equal(blessing, "May luck find you 🍀 恭喜发财"); // trimmed, direction-override character removed
const link = createLinkKey(); // no localStorage in Node: the key just isn't saved, as in private browsing
const collected = await read<bigint>("withdrawableFees");
const offerReceipt = await send(alice, "offerPass", [BigInt(id), link.address, fee, blessing], fee);
const [offered] = parseEventLogs({ abi: luckyAbi, logs: offerReceipt.logs, eventName: "PassOffered" });
const offerId = Number(offered.args.offerId);
const offer = await read<{ from: Address; status: number; linkKey: Address; fee: bigint; blessing: string }>("offer", [
  BigInt(offerId),
]);
assert.deepEqual([offer.from, offer.status, offer.linkKey, offer.fee, offer.blessing], [alice, 1, link.address, fee, blessing]);
assert.equal(Number((await read<{ offerId: number }>("charm", [BigInt(id)])).offerId), offerId);
assert.equal(await read<bigint>("withdrawableFees"), collected); // held for Alice until someone accepts
const giftLink = giftUrl("http://site.test", offerId, link.privateKey);
assert.equal(keyFromFragment(new URL(giftLink).hash), link.privateKey);
step(`Alice made gift link #${offerId} for charm #${id} with a blessing; the link round-trips`);

// 3. Bob opens the link and signs with the site's typed data; his browser signs with the link's key.
const block = await pub.getBlock();
const deadline = Number(block.timestamp) + 600;
const typed = {
  domain: eip712Domain(),
  types: passAcceptanceTypes,
  primaryType: "PassAcceptance",
  message: { tokenId: BigInt(id), offerId: BigInt(offerId), from: alice, to: bob, blessing, deadline: BigInt(deadline) },
} as const;
assert.equal(hashTypedData(typed), await read("passAcceptanceDigest", [BigInt(offerId), bob, BigInt(deadline)]));
const signature = await wallet(bob).signTypedData(typed);
const linkSignature = await signGiftLink(keyFromFragment(new URL(giftLink).hash)!, offerId, bob);
step("site's EIP-712 acceptance and link signatures match the contract's digests");

// Someone who saw the offer on-chain but has no link can't take it, even with Bob's link signature.
await assert.rejects(
  pub.simulateContract({
    ...c,
    functionName: "acceptPass",
    args: [BigInt(offerId), charlie, BigInt(deadline), signature, linkSignature],
    account: charlie,
  }),
);

// Dave submits it (as a relayer would) and pays the gas; Bob pays nothing.
const bobBalance = await pub.getBalance({ address: bob });
const receipt = await send(dave, "acceptPass", [BigInt(offerId), bob, BigInt(deadline), signature, linkSignature]);
assert.equal(await read("guardianOf", [BigInt(id)]), bob);
assert.equal(await holder(id), bob);
assert.equal(await pub.getBalance({ address: bob }), bobBalance);
assert.equal(await read<bigint>("withdrawableFees"), collected + fee);
const passed = parseEventLogs({ abi: luckyAbi, logs: receipt.logs, eventName: "Passed" });
assert.equal(passed.length, 1);
step(`Bob accepted #${id} without paying anything; Alice's fee is now a collected fee`);

// 4. The link can't be used twice, and an unaccepted link can be taken back for a refund.
await assert.rejects(
  pub.simulateContract({
    ...c,
    functionName: "acceptPass",
    args: [BigInt(offerId), bob, BigInt(deadline), signature, linkSignature],
    account: dave,
  }),
);
let other = 0;
for (let i = 1; i <= total; i++) {
  if ((await read<{ journeyCount: number }>("charm", [BigInt(i)])).journeyCount === 0) {
    other = i;
    break;
  }
}
assert.ok(other, "No untouched charm left for the refund check");
await send(alice, "claim", [BigInt(other)]);
const otherOffer = await send(alice, "offerPass", [BigInt(other), createLinkKey().address, fee, ""], fee);
const [made] = parseEventLogs({ abi: luckyAbi, logs: otherOffer.logs, eventName: "PassOffered" });
const held = await read<bigint>("heldForSenders");
await send(alice, "cancelOffer", [made.args.offerId]);
assert.equal(await read<bigint>("heldForSenders"), held - fee);
assert.equal(Number((await read<{ offerId: number }>("charm", [BigInt(other)])).offerId), 0);
step("a used link can't be reused; an unaccepted link can be taken back and its fee refunded");

// 5. Bob's guardianship expires with no transaction; Charlie claims; Bob is in cooldown.
await test.increaseTime({ seconds: period });
await test.mine({ blocks: 1 });
assert.equal(await read("guardianOf", [BigInt(id)]), zeroAddress);
assert.equal(await holder(id), bob); // stays in Bob's wallet until someone claims it
if (cooldown > 0) {
  await assert.rejects(pub.simulateContract({ ...c, functionName: "claim", args: [BigInt(id)], account: bob }));
  step("Bob can't reclaim during the cooldown");
}
await send(charlie, "claim", [BigInt(id)]);
assert.equal(await read("guardianOf", [BigInt(id)]), charlie);
assert.equal(await holder(id), charlie);
step("after expiry, Charlie claimed it and it moved from Bob's wallet to Charlie's");

// 6. History, read from the contract as the site reads it.
const stops = await read<{ guardian: Address; offerId: number }[]>("journey", [BigInt(id), 0n, 200n]);
assert.deepEqual(
  stops.map((s) => [s.guardian, Number(s.offerId)]),
  [
    [alice, 0],
    [bob, offerId],
    [charlie, 0],
  ],
);
assert.equal((await read<{ blessing: string }>("offer", [BigInt(offerId)])).blessing, blessing);
assert.equal(Number(await read("journeyCount", [BigInt(id)])), 3);
const visits = await read<{ tokenId: bigint; passed: boolean }[]>("visitsOf", [bob, 0n, 200n]);
assert.ok(visits.some((v) => Number(v.tokenId) === id && v.passed));
step("journey history: Alice claimed → passed to Bob with her blessing → Charlie claimed; Bob's history lists it");

// 7. Optional: the site itself.
if (site) {
  for (const path of ["/", `/charm/${id}`, `/gift/${offerId}`]) {
    const res = await fetch(site + path);
    assert.equal(res.status, 200, `${path} returned ${res.status}`);
  }
  step("pages render: /, /charm/[id], /gift/[id]");

  // Free acceptance: Charlie makes a gift link; a brand-new wallet with no BNB accepts it through the site.
  const freeAccept = (await (await fetch(`${site}/api/accept`)).json()) as { enabled: boolean };
  if (freeAccept.enabled) {
    const friend = privateKeyToAccount(generatePrivateKey());
    const key = createLinkKey();
    const made = await send(charlie, "offerPass", [BigInt(id), key.address, fee, "Your turn 🍀"], fee);
    const [ev] = parseEventLogs({ abi: luckyAbi, logs: made.logs, eventName: "PassOffered" });
    const gift = Number(ev.args.offerId);
    const until = Number((await pub.getBlock()).timestamp) + 600;
    const accepted = await friend.signTypedData({
      domain: eip712Domain(),
      types: passAcceptanceTypes,
      primaryType: "PassAcceptance",
      message: {
        tokenId: BigInt(id),
        offerId: BigInt(gift),
        from: charlie,
        to: friend.address,
        blessing: "Your turn 🍀",
        deadline: BigInt(until),
      },
    });
    const post = (body: unknown) =>
      fetch(`${site}/api/accept`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

    // A link signature from the wrong key is refused before any gas is spent.
    const wrongKey = await signGiftLink(generatePrivateKey(), gift, friend.address);
    const forged = await post({ offerId: gift, to: friend.address, deadline: until, signature: accepted, linkSignature: wrongKey });
    assert.equal(forged.status, 400);
    assert.equal(((await forged.json()) as { errorName?: string }).errorName, "InvalidGiftLink");

    const linkSig = await signGiftLink(key.privateKey, gift, friend.address);
    const res = await post({ offerId: gift, to: friend.address, deadline: until, signature: accepted, linkSignature: linkSig });
    assert.equal(res.status, 200, await res.clone().text());
    assert.equal(await read("guardianOf", [BigInt(id)]), friend.address);
    assert.equal(await holder(id), friend.address);
    assert.equal(await pub.getBalance({ address: friend.address }), 0n);
    step(`free acceptance: a wallet with 0 BNB accepted Charlie's gift link and still has 0 BNB; forged links refused`);
  } else {
    console.log("  - free acceptances not enabled on the site; skipped");
  }

  // Free claim: a brand-new wallet with no BNB signs a request; the site's relayer pays the gas.
  const free = (await (await fetch(`${site}/api/claim`)).json()) as { enabled: boolean };
  if (free.enabled) {
    const newcomer = privateKeyToAccount(generatePrivateKey());
    assert.equal(await pub.getBalance({ address: newcomer.address }), 0n);
    let target = 0;
    for (let i = 1; i <= total; i++) {
      if ((await read<{ journeyCount: number }>("charm", [BigInt(i)])).journeyCount === 0) {
        target = i;
        break;
      }
    }
    assert.ok(target, "No untouched charm left for the free-claim check");
    const nonce = await read<bigint>("nonceOf", [BigInt(target)]);
    const freeDeadline = Number((await pub.getBlock()).timestamp) + 600;
    const request = {
      domain: eip712Domain(),
      types: claimRequestTypes,
      primaryType: "ClaimRequest",
      message: { tokenId: BigInt(target), claimant: newcomer.address, nonce, deadline: BigInt(freeDeadline) },
    } as const;
    assert.equal(
      hashTypedData(request),
      await read<string>("claimRequestDigest", [BigInt(target), newcomer.address, nonce, BigInt(freeDeadline)]),
    );
    const signature = await newcomer.signTypedData(request);
    const post = (body: unknown) =>
      fetch(`${site}/api/claim`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

    // A request signed by someone else is refused before any gas is spent.
    const forged = await post({ tokenId: target, claimant: alice, deadline: freeDeadline, signature });
    assert.equal(forged.status, 400);
    assert.equal(((await forged.json()) as { errorName?: string }).errorName, "InvalidClaimRequest");

    // A smart-contract wallet's signature runs its own code, which could pass the dry run and then fail
    // on-chain at the relayer's expense. This one approves any signature (ERC-1271): it's not sponsored,
    // and the site offers to let it pay its own gas instead.
    const contractWallet = privateKeyToAccount(generatePrivateKey()).address;
    await test.setCode({ address: contractWallet, bytecode: `0x7f1626ba7e${"0".repeat(56)}60005260206000f3` });
    const fromContract = await post({ tokenId: target, claimant: contractWallet, deadline: freeDeadline, signature });
    assert.equal(fromContract.status, 400);
    assert.equal(((await fromContract.json()) as { selfPay?: boolean }).selfPay, true);
    assert.equal(await read("guardianOf", [BigInt(target)]), zeroAddress);

    const res = await post({ tokenId: target, claimant: newcomer.address, deadline: freeDeadline, signature });
    assert.equal(res.status, 200, await res.clone().text());
    assert.equal(await read("guardianOf", [BigInt(target)]), newcomer.address);
    assert.equal(await holder(target), newcomer.address);
    assert.equal(await pub.getBalance({ address: newcomer.address }), 0n);
    step(
      `free claim: a wallet with 0 BNB claimed #${target} and still has 0 BNB; forged requests refused; ` +
        "smart-contract wallets are offered pay-your-own-gas instead",
    );
  } else {
    console.log("  - free claims not enabled on the site; skipped");
  }

  const signer = process.env.SMOKE_VOUCHER_SIGNER as Address | undefined;
  if (signer) {
    await send(owner, "setClaimSigner", [signer]);
    try {
      const free = id + 1;
      const denied = await fetch(`${site}/api/voucher?id=${free}&address=${charlie}`);
      assert.equal(denied.status, 403);
      const res = await fetch(`${site}/api/voucher?id=${free}&address=${dave}`);
      assert.equal(res.status, 200, await res.clone().text());
      const body = (await res.json()) as { deadline: number; voucher: `0x${string}` };
      await assert.rejects(pub.simulateContract({ ...c, functionName: "claim", args: [BigInt(free)], account: dave }));
      await send(dave, "claimWithVoucher", [BigInt(free), BigInt(body.deadline), body.voucher]);
      assert.equal(await read("guardianOf", [BigInt(free)]), dave);
      step("voucher API: refuses non-allowlisted wallet; voucher claim works");
    } finally {
      await send(owner, "setClaimSigner", [zeroAddress]);
    }
  }
}

console.log("All smoke checks passed.");
