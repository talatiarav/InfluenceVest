// On-chain actions the browser wallet signs. Each one waits for confirmation, then asks the
// facilitator to sync so the database and emails catch up immediately (the poller would get there anyway).
import { ethers } from "ethers";
import type { ChainConfig, Deal } from "./types";
import { api } from "./api";

const toRaw = (usdc: number): bigint => ethers.parseUnits(usdc.toFixed(6), 6);

function usdcFor(signer: ethers.Signer, cfg: ChainConfig): ethers.Contract {
  if (!cfg.usdcAddress) throw new Error("The server has no USDC token configured");
  return new ethers.Contract(cfg.usdcAddress, cfg.erc20Abi, signer);
}

function dealFor(signer: ethers.Signer, cfg: ChainConfig, deal: Deal): ethers.Contract {
  return new ethers.Contract(deal.contractAddress, cfg.dealAbi, signer);
}

async function approve(signer: ethers.Signer, cfg: ChainConfig, spender: string, amount: bigint): Promise<void> {
  const usdc = usdcFor(signer, cfg);
  const owner = await signer.getAddress();
  const allowance = (await usdc["allowance"](owner, spender)) as bigint;
  if (allowance >= amount) return;
  await (await usdc["approve"](spender, amount)).wait();
}

export type Progress = (step: "approving" | "approved" | "sending" | "done") => void;

export async function fundDeal(signer: ethers.Signer, cfg: ChainConfig, deal: Deal, onStep: Progress): Promise<string> {
  const amount = toRaw(deal.principalUSDC);
  const owner = await signer.getAddress();
  const bal = (await usdcFor(signer, cfg)["balanceOf"](owner)) as bigint;
  if (bal < amount) throw new Error(`Not enough USDC: you have ${ethers.formatUnits(bal, 6)}, need ${deal.principalUSDC}`);
  onStep("approving");
  await approve(signer, cfg, deal.contractAddress, amount);
  onStep("approved");
  onStep("sending");
  const tx = await dealFor(signer, cfg, deal)["fund"]();
  await tx.wait();
  onStep("done");
  await api.syncDeal(deal.id);
  return tx.hash as string;
}

export async function acceptDeal(signer: ethers.Signer, cfg: ChainConfig, deal: Deal): Promise<string> {
  const tx = await dealFor(signer, cfg, deal)["accept"]();
  await tx.wait();
  await api.syncDeal(deal.id);
  return tx.hash as string;
}

export async function repayDeal(signer: ethers.Signer, cfg: ChainConfig, deal: Deal, amountUSDC: number): Promise<string> {
  const amount = toRaw(amountUSDC);
  const owner = await signer.getAddress();
  const bal = (await usdcFor(signer, cfg)["balanceOf"](owner)) as bigint;
  if (bal < amount) throw new Error(`Not enough USDC: you have ${ethers.formatUnits(bal, 6)}`);
  await approve(signer, cfg, deal.contractAddress, amount);
  const tx = await dealFor(signer, cfg, deal)["repay"](amount);
  await tx.wait();
  await api.syncDeal(deal.id);
  return tx.hash as string;
}

export async function withdrawDeal(signer: ethers.Signer, cfg: ChainConfig, deal: Deal): Promise<string> {
  const tx = await dealFor(signer, cfg, deal)["withdraw"]();
  await tx.wait();
  await api.syncDeal(deal.id);
  return tx.hash as string;
}

export async function reclaimDeal(signer: ethers.Signer, cfg: ChainConfig, deal: Deal): Promise<string> {
  const tx = await dealFor(signer, cfg, deal)["reclaim"]();
  await tx.wait();
  await api.syncDeal(deal.id);
  return tx.hash as string;
}

export function friendlyError(err: unknown): string {
  const e = err as { code?: string | number; shortMessage?: string; reason?: string; message?: string };
  if (e.code === "ACTION_REJECTED" || e.code === 4001) return "You rejected the transaction in your wallet.";
  return e.shortMessage ?? e.reason ?? e.message ?? "Transaction failed";
}
