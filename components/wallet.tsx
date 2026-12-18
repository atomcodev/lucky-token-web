"use client";

import { useEffect, useState, type ReactNode } from "react";
import { QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import {
  WagmiProvider,
  useConnection,
  useConnect,
  useConnectors,
  useDisconnect,
  usePublicClient,
  useSwitchChain,
  useWriteContract,
} from "wagmi";
import { BaseError, type Abi, type Hex } from "viem";
import { chain, contractAddress, wagmiConfig } from "@/lib/config";
import { friendlyError, shortAddress } from "@/lib/lucky";

export function Providers({ children }: { children: ReactNode }) {
  const [queryClient] = useState(() => new QueryClient({ defaultOptions: { queries: { staleTime: 5_000 } } }));
  return (
    <WagmiProvider config={wagmiConfig}>
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    </WagmiProvider>
  );
}

export function useMounted() {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  return mounted;
}

/** The connected wallet, and whether it is on the network this site uses. */
export function useWallet() {
  const mounted = useMounted();
  const connection = useConnection();
  const address = mounted && connection.isConnected ? connection.address : undefined;
  const wrongChain = !!address && connection.chainId !== chain.id;
  return { address, wrongChain, ready: !!address && !wrongChain };
}

export function ConnectButton() {
  const mounted = useMounted();
  const { address, wrongChain } = useWallet();
  const connectors = useConnectors();
  const connect = useConnect();
  const disconnect = useDisconnect();
  const switchChain = useSwitchChain();

  if (!mounted) return <button className="btn ghost" disabled>Wallet</button>;

  if (address && wrongChain) {
    return (
      <button className="btn warn" onClick={() => switchChain.mutate({ chainId: chain.id })}>
        Switch to {chain.name}
      </button>
    );
  }
  if (address) {
    return (
      <button className="btn ghost" title="Disconnect" onClick={() => disconnect.mutate()}>
        <span className="dot" /> {shortAddress(address)}
      </button>
    );
  }
  const injected = connectors[0];
  const hasWallet = typeof window !== "undefined" && "ethereum" in window;
  if (!hasWallet) {
    return (
      <a className="btn" href="https://ethereum.org/en/wallets/find-wallet/" target="_blank" rel="noreferrer">
        Get a wallet
      </a>
    );
  }
  return (
    <button className="btn" disabled={connect.isPending} onClick={() => connect.mutate({ connector: injected })}>
      {connect.isPending ? "Connecting…" : "Connect wallet"}
    </button>
  );
}

/** Shown in place of an action button when the wallet isn't connected or is on another network. */
export function WalletGate({ children, action }: { children: ReactNode; action: string }) {
  const { address, wrongChain } = useWallet();
  const switchChain = useSwitchChain();
  if (!address) {
    return (
      <div className="gate">
        <p className="muted">Connect a wallet to {action}.</p>
        <ConnectButton />
      </div>
    );
  }
  if (wrongChain) {
    return (
      <button className="btn warn" onClick={() => switchChain.mutate({ chainId: chain.id })}>
        Switch to {chain.name} to {action}
      </button>
    );
  }
  return <>{children}</>;
}

function isUnauthorized(e: unknown): boolean {
  if ((e as { code?: number } | null)?.code === 4100) return true;
  return e instanceof BaseError && !!e.walk((x) => (x as { code?: number }).code === 4100);
}

type Eip1193 = { request(args: { method: string; params?: unknown }): Promise<unknown> };

/**
 * Wallets now grant each site specific accounts and networks. If the wallet answers "not authorized"
 * (EIP-1193 code 4100), ask it to grant access again (this opens the wallet's approval window), make sure
 * it is on our network, and retry once.
 */
export function useWalletAuthRetry() {
  const { connector } = useConnection();
  const switchChain = useSwitchChain();
  return async function withAuth<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (e) {
      if (!isUnauthorized(e) || !connector) throw e;
      const provider = (await connector.getProvider()) as Eip1193;
      await provider.request({ method: "wallet_requestPermissions", params: [{ eth_accounts: {} }] });
      await switchChain.mutateAsync({ chainId: chain.id });
      return fn();
    }
  };
}

type TxState =
  | { status: "idle" }
  | { status: "wallet" }
  | { status: "pending"; hash: Hex }
  | { status: "done"; hash: Hex }
  | { status: "error"; error: string };

type WriteParams = {
  abi: Abi;
  address: `0x${string}`;
  functionName: string;
  args?: readonly unknown[];
  value?: bigint;
};

