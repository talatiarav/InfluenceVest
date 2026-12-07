import { useState, useCallback, useEffect } from "react";
import { ethers } from "ethers";
import type { ChainConfig } from "./types";

declare global {
  interface Window {
    ethereum?: ethers.Eip1193Provider & {
      on?: (event: string, cb: (...args: unknown[]) => void) => void;
      removeListener?: (event: string, cb: (...args: unknown[]) => void) => void;
    };
  }
}

export interface Wallet {
  address: string | null;
  connecting: boolean;
  error: string | null;
  wrongNetwork: boolean;
  connect: () => Promise<void>;
  getSigner: () => Promise<ethers.JsonRpcSigner>;
}

async function ensureChain(cfg: ChainConfig): Promise<void> {
  const eth = window.ethereum;
  if (!eth) return;
  try {
    await eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: cfg.chainIdHex }] });
  } catch (err) {
    const code = (err as { code?: number }).code;
    if (code === 4902 || code === -32603) {
      await eth.request({
        method: "wallet_addEthereumChain",
        params: [{
          chainId: cfg.chainIdHex,
          chainName: cfg.chainName,
          rpcUrls: [cfg.rpcUrl],
          nativeCurrency: { name: cfg.nativeSymbol, symbol: cfg.nativeSymbol, decimals: 18 },
          ...(cfg.explorerBaseUrl ? { blockExplorerUrls: [cfg.explorerBaseUrl] } : {}),
        }],
      });
    } else {
      throw err;
    }
  }
}

export function useWallet(cfg: ChainConfig | null): Wallet {
  const [address, setAddress] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [wrongNetwork, setWrongNetwork] = useState(false);

  const checkNetwork = useCallback(async () => {
    if (!window.ethereum || !cfg) return;
    const id = (await window.ethereum.request({ method: "eth_chainId" })) as string;
    setWrongNetwork(parseInt(id, 16) !== cfg.chainId);
  }, [cfg]);

  const connect = useCallback(async () => {
    if (!window.ethereum) {
      setError("No wallet detected. Install MetaMask to fund or accept deals.");
      return;
    }
    if (!cfg) { setError("Waiting for server configuration"); return; }
    setConnecting(true);
    setError(null);
    try {
      const accounts = (await window.ethereum.request({ method: "eth_requestAccounts" })) as string[];
      await ensureChain(cfg);
      setAddress(ethers.getAddress(accounts[0]));
      await checkNetwork();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Connection failed");
    } finally {
      setConnecting(false);
    }
  }, [cfg, checkNetwork]);

  useEffect(() => {
    const eth = window.ethereum;
    if (!eth?.on) return;
    const onAccounts = (accts: unknown): void => {
      const a = (accts as string[])[0];
      setAddress(a ? ethers.getAddress(a) : null);
    };
    const onChain = (): void => { void checkNetwork(); };
    eth.on("accountsChanged", onAccounts);
    eth.on("chainChanged", onChain);
    return () => {
      eth.removeListener?.("accountsChanged", onAccounts);
      eth.removeListener?.("chainChanged", onChain);
    };
  }, [checkNetwork]);

  const getSigner = useCallback(async () => {
    if (!window.ethereum) throw new Error("No wallet detected");
    const provider = new ethers.BrowserProvider(window.ethereum);
    return provider.getSigner();
  }, []);

  return { address, connecting, error, wrongNetwork, connect, getSigner };
}
