// facilitator.ts
// Core service bridging the matching platform and the blockchain.
// Deploys contracts, tracks deal state in PostgreSQL, polls for on-chain changes,
// and fires typed email notifications on transitions.
//
// The blockchain is the source of truth; the database mirrors it. Because deal state lives in
// Postgres, a restart picks up every in-flight deal and keeps polling it.

import { ethers, type InterfaceAbi } from "ethers";
import { compileContracts } from "./compiler";
import { getProvider, getDeployerWallet, formatUSDC, parseUSDC, getUsdcAddress, withDeployerLock } from "./chain";
import { getConfig, explorerAddressUrl } from "./config";
import { pool } from "./db";
import * as notifications from "./notifications";
import {
  DealRecord, DeployDealParams, OnChainDealState,
  DealPlatformStatus, OnChainStatus,
} from "./types";

const STATUS_NAMES: OnChainStatus[] = ["Draft", "Funded", "Active", "Refunded", "Complete"];
const ONCHAIN_TO_PLATFORM: Record<OnChainStatus, DealPlatformStatus> = {
  Draft: "deployed", Funded: "funded", Active: "active", Refunded: "refunded", Complete: "complete",
};
const OPEN_STATUSES: DealPlatformStatus[] = ["deployed", "funded", "active"];

// ── Row <-> DealRecord ────────────────────────────────────────────────────────
interface DealRow {
  id: string; investor_address: string; investee_address: string;
  principal_usdc: string; return_amount_usdc: string; lock_days: number; acceptance_days: number;
  investor_email: string; influencer_email: string; influencer_username: string; investor_name: string;
  contract_address: string; deploy_tx_hash: string;
  acceptance_deadline: Date; repayment_deadline: Date;
  platform_status: DealPlatformStatus;
  deployed_at: Date; funded_at: Date | null; activated_at: Date | null; completed_at: Date | null;
  repaid_usdc: string; overdue_notified_at: Date | null;
}

const iso = (d: Date | null): string | null => (d ? new Date(d).toISOString() : null);

function rowToDeal(r: DealRow): DealRecord {
  return {
    id: r.id,
    dealId: r.id,
    investorAddress: r.investor_address,
    investeeAddress: r.investee_address,
    principalUSDC: Number(r.principal_usdc),
    returnAmountUSDC: Number(r.return_amount_usdc),
    lockDays: r.lock_days,
    acceptanceDays: r.acceptance_days,
    investorEmail: r.investor_email,
    influencerEmail: r.influencer_email,
    influencerUsername: r.influencer_username,
    investorName: r.investor_name,
    contractAddress: r.contract_address,
    deployTxHash: r.deploy_tx_hash,
    acceptanceDeadline: new Date(r.acceptance_deadline).toISOString(),
    repaymentDeadline: new Date(r.repayment_deadline).toISOString(),
    platformStatus: r.platform_status,
    deployedAt: new Date(r.deployed_at).toISOString(),
    fundedAt: iso(r.funded_at),
    activatedAt: iso(r.activated_at),
    completedAt: iso(r.completed_at),
    repaidUSDC: Number(r.repaid_usdc),
    overdueNotifiedAt: r.overdue_notified_at ? new Date(r.overdue_notified_at).toISOString() : undefined,
  };
}

// ── Validation ────────────────────────────────────────────────────────────────
export class ValidationError extends Error {}

function validateDeployParams(p: DeployDealParams): void {
  if (!ethers.isAddress(p.investorAddress) || !ethers.isAddress(p.investeeAddress)) {
    throw new ValidationError("Invalid Ethereum address for investor or investee");
  }
  if (p.investorAddress.toLowerCase() === p.investeeAddress.toLowerCase()) {
    throw new ValidationError("Investor and investee must be different wallets");
  }
  if (!(p.principalUSDC > 0) || p.principalUSDC > 1_000_000) {
    throw new ValidationError("principalUSDC must be between 0 and 1,000,000");
  }
  if (!(p.returnAmountUSDC >= p.principalUSDC) || p.returnAmountUSDC > 10_000_000) {
    throw new ValidationError("returnAmountUSDC must be at least the principal");
  }
  if (!Number.isInteger(p.lockDays) || p.lockDays < 1 || p.lockDays > 3650) {
    throw new ValidationError("lockDays must be a whole number between 1 and 3650");
  }
  const acceptance = p.acceptanceDays ?? 7;
  if (!Number.isInteger(acceptance) || acceptance < 1 || acceptance > 90) {
    throw new ValidationError("acceptanceDays must be a whole number between 1 and 90");
  }
}

