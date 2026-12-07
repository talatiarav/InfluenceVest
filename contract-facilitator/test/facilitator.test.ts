// Integration test: real Postgres + a real local EVM chain (hardhat node on :8545).
// Walks a deal through deploy -> fund -> accept -> repay -> withdraw and checks DB sync + restart safety.

process.env.DATABASE_URL ??= "postgres://postgres@127.0.0.1:5432/iv_test";
process.env.RPC_URL ??= "http://127.0.0.1:8545";
process.env.CHAIN_ID = "31337";
process.env.USDC_ADDRESS = "";
delete process.env.USDC_ADDRESS;
process.env.DEV_FAUCET = "true";
process.env.DEPLOYER_PRIVATE_KEY ??= "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80";

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { ethers, type InterfaceAbi } from "ethers";

let base = "";
let server: Server;
let provider: ethers.JsonRpcProvider;
let abi: InterfaceAbi;
let usdcAddr = "";
let investor: ethers.Wallet;
let investee: ethers.Wallet;
const dealId = `test_${Date.now()}`;
let contractAddress = "";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let facilitator: any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let dbmod: any;

async function api(path: string, init?: RequestInit): Promise<{ status: number; body: any }> {
  const r = await fetch(base + path, { ...init, headers: { "content-type": "application/json", ...(init?.headers ?? {}) } });
  return { status: r.status, body: await r.json() };
}

before(async () => {
  const { app } = await import("../src/server");
  facilitator = await import("../src/facilitator");
  dbmod = await import("../src/db");
  await dbmod.waitForDatabase();
  await dbmod.pool.query("DELETE FROM deals WHERE id LIKE 'test_%'");
  server = app.listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  provider = new ethers.JsonRpcProvider(process.env.RPC_URL, 31337, { staticNetwork: true, cacheTimeout: -1, batchMaxCount: 1 });
  investor = new ethers.Wallet(ethers.Wallet.createRandom().privateKey, provider);
  investee = new ethers.Wallet(ethers.Wallet.createRandom().privateKey, provider);

  const cfg = await api("/config");
  assert.equal(cfg.status, 200);
  usdcAddr = cfg.body.usdcAddress;
  abi = cfg.body.dealAbi;
  assert.match(usdcAddr, /^0x[0-9a-fA-F]{40}$/);

  for (const w of [investor, investee]) {
    const f = await api("/dev/faucet", { method: "POST", body: JSON.stringify({ address: w.address }) });
    assert.equal(f.status, 200, JSON.stringify(f.body));
  }
});

after(async () => {
  await dbmod.pool.query("DELETE FROM deals WHERE id LIKE 'test_%'");
  server.close();
  await dbmod.pool.end();
});

test("/health reports db and chain", async () => {
  const r = await api("/health");
  assert.equal(r.status, 200);
  assert.equal(r.body.db, true);
  assert.equal(r.body.chain, true);
});

test("rejects invalid deploy requests", async () => {
  const bad = await api("/deals", { method: "POST", body: JSON.stringify({ dealId: "x y" }) });
  assert.equal(bad.status, 400);
  const same = await api("/deals", { method: "POST", body: JSON.stringify({
    dealId: "test_same", investorAddress: investor.address, investeeAddress: investor.address,
    principalUSDC: 100, returnAmountUSDC: 110, lockDays: 30,
    investorEmail: "a@b.co", influencerEmail: "c@d.co", influencerUsername: "x", investorName: "Inv",
  }) });
  assert.equal(same.status, 400);
  const lowReturn = await api("/deals", { method: "POST", body: JSON.stringify({
    dealId: "test_low", investorAddress: investor.address, investeeAddress: investee.address,
    principalUSDC: 100, returnAmountUSDC: 50, lockDays: 30,
    investorEmail: "a@b.co", influencerEmail: "c@d.co", influencerUsername: "x", investorName: "Inv",
  }) });
  assert.equal(lowReturn.status, 400);
});

