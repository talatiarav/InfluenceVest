// server.ts — REST API for the contract facilitator.
//   GET  /health
//   GET  /config                 chain + token + ABI info the browser wallet needs
//   POST /deals                  deploy a contract for a new deal
//   GET  /deals?status=&address= list deals
//   GET  /deals/:id              one deal (DB view)
//   GET  /deals/:id/state        live on-chain state
//   POST /deals/:id/sync         force a chain reconcile
//   POST /dev/faucet             (DEV_FAUCET=true) mint test USDC + gas to a wallet

import "dotenv/config";
import express, { type Request, type Response, type NextFunction } from "express";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import crypto from "crypto";
import { ethers } from "ethers";
import { z } from "zod";
import { pool, waitForDatabase } from "./db";
import { getConfig } from "./config";
import { compileContracts } from "./compiler";
import { getProvider, getDeployerWallet, getUsdcAddress, formatUSDC, withDeployerLock, ERC20_ABI } from "./chain";
import {
  deployDeal, getDeal, listDeals, getDealOnChainState, syncDeal, startPolling, ValidationError,
} from "./facilitator";

export const app = express();
app.set("trust proxy", 1);
app.disable("x-powered-by");
app.use(helmet());
app.use(express.json({ limit: "50kb" }));
app.use(rateLimit({ windowMs: 60_000, limit: 120, standardHeaders: true, legacyHeaders: false }));

const asyncHandler =
  (fn: (req: Request, res: Response) => Promise<void>) =>
  (req: Request, res: Response, next: NextFunction): void => { fn(req, res).catch(next); };

function requireAccess(req: Request, res: Response, next: NextFunction): void {
  const code = getConfig().accessCode;
  if (!code) return next();
  const supplied = String(req.header("x-access-code") ?? "");
  const a = Buffer.from(supplied), b = Buffer.from(code);
  if (a.length === b.length && crypto.timingSafeEqual(a, b)) return next();
  res.status(401).json({ error: "Invalid or missing access code" });
}

const addr = z.string().refine((v) => ethers.isAddress(v), "invalid address");
const DeploySchema = z.object({
  dealId: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
  investorAddress: addr,
  investeeAddress: addr,
  principalUSDC: z.number().positive(),
  returnAmountUSDC: z.number().positive(),
  lockDays: z.number().int(),
  acceptanceDays: z.number().int().optional(),
  investorEmail: z.string().email().max(200),
  influencerEmail: z.string().email().max(200),
  influencerUsername: z.string().regex(/^[A-Za-z0-9._]{1,64}$/),
  investorName: z.string().min(1).max(100),
});

app.get("/health", asyncHandler(async (_req, res) => {
  let db = false, chain = false;
  try { await pool.query("SELECT 1"); db = true; } catch { /* reported below */ }
  try { await getProvider().getBlockNumber(); chain = true; } catch { /* reported below */ }
  res.status(db && chain ? 200 : 503).json({ status: db && chain ? "ok" : "degraded", db, chain });
}));

app.get("/config", asyncHandler(async (_req, res) => {
  const cfg = getConfig();
  let usdc: string | null = null;
  try { usdc = await getUsdcAddress(); } catch { /* not configured */ }
  res.json({
    chainId: cfg.chainId,
    chainIdHex: "0x" + cfg.chainId.toString(16),
    chainName: cfg.chainName,
    nativeSymbol: cfg.nativeSymbol,
    rpcUrl: cfg.publicRpcUrl,
    explorerBaseUrl: cfg.explorerBaseUrl,
    usdcAddress: usdc,
    devFaucet: cfg.devFaucet,
    accessCodeRequired: cfg.accessCode !== null,
    dealAbi: compileContracts().FixedReturnTimeLock.abi,
    erc20Abi: ERC20_ABI,
  });
}));

app.post("/deals", requireAccess, asyncHandler(async (req, res) => {
  const parsed = DeploySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid request", details: parsed.error.flatten().fieldErrors });
    return;
  }
  const deal = await deployDeal(parsed.data);
  res.status(201).json(deal);
}));

app.get("/deals", asyncHandler(async (req, res) => {
  const status = typeof req.query.status === "string" ? req.query.status : null;
  const address = typeof req.query.address === "string" ? req.query.address : null;
  if (address && !ethers.isAddress(address)) { res.status(400).json({ error: "Invalid address" }); return; }
  if (status && !["deployed", "funded", "active", "complete", "refunded"].includes(status)) {
    res.status(400).json({ error: "Invalid status" }); return;
  }
  res.json(await listDeals({ status: status as never, address }));
}));

app.get("/deals/:id", asyncHandler(async (req, res) => {
  const deal = await getDeal(req.params.id);
  if (!deal) { res.status(404).json({ error: "Deal not found" }); return; }
  res.json(deal);
}));

app.get("/deals/:id/state", asyncHandler(async (req, res) => {
  if (!(await getDeal(req.params.id))) { res.status(404).json({ error: "Deal not found" }); return; }
  res.json(await getDealOnChainState(req.params.id));
}));

app.post("/deals/:id/sync", asyncHandler(async (req, res) => {
  if (!(await getDeal(req.params.id))) { res.status(404).json({ error: "Deal not found" }); return; }
  res.json(await syncDeal(req.params.id));
}));

// Dev-only: give a tester wallet gas and mock USDC so they can try the whole flow.
app.post("/dev/faucet", asyncHandler(async (req, res) => {
  const cfg = getConfig();
  if (!cfg.devFaucet) { res.status(404).json({ error: "Faucet disabled" }); return; }
  const parsed = z.object({ address: addr }).safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: "Invalid address" }); return; }
  const to = parsed.data.address;

  const cooldownKey = `faucet:${to.toLowerCase()}`;
  const { rows } = await pool.query("SELECT value FROM app_config WHERE key = $1", [cooldownKey]);
  if (rows[0] && Date.now() - Number(rows[0].value) < 60_000) {
    res.status(429).json({ error: "Faucet cooldown: try again in a minute" }); return;
  }

  const wallet = getDeployerWallet();
  const token = new ethers.Contract(await getUsdcAddress(), ERC20_ABI, wallet);
  await withDeployerLock(async () => {
    const mint = await token["mint"](to, formatUSDC(10_000));
    await mint.wait();
    if (cfg.chainId === 31337) {
      const gas = await wallet.sendTransaction({ to, value: ethers.parseEther("1") });
      await gas.wait();
    }
  });
  await pool.query(
    `INSERT INTO app_config (key, value) VALUES ($1,$2)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
    [cooldownKey, String(Date.now())]
  );
  res.json({ ok: true, usdc: 10_000, gas: cfg.chainId === 31337 ? "1 ETH" : "none (use a public faucet)" });
}));

// eslint-disable-next-line @typescript-eslint/no-unused-vars
app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof ValidationError) { res.status(400).json({ error: err.message }); return; }
  console.error("Request failed:", err.message);
  res.status(500).json({ error: "Internal error" });
});

async function main(): Promise<void> {
  await waitForDatabase();
  getDeployerWallet(); // fail fast if the key is missing
  compileContracts();
  if (getConfig().devFaucet) await getUsdcAddress().catch((e: Error) => console.error(e.message));
  const stopPolling = startPolling();
  const port = parseInt(process.env.PORT ?? "3002", 10);
  const server = app.listen(port, () => console.log(`Contract facilitator on :${port}`));
  const shutdown = (): void => {
    stopPolling();
    server.close(() => { void pool.end().then(() => process.exit(0)); });
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}

if (require.main === module) {
  main().catch((err) => { console.error("Fatal:", err); process.exit(1); });
}