// ── Deploy ────────────────────────────────────────────────────────────────────
export async function deployDeal(params: DeployDealParams): Promise<DealRecord> {
  validateDeployParams(params);
  const {
    dealId, investorAddress, investeeAddress,
    principalUSDC, returnAmountUSDC,
    lockDays, acceptanceDays = 7,
    investorEmail, influencerEmail, influencerUsername, investorName,
  } = params;

  const existing = await pool.query("SELECT 1 FROM deals WHERE id = $1", [dealId]);
  if (existing.rowCount) throw new ValidationError(`Deal ${dealId} already exists`);

  const usdcAddress = await getUsdcAddress();
  if ((await getProvider().getCode(usdcAddress)) === "0x") {
    throw new Error(`No USDC token found at ${usdcAddress} on this chain. Check USDC_ADDRESS / CHAIN_ID.`);
  }

  const principalRaw = formatUSDC(principalUSDC);
  const returnAmountRaw = formatUSDC(returnAmountUSDC);
  const lockDurationSeconds = lockDays * 24 * 60 * 60;
  const acceptanceWindowSeconds = acceptanceDays * 24 * 60 * 60;

  console.log(`Deploying contract for deal ${dealId}...`);

  const artifacts = compileContracts();
  const wallet = getDeployerWallet();
  const factory = new ethers.ContractFactory(
    artifacts.FixedReturnTimeLock.abi as InterfaceAbi,
    artifacts.FixedReturnTimeLock.bytecode,
    wallet
  );

  const { contractAddress, deployTxHash } = await withDeployerLock(async () => {
    const contract = await factory.deploy(
      usdcAddress, investorAddress, investeeAddress,
      principalRaw, acceptanceWindowSeconds, returnAmountRaw, lockDurationSeconds
    );
    const tx = contract.deploymentTransaction();
    if (!tx) throw new Error("No deployment transaction found");
    await contract.waitForDeployment();
    return { contractAddress: await contract.getAddress(), deployTxHash: tx.hash };
  });

  console.log(`Contract deployed at: ${contractAddress}`);

  const now = new Date();
  const acceptanceDeadline = new Date(now.getTime() + acceptanceDays * 86_400_000);
  const repaymentDeadline = new Date(now.getTime() + (acceptanceDays + lockDays) * 86_400_000);

  let row: DealRow;
  try {
    const result = await pool.query<DealRow>(
      `INSERT INTO deals (
         id, chain_id, investor_address, investee_address, principal_usdc, return_amount_usdc,
         lock_days, acceptance_days, investor_email, influencer_email, influencer_username, investor_name,
         contract_address, deploy_tx_hash, acceptance_deadline, repayment_deadline, platform_status, deployed_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,'deployed',$17)
       RETURNING *`,
      [dealId, getConfig().chainId, investorAddress, investeeAddress, principalUSDC, returnAmountUSDC,
       lockDays, acceptanceDays, investorEmail, influencerEmail, influencerUsername, investorName,
       contractAddress, deployTxHash, acceptanceDeadline, repaymentDeadline, now]
    );
    row = result.rows[0];
  } catch (err) {
    // The contract exists on-chain but we failed to record it. Log everything needed to recover it.
    console.error(`FAILED to record deal ${dealId}; orphan contract at ${contractAddress} (tx ${deployTxHash}).`);
    throw err;
  }

  const deal = rowToDeal(row);
  await notifications.notifyContractDeployed({ investorEmail, influencerUsername, deal });
  return deal;
}

