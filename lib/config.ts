import { createConfig, http } from "wagmi";
import { injected } from "wagmi/connectors";
import { chain, rpcUrl } from "./chain";

export * from "./chain";

export const wagmiConfig = createConfig({
  chains: [chain],
  connectors: [injected()],
  transports: { [chain.id]: http(rpcUrl, { batch: true }) },
  ssr: true,
});

declare module "wagmi" {
  interface Register {
    config: typeof wagmiConfig;
  }
}
