// chain.ts
// ethers.js provider, deployer wallet, and USDC helpers.
// Works against Polygon Amoy (default), any EVM chain via env, or the bundled local dev chain.
//
// Amoy faucets: https://faucet.polygon.technology (POL) / https://faucet.circle.com (USDC)

import { ethers, type InterfaceAbi } from "ethers";
import { getConfig } from "./config";
import { compileContracts } from "./compiler";
import { getConfigValue, setConfigValue } from "./db";

let _provider: ethers.JsonRpcProvider | null = null;
let _wallet: ethers.Wallet | null = null;

export function getProvider(): ethers.JsonRpcProvider {
  if (_provider) return _provider;
  const { rpcUrl, chainId } = getConfig();
  // Pin the network so ethers doesn't spam "failed to detect network" retries when the node is slow.
  _provider = new ethers.JsonRpcProvider(rpcUrl, chainId, { staticNetwork: true, cacheTimeout: -1, batchMaxCount: 1 });
  return _provider;
}

export function getDeployerWallet(): ethers.Wallet {
  if (_wallet) return _wallet;

  const privateKey = process.env.DEPLOYER_PRIVATE_KEY;
  if (!privateKey) {
    throw new Error(
      "DEPLOYER_PRIVATE_KEY is required.\n" +
      "Generate: node -e \"const {ethers}=require('ethers'); console.log(ethers.Wallet.createRandom().privateKey)\"\n" +
      "Fund with test POL: https://faucet.polygon.technology"
    );
  }

  _wallet = new ethers.Wallet(privateKey, getProvider());
  return _wallet;
}

// Serialise everything the deployer wallet sends so concurrent API calls can't collide on nonces.
let deployerQueue: Promise<unknown> = Promise.resolve();
export function withDeployerLock<T>(fn: () => Promise<T>): Promise<T> {
  const run = deployerQueue.then(fn, fn);
  deployerQueue = run.catch(() => undefined);
  return run;
}

// Convert whole-dollar USDC to 6-decimal units (e.g. 1000 -> 1000000000n)
export function formatUSDC(amount: number): bigint {
  return ethers.parseUnits(amount.toFixed(6), 6);
}

// Convert 6-decimal units back to a dollar string (e.g. 1000000000n -> "1000.0")
export function parseUSDC(rawAmount: bigint): string {
  return ethers.formatUnits(rawAmount, 6);
}

let _usdcAddress: string | null = null;

/**
 * Resolve the USDC token address.
 *  - USDC_ADDRESS (or the Amoy default) when configured.
 *  - Otherwise, on a dev chain with DEV_FAUCET=true, deploy (once) and reuse a MockUSDC.
 */
export async function getUsdcAddress(): Promise<string> {
  if (_usdcAddress) return _usdcAddress;
  const cfg = getConfig();

  if (cfg.usdcAddress) {
    _usdcAddress = cfg.usdcAddress;
    return _usdcAddress;
  }
  if (!cfg.devFaucet) {
    throw new Error("USDC_ADDRESS is required (or set DEV_FAUCET=true on a dev chain to deploy a MockUSDC)");
  }

  const key = `mock_usdc:${cfg.chainId}`;
  const saved = await getConfigValue(key);
  if (saved && (await getProvider().getCode(saved)) !== "0x") {
    _usdcAddress = saved;
    return saved;
  }

  // Dev chains reset on restart, so a stored address may point at nothing: redeploy.
  const artifacts = compileContracts();
  const factory = new ethers.ContractFactory(
    artifacts.MockUSDC.abi as InterfaceAbi, artifacts.MockUSDC.bytecode, getDeployerWallet()
  );
  const token = await withDeployerLock(async () => {
    const c = await factory.deploy();
    await c.waitForDeployment();
    return c;
  });
  const address = await token.getAddress();
  await setConfigValue(key, address);
  console.log(`Deployed MockUSDC at ${address}`);
  _usdcAddress = address;
  return address;
}

export const ERC20_ABI = [
  "function approve(address spender, uint256 amount) returns (bool)",
  "function balanceOf(address) view returns (uint256)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function mint(address to, uint256 amount)",
];