// ── State machine ─────────────────────────────────────────────────────────────
// Polling can miss intermediate states (e.g. funded and accepted between two polls), so we walk
// every skipped step in order. Each step is a compare-and-set UPDATE, so two pollers (or a poll and
// a manual /sync) can never both fire the same notification.
const PATHS: Record<DealPlatformStatus, Partial<Record<DealPlatformStatus, DealPlatformStatus[]>>> = {
  deployed: {
    funded: ["funded"], active: ["funded", "active"],
    complete: ["funded", "active", "complete"], refunded: ["funded", "refunded"],
  },
  funded: { active: ["active"], complete: ["active", "complete"], refunded: ["refunded"] },
  active: { complete: ["complete"] },
  complete: {}, refunded: {}, overdue: {},
};

const STEP_COLUMN: Partial<Record<DealPlatformStatus, string>> = {
  funded: "funded_at", active: "activated_at", complete: "completed_at",
};

async function applyStep(
  dealId: string, from: DealPlatformStatus, to: DealPlatformStatus
): Promise<DealRecord | null> {
  const col = STEP_COLUMN[to];
  const setCol = col ? `, ${col} = now()` : "";
  const { rows } = await pool.query<DealRow>(
    `UPDATE deals SET platform_status = $3, updated_at = now()${setCol}
      WHERE id = $1 AND platform_status = $2 RETURNING *`,
    [dealId, from, to]
  );
  return rows[0] ? rowToDeal(rows[0]) : null;
}

async function notifyStep(deal: DealRecord, to: DealPlatformStatus): Promise<void> {
  switch (to) {
    case "funded":
      return notifications.notifyContractFunded({
        influencerEmail: deal.influencerEmail, investorName: deal.investorName, deal,
      });
    case "active":
      return notifications.notifyDealActivated({
        investorEmail: deal.investorEmail, influencerUsername: deal.influencerUsername, deal,
      });
    case "complete":
      return notifications.notifyRepaymentComplete({
        investorEmail: deal.investorEmail, influencerUsername: deal.influencerUsername, deal,
      });
    case "refunded":
      return notifications.notifyDealExpired({
        investorEmail: deal.investorEmail, influencerUsername: deal.influencerUsername, deal,
      });
    default:
      return;
  }
}

function dealContract(deal: DealRecord): ethers.Contract {
  return new ethers.Contract(
    deal.contractAddress,
    compileContracts().FixedReturnTimeLock.abi as InterfaceAbi,
    getProvider()
  );
}

async function readOnChain(deal: DealRecord): Promise<{
  status: OnChainStatus; repaid: bigint; owed: bigint; overdue: boolean;
}> {
  if ((await getProvider().getCode(deal.contractAddress)) === "0x") {
    throw new Error(`No contract at ${deal.contractAddress}. If you reset the dev chain, reset the database too (docker compose down -v).`);
  }
  const c = dealContract(deal);
  const [statusRaw, repaid, owed, overdue] = await Promise.all([
    c["status"]() as Promise<bigint>,
    c["amountRepaid"]() as Promise<bigint>,
    c["amountOwed"]() as Promise<bigint>,
    c["isOverdue"]() as Promise<boolean>,
  ]);
  return { status: STATUS_NAMES[Number(statusRaw)], repaid, owed, overdue };
}