test("deploys a deal and stores it in Postgres", async () => {
  const r = await api("/deals", { method: "POST", body: JSON.stringify({
    dealId, investorAddress: investor.address, investeeAddress: investee.address,
    principalUSDC: 1000, returnAmountUSDC: 1100, lockDays: 30, acceptanceDays: 7,
    investorEmail: "investor@test.co", influencerEmail: "creator@test.co",
    influencerUsername: "test.creator", investorName: "Test Investor",
  }) });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.platformStatus, "deployed");
  contractAddress = r.body.contractAddress;

  const { rows } = await dbmod.pool.query("SELECT platform_status, contract_address FROM deals WHERE id=$1", [dealId]);
  assert.equal(rows[0].platform_status, "deployed");
  assert.equal(rows[0].contract_address, contractAddress);

  const dup = await api("/deals", { method: "POST", body: JSON.stringify({
    dealId, investorAddress: investor.address, investeeAddress: investee.address,
    principalUSDC: 1000, returnAmountUSDC: 1100, lockDays: 30,
    investorEmail: "investor@test.co", influencerEmail: "creator@test.co",
    influencerUsername: "test.creator", investorName: "Test Investor",
  }) });
  assert.equal(dup.status, 400);
});

test("fund -> sync moves deal to funded and logs a notification", async () => {
  const usdc = new ethers.Contract(usdcAddr, ["function approve(address,uint256) returns (bool)"], investor);
  const deal = new ethers.Contract(contractAddress, abi, investor);
  await (await usdc["approve"](contractAddress, 1_000_000_000n)).wait();
  await (await deal["fund"]()).wait();

  const s = await api(`/deals/${dealId}/sync`, { method: "POST" });
  assert.equal(s.body.platformStatus, "funded");
  assert.ok(s.body.fundedAt);

  const log = await dbmod.pool.query("SELECT kind, recipient, status FROM notification_log WHERE deal_id=$1", [dealId]);
  assert.ok(log.rows.some((r: { kind: string; recipient: string }) => r.kind === "funded" && r.recipient === "creator@test.co"));
});

test("accept releases principal to the investee", async () => {
  const usdc = new ethers.Contract(usdcAddr, ["function balanceOf(address) view returns (uint256)"], provider);
  const before = (await usdc["balanceOf"](investee.address)) as bigint;
  const deal = new ethers.Contract(contractAddress, abi, investee);
  await (await deal["accept"]()).wait();
  const after = (await usdc["balanceOf"](investee.address)) as bigint;
  assert.equal(after - before, 1_000_000_000n);

  const s = await api(`/deals/${dealId}/sync`, { method: "POST" });
  assert.equal(s.body.platformStatus, "active");
});

test("sync is idempotent: no duplicate notifications", async () => {
  await api(`/deals/${dealId}/sync`, { method: "POST" });
  await api(`/deals/${dealId}/sync`, { method: "POST" });
  const { rows } = await dbmod.pool.query(
    "SELECT count(*)::int AS n FROM notification_log WHERE deal_id=$1 AND kind='activated'", [dealId]);
  assert.equal(rows[0].n, 1);
});

test("restart safety: a fresh poll picks up open deals from the DB", async () => {
  const deal = new ethers.Contract(contractAddress, abi, investee);
  const usdc = new ethers.Contract(usdcAddr, ["function approve(address,uint256) returns (bool)"], investee);
  await (await usdc["approve"](contractAddress, 1_100_000_000n)).wait();
  await (await deal["repay"](400_000_000n)).wait();

  // No in-memory state exists for this deal; pollAllDeals only reads Postgres.
  await facilitator.pollAllDeals();
  const st = await api(`/deals/${dealId}/state`);
  assert.equal(st.body.amountRepaidUSDC, 400);
  assert.equal(st.body.repaymentProgress, 36);
  const row = await api(`/deals/${dealId}`);
  assert.equal(row.body.repaidUSDC, 400);
});

test("full repayment completes the deal; investor withdraws", async () => {
  const deal = new ethers.Contract(contractAddress, abi, investee);
  await (await deal["repay"](700_000_000n)).wait();
  await facilitator.pollAllDeals();
  const row = await api(`/deals/${dealId}`);
  assert.equal(row.body.platformStatus, "complete");

  const usdc = new ethers.Contract(usdcAddr, ["function balanceOf(address) view returns (uint256)"], provider);
  const before = (await usdc["balanceOf"](investor.address)) as bigint;
  await (await (new ethers.Contract(contractAddress, abi, investor))["withdraw"]()).wait();
  const after = (await usdc["balanceOf"](investor.address)) as bigint;
  assert.equal(after - before, 1_100_000_000n);

  const list = await api(`/deals?address=${investor.address}`);
  assert.ok(list.body.some((d: { id: string }) => d.id === dealId));
});