/** Simulate, send, wait for the receipt, then refresh every query. */
export function useTx() {
  const write = useWriteContract();
  const client = usePublicClient();
  const queryClient = useQueryClient();
  const { address } = useWallet();
  const withAuth = useWalletAuthRetry();
  const [state, setState] = useState<TxState>({ status: "idle" });

  /** Runs `submit` (which returns a transaction hash), waits for it, then refreshes every query. */
  async function track(submit: () => Promise<Hex>): Promise<boolean> {
    if (!client || !address) return false;
    setState({ status: "wallet" });
    try {
      const hash = await submit();
      setState({ status: "pending", hash });
      const receipt = await client.waitForTransactionReceipt({ hash });
      if (receipt.status !== "success") throw new Error("The transaction was reverted.");
      await queryClient.invalidateQueries();
      setState({ status: "done", hash });
      return true;
    } catch (e) {
      setState({ status: "error", error: friendlyError(e) });
      return false;
    }
  }

  /** Sends a transaction from the user's wallet, without tracking it. Use inside `track`, or via `send`. */
  async function submit(params: WriteParams): Promise<Hex> {
    // Dry-run first so contract errors show as plain messages before the wallet opens.
    await client!.simulateContract({ ...params, account: address } as never);
    return withAuth(() => write.mutateAsync({ ...params, chainId: chain.id } as never));
  }

  /** A transaction the user sends and pays for from their own wallet. */
  function send(params: WriteParams): Promise<boolean> {
    return track(() => submit(params));
  }

  return {
    state,
    send,
    submit,
    track,
    busy: state.status === "wallet" || state.status === "pending",
    reset: () => setState({ status: "idle" }),
  };
}

export function TxStatus({ state }: { state: TxState }) {
  const explorer = chain.blockExplorers?.default.url;
  const link = (hash: Hex) =>
    explorer ? (
      <a href={`${explorer}/tx/${hash}`} target="_blank" rel="noreferrer">
        view transaction
      </a>
    ) : (
      <code title={hash}>{shortAddress(hash)}</code>
    );
  switch (state.status) {
    case "wallet":
      return <p className="status">Confirm in your wallet…</p>;
    case "pending":
      return <p className="status">Waiting for the network… ({link(state.hash)})</p>;
    case "done":
      return <p className="status ok">Done. ({link(state.hash)})</p>;
    case "error":
      return <p className="status err">{state.error}</p>;
    default:
      return null;
  }
}

/**
 * Asks the wallet to list a charm under its NFTs (EIP-747 wallet_watchAsset, type ERC721).
 * MetaMask supports this; wallets that don't get step-by-step import instructions instead.
 */
export function AddToWalletButton({ tokenId }: { tokenId: number }) {
  const { connector } = useConnection();
  const [state, setState] = useState<"idle" | "busy" | "added" | "manual">("idle");
  const [copied, setCopied] = useState(false);

  async function add() {
    if (!connector || !contractAddress) return;
    setState("busy");
    try {
      const provider = (await connector.getProvider()) as Eip1193;
      const ok = await provider.request({
        method: "wallet_watchAsset",
        params: { type: "ERC721", options: { address: contractAddress, tokenId: String(tokenId) } },
      });
      setState(ok === false ? "idle" : "added");
    } catch (e) {
      const code = (e as { code?: number } | null)?.code;
      const message = String((e as { message?: string } | null)?.message ?? "");
      if (code === 4001) setState("idle"); // the user closed the wallet window
      else if (/already/i.test(message)) setState("added");
      else setState("manual");
    }
  }

  return (
    <div className="add-wallet">
      {state === "added" ? (
        <p className="small">
          Added. Open your wallet&apos;s <b>NFTs</b> tab on {chain.name} to see it.
        </p>
      ) : (
        <button className="btn" disabled={state === "busy"} onClick={add}>
          {state === "busy" ? "Check your wallet…" : "Show it in MetaMask"}
        </button>
      )}
      <details open={state === "manual"}>
        <summary className="small">{state === "manual" ? "Your wallet needs it added by hand" : "Add it by hand"}</summary>
        <ol className="small">
          <li>
            In MetaMask, switch to <b>{chain.name}</b> and open the <b>NFTs</b> tab.
          </li>
          <li>
            Choose <b>Import NFT</b>.
          </li>
          <li>
            Address:{" "}
            <code>{contractAddress}</code>{" "}
            <button
              className="link-btn"
              onClick={() => {
                void navigator.clipboard.writeText(contractAddress ?? "");
                setCopied(true);
              }}
            >
              {copied ? "copied" : "copy"}
            </button>
          </li>
          <li>
            Token ID: <code>{tokenId}</code>
          </li>
        </ol>
      </details>
    </div>
  );
}