// Reconcile one deal with the chain. Returns the latest DB view of the deal.
export async function syncDeal(dealId: string): Promise<DealRecord> {
  let deal = await getDeal(dealId);
  if (!deal) throw new Error(`Deal ${dealId} not found`);
  if (!OPEN_STATUSES.includes(deal.platformStatus)) return deal;

  const chain = await readOnChain(deal);
  const target = ONCHAIN_TO_PLATFORM[chain.status];

  const path = PATHS[deal.platformStatus][target] ?? [];
  let current = deal.platformStatus;
  for (const next of path) {
    const updated = await applyStep(dealId, current, next);
    if (!updated) break; // another worker already advanced it
    current = next;
    await notifyStep(updated, next);
  }

  const repaidUSDC = parseFloat(parseUSDC(chain.repaid));
  await pool.query(
    "UPDATE deals SET repaid_usdc = $2, updated_at = now() WHERE id = $1 AND repaid_usdc <> $2",
    [dealId, repaidUSDC]
  );

  // Overdue is a flag, not a status: the deal stays Active.
  if (chain.overdue && current === "active") {
    const { rows } = await pool.query<DealRow>(
      `UPDATE deals SET overdue_notified_at = now()
        WHERE id = $1 AND overdue_notified_at IS NULL RETURNING *`,
      [dealId]
    );
    if (rows[0]) {
      const d = rowToDeal(rows[0]);
      await notifications.notifyDealOverdue({
        investorEmail: d.investorEmail, influencerEmail: d.influencerEmail,
        influencerUsername: d.influencerUsername, deal: d,
      });
    }
  }

  deal = (await getDeal(dealId)) ?? deal;
  return deal;
}

// ── Poll all open deals ───────────────────────────────────────────────────────
let polling = false;

export async function pollAllDeals(): Promise<void> {
  if (polling) return; // never overlap polls
  polling = true;
  try {
    const { rows } = await pool.query(
      "SELECT id FROM deals WHERE platform_status = ANY($1) ORDER BY created_at",
      [OPEN_STATUSES]
    );
    if (rows.length === 0) return;
    console.log(`Polling ${rows.length} open deal(s)...`);
    for (const { id } of rows) {
      try {
        await syncDeal(id as string);
      } catch (err) {
        console.error(`Failed to check deal ${id}: ${err instanceof Error ? err.message : "Unknown error"}`);
      }
    }
  } finally {
    polling = false;
  }
}

export function startPolling(intervalMs = getConfig().pollIntervalMs): () => void {
  console.log(`Starting deal polling every ${intervalMs / 1000}s...`);
  const timer = setInterval(() => { void pollAllDeals(); }, intervalMs);
  void pollAllDeals();
  return () => clearInterval(timer);
}

// ── Read helpers ──────────────────────────────────────────────────────────────
export async function getDeal(dealId: string): Promise<DealRecord | null> {
  const { rows } = await pool.query<DealRow>("SELECT * FROM deals WHERE id = $1", [dealId]);
  return rows[0] ? rowToDeal(rows[0]) : null;
}

export async function listDeals(
  opts: { status?: DealPlatformStatus | null; address?: string | null } = {}
): Promise<DealRecord[]> {
  const where: string[] = [];
  const args: unknown[] = [];
  if (opts.status) { args.push(opts.status); where.push(`platform_status = $${args.length}`); }
  if (opts.address) {
    args.push(opts.address.toLowerCase());
    where.push(`(lower(investor_address) = $${args.length} OR lower(investee_address) = $${args.length})`);
  }
  const { rows } = await pool.query<DealRow>(
    `SELECT * FROM deals ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY created_at DESC LIMIT 200`,
    args
  );
  return rows.map(rowToDeal);
}

export async function getDealOnChainState(dealId: string): Promise<OnChainDealState> {
  const deal = await getDeal(dealId);
  if (!deal) throw new Error(`Deal ${dealId} not found`);

  const chain = await readOnChain(deal);
  const amountRepaidUSDC = parseFloat(parseUSDC(chain.repaid));

  return {
    dealId,
    contractAddress: deal.contractAddress,
    onChainStatus: chain.status,
    platformStatus: deal.platformStatus,
    principalUSDC: deal.principalUSDC,
    returnAmountUSDC: deal.returnAmountUSDC,
    amountRepaidUSDC,
    amountOwedUSDC: parseFloat(parseUSDC(chain.owed)),
    repaymentProgress: deal.returnAmountUSDC > 0
      ? Math.round((amountRepaidUSDC / deal.returnAmountUSDC) * 100) : 0,
    isOverdue: chain.overdue,
    acceptanceDeadline: deal.acceptanceDeadline,
    repaymentDeadline: deal.repaymentDeadline,
    explorerUrl: explorerAddressUrl(deal.contractAddress) ?? "",
  };
}
